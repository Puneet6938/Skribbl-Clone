import crypto from 'node:crypto';
import { isMongoReady } from '../db.js';
import { RoomSnapshot } from '../models/RoomSnapshot.js';
import { Room } from './Room.js';
import { clampNumber, sanitizeText } from './wordBank.js';

const CANVAS_WIDTH = 1000;
const CANVAS_HEIGHT = 700;

export class RoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    this.timers = new Map();
  }

  registerSocketHandlers() {
    this.io.on('connection', (socket) => {
      socket.on('room:create', (payload, ack) => this.handle(socket, ack, () => this.createRoom(socket, payload)));
      socket.on('room:join', (payload, ack) => this.handle(socket, ack, () => this.joinRoom(socket, payload)));
      socket.on('room:joinRandom', (payload, ack) => this.handle(socket, ack, () => this.joinRandomRoom(socket, payload)));
      socket.on('room:ready', (payload, ack) => this.handle(socket, ack, () => this.setReady(socket, payload)));
      socket.on('room:start', (payload, ack) => this.handle(socket, ack, () => this.startGame(socket)));
      socket.on('room:leave', (payload, ack) => this.handle(socket, ack, () => this.leaveCurrentRoom(socket)));
      socket.on('round:selectWord', (payload, ack) => this.handle(socket, ack, () => this.selectWord(socket, payload)));
      socket.on('guess:send', (payload, ack) => this.handle(socket, ack, () => this.submitGuess(socket, payload)));
      socket.on('chat:send', (payload, ack) => this.handle(socket, ack, () => this.sendChat(socket, payload)));
      socket.on('draw:start', (payload, ack) => this.handle(socket, ack, () => this.startStroke(socket, payload)));
      socket.on('draw:point', (payload, ack) => this.handle(socket, ack, () => this.addStrokePoint(socket, payload)));
      socket.on('draw:end', (payload, ack) => this.handle(socket, ack, () => this.endStroke(socket, payload)));
      socket.on('draw:undo', (payload, ack) => this.handle(socket, ack, () => this.undoStroke(socket)));
      socket.on('draw:clear', (payload, ack) => this.handle(socket, ack, () => this.clearCanvas(socket)));
      socket.on('disconnect', () => this.handleDisconnect(socket));
    });
  }

  listPublicRooms() {
    return [...this.rooms.values()]
      .filter((room) => !room.isPrivate && room.status === 'lobby')
      .map((room) => ({
        code: room.code,
        name: room.name,
        players: room.activePlayers.length,
        maxPlayers: room.settings.maxPlayers,
        status: room.status,
        rounds: room.settings.rounds,
        drawTime: room.settings.drawTime
      }));
  }

  async handle(socket, ack, action) {
    try {
      const result = await action();
      if (typeof ack === 'function') ack({ ok: true, ...result });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Something went wrong.';
      if (typeof ack === 'function') ack({ ok: false, error: message });
      socket.emit('room:error', { message });
    }
  }

  createRoom(socket, payload = {}) {
    this.leaveCurrentRoom(socket, { silent: true });

    const code = this.createUniqueCode();
    const room = new Room({
      code,
      name: payload.name,
      hostId: socket.id,
      hostName: payload.playerName,
      settings: payload.settings || {}
    });

    this.rooms.set(code, room);
    this.attachSocket(socket, room);
    this.broadcastState(room);
    this.persistRoom(room);

    return {
      roomCode: code,
      playerId: socket.id,
      state: room.getState(socket.id)
    };
  }

  joinRoom(socket, payload = {}) {
    this.leaveCurrentRoom(socket, { silent: true });

    const code = sanitizeText(payload.code, 8).toUpperCase();
    const room = this.rooms.get(code);
    if (!room) throw new Error('Room not found.');

    room.addPlayer(socket.id, payload.playerName);
    room.addSystemMessage(`${room.players.get(socket.id).name} joined the room.`);
    this.attachSocket(socket, room);
    this.broadcastState(room);
    this.persistRoom(room);

    return {
      roomCode: code,
      playerId: socket.id,
      state: room.getState(socket.id)
    };
  }

  joinRandomRoom(socket, payload = {}) {
    const room = [...this.rooms.values()].find(
      (candidate) =>
        !candidate.isPrivate &&
        candidate.status === 'lobby' &&
        candidate.activePlayers.length < candidate.settings.maxPlayers
    );

    if (!room) throw new Error('No public rooms are open right now.');
    return this.joinRoom(socket, { ...payload, code: room.code });
  }

  setReady(socket, payload = {}) {
    const room = this.getSocketRoom(socket);
    room.setReady(socket.id, payload.ready);
    this.broadcastState(room);
    this.persistRoom(room);
    return {};
  }

  startGame(socket) {
    const room = this.getSocketRoom(socket);
    this.clearTimers(room.code);
    room.startGame(socket.id);
    this.broadcastState(room);
    this.persistRoom(room);
    this.scheduleWordSelection(room);
    return {};
  }

  selectWord(socket, payload = {}) {
    const room = this.getSocketRoom(socket);
    this.clearTimers(room.code);
    room.selectWord(socket.id, payload.word);
    this.broadcastState(room);
    this.persistRoom(room);
    this.scheduleDrawingRound(room);
    return {};
  }

  submitGuess(socket, payload = {}) {
    const room = this.getSocketRoom(socket);
    const result = room.submitGuess(socket.id, payload.text);
    this.broadcastState(room);
    this.persistRoom(room);

    if (result.kind === 'correct' && result.allGuessed) {
      this.endRound(room, 'all-guessed', 900);
    }

    return {
      result: result.kind,
      points: result.points || 0
    };
  }

  sendChat(socket, payload = {}) {
    const room = this.getSocketRoom(socket);
    const player = room.players.get(socket.id);
    if (!player) throw new Error('Player not found.');
    room.addChatMessage(player, payload.text);
    this.broadcastState(room);
    this.persistRoom(room);
    return {};
  }

  startStroke(socket, payload = {}) {
    const room = this.requireDrawer(socket);
    const stroke = sanitizeStroke(payload);
    room.addStroke(stroke);
    this.io.to(room.code).emit('draw:start', stroke);
    return {};
  }

  addStrokePoint(socket, payload = {}) {
    const room = this.requireDrawer(socket);
    const strokeId = sanitizeText(payload.strokeId, 64);
    const point = sanitizePoint(payload.point);
    room.appendPoint(strokeId, point);
    this.io.to(room.code).emit('draw:point', { strokeId, point });
    return {};
  }

  endStroke(socket, payload = {}) {
    const room = this.requireDrawer(socket);
    const strokeId = sanitizeText(payload.strokeId, 64);
    this.io.to(room.code).emit('draw:end', { strokeId });
    return {};
  }

  undoStroke(socket) {
    const room = this.requireDrawer(socket);
    const removed = room.undoStroke();
    if (removed) {
      this.io.to(room.code).emit('draw:undo', { strokeId: removed.id });
      this.broadcastState(room);
    }
    return {};
  }

  clearCanvas(socket) {
    const room = this.requireDrawer(socket);
    room.clearCanvas();
    this.io.to(room.code).emit('draw:clear');
    this.broadcastState(room);
    return {};
  }

  leaveCurrentRoom(socket, options = {}) {
    const code = socket.data.roomCode;
    if (!code) return {};

    const room = this.rooms.get(code);
    socket.leave(code);
    socket.data.roomCode = null;

    if (!room) return {};

    const playerName = room.players.get(socket.id)?.name;
    const { wasDrawer, isEmpty } = room.removePlayer(socket.id);

    if (isEmpty) {
      this.clearTimers(code);
      this.rooms.delete(code);
      return {};
    }

    if (!options.silent && playerName) {
      room.addSystemMessage(`${playerName} left the room.`);
    }

    if (room.activePlayers.length < 2 && !['lobby', 'finished'].includes(room.status)) {
      this.clearTimers(code);
      room.status = 'lobby';
      room.currentDrawerId = null;
      room.roundEndsAt = null;
      room.addSystemMessage('Game returned to lobby because only one player remains.');
    } else if (wasDrawer && ['word-select', 'drawing'].includes(room.status)) {
      this.endRound(room, 'drawer-left');
    }

    this.broadcastState(room);
    this.persistRoom(room);
    return {};
  }

  handleDisconnect(socket) {
    this.leaveCurrentRoom(socket);
  }

  attachSocket(socket, room) {
    socket.data.roomCode = room.code;
    socket.join(room.code);
  }

  getSocketRoom(socket) {
    const code = socket.data.roomCode;
    const room = code ? this.rooms.get(code) : null;
    if (!room) throw new Error('Join a room first.');
    return room;
  }

  requireDrawer(socket) {
    const room = this.getSocketRoom(socket);
    if (room.status !== 'drawing' || room.currentDrawerId !== socket.id) {
      throw new Error('Only the current drawer can use the canvas.');
    }
    return room;
  }

  scheduleWordSelection(room) {
    this.clearTimers(room.code);
    const fallback = setTimeout(() => {
      if (room.status === 'word-select') {
        const word = room.wordChoices[0];
        try {
          room.selectWord(room.currentDrawerId, word);
          this.broadcastState(room);
          this.persistRoom(room);
          this.scheduleDrawingRound(room);
        } catch (error) {
          this.endRound(room, 'time');
        }
      }
    }, 15000);

    this.addTimer(room.code, fallback);
  }

  scheduleDrawingRound(room) {
    this.clearTimers(room.code);

    for (let i = 1; i <= room.settings.hints; i += 1) {
      const delay = Math.floor((room.settings.drawTime * 1000 * i) / (room.settings.hints + 1));
      const hintTimer = setTimeout(() => {
        if (room.revealHint()) {
          room.addSystemMessage(`Hint ${room.hintsRevealed}/${room.settings.hints} revealed.`);
          this.broadcastState(room);
          this.persistRoom(room);
        }
      }, delay);
      this.addTimer(room.code, hintTimer);
    }

    const roundTimer = setTimeout(() => this.endRound(room, 'time'), room.settings.drawTime * 1000);
    this.addTimer(room.code, roundTimer);
  }

  endRound(room, reason = 'time', delay = 4500) {
    this.clearTimers(room.code);
    if (!room.endRound(reason)) return;

    this.broadcastState(room);
    this.persistRoom(room);

    const nextTimer = setTimeout(() => {
      const hasNextTurn = room.advanceAfterRound();
      this.broadcastState(room);
      this.persistRoom(room);

      if (hasNextTurn) {
        this.scheduleWordSelection(room);
      } else {
        this.clearTimers(room.code);
      }
    }, delay);

    this.addTimer(room.code, nextTimer);
  }

  addTimer(code, timer) {
    const timers = this.timers.get(code) || [];
    timers.push(timer);
    this.timers.set(code, timers);
  }

  clearTimers(code) {
    const timers = this.timers.get(code) || [];
    timers.forEach((timer) => clearTimeout(timer));
    this.timers.delete(code);
  }

  broadcastState(room) {
    room.activePlayers.forEach((player) => {
      this.io.to(player.id).emit('game:state', room.getState(player.id));
    });
    this.io.emit('rooms:public', this.listPublicRooms());
  }

  async persistRoom(room) {
    if (!isMongoReady()) return;

    try {
      await RoomSnapshot.findOneAndUpdate({ code: room.code }, room.toSnapshot(), {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true
      });
    } catch (error) {
      console.warn(`Room snapshot failed for ${room.code}: ${error.message}`);
    }
  }

  createUniqueCode() {
    let code = '';
    do {
      code = crypto.randomBytes(4).toString('base64url').replace(/[^A-Z0-9]/gi, '').slice(0, 5).toUpperCase();
    } while (!code || this.rooms.has(code));
    return code;
  }
}

function sanitizePoint(point = {}) {
  return {
    x: clampNumber(point.x, 0, CANVAS_WIDTH, 0),
    y: clampNumber(point.y, 0, CANVAS_HEIGHT, 0)
  };
}

function sanitizeStroke(payload = {}) {
  const color = /^#[0-9a-f]{6}$/i.test(payload.color) ? payload.color : '#111827';
  const tool = payload.tool === 'eraser' ? 'eraser' : 'brush';
  const size = clampNumber(payload.size, 2, 56, 8);
  const points = Array.isArray(payload.points) ? payload.points.slice(0, 8).map(sanitizePoint) : [];

  return {
    id: sanitizeText(payload.id || `${Date.now()}-${Math.random().toString(16).slice(2)}`, 64),
    color,
    tool,
    size,
    points
  };
}
