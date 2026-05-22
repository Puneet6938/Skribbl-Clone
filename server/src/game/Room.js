import { Player } from './Player.js';
import { buildHint, clampNumber, normalizeGuess, pickWords, sanitizeText } from './wordBank.js';

const DEFAULT_SETTINGS = {
  maxPlayers: 8,
  rounds: 3,
  drawTime: 80,
  wordCount: 3,
  hints: 3,
  isPrivate: false,
  customWords: []
};

export class Room {
  constructor({ code, name, hostId, hostName, settings = {} }) {
    this.code = code;
    this.name = sanitizeText(name, 36) || `${sanitizeText(hostName, 18) || 'Player'}'s room`;
    this.settings = normalizeSettings(settings);
    this.players = new Map();
    this.status = 'lobby';
    this.hostId = hostId;
    this.messages = [];
    this.strokes = [];
    this.drawerOrder = [];
    this.currentDrawerId = null;
    this.wordChoices = [];
    this.currentWord = null;
    this.lastWord = null;
    this.roundNumber = 0;
    this.turnsCompleted = 0;
    this.totalTurns = 0;
    this.roundEndsAt = null;
    this.hintsRevealed = 0;
    this.correctGuessIds = new Set();
    this.correctGuessOrder = [];
    this.winner = null;
    this.createdAt = Date.now();
    this.updatedAt = Date.now();

    this.addPlayer(hostId, hostName, true);
  }

  get isPrivate() {
    return this.settings.isPrivate;
  }

  get activePlayers() {
    return [...this.players.values()].filter((player) => player.connected);
  }

  get drawer() {
    return this.players.get(this.currentDrawerId) || null;
  }

  addPlayer(id, name, isHost = false) {
    if (this.status !== 'lobby' && this.status !== 'finished') {
      throw new Error('This game has already started.');
    }

    if (this.activePlayers.length >= this.settings.maxPlayers) {
      throw new Error('This room is full.');
    }

    const player = new Player({ id, name, isHost });
    this.players.set(id, player);
    this.updatedAt = Date.now();
    return player;
  }

  removePlayer(id) {
    const player = this.players.get(id);
    if (!player) return { wasDrawer: false, isEmpty: this.activePlayers.length === 0 };

    const wasDrawer = this.currentDrawerId === id;
    this.players.delete(id);

    if (this.hostId === id) {
      const nextHost = this.activePlayers[0];
      this.hostId = nextHost?.id || null;
      if (nextHost) nextHost.isHost = true;
    }

    this.drawerOrder = this.drawerOrder.filter((playerId) => this.players.has(playerId));
    this.updatedAt = Date.now();
    return { wasDrawer, isEmpty: this.activePlayers.length === 0 };
  }

  setReady(playerId, ready) {
    const player = this.players.get(playerId);
    if (!player) throw new Error('Player not found.');
    player.ready = Boolean(ready);
    this.updatedAt = Date.now();
  }

  canStart(playerId) {
    const active = this.activePlayers;
    return (
      playerId === this.hostId &&
      ['lobby', 'finished'].includes(this.status) &&
      active.length >= 2 &&
      active.every((player) => player.ready || player.isHost)
    );
  }

  startGame(playerId) {
    if (!this.canStart(playerId)) {
      throw new Error('Host can start after at least two ready players are in the lobby.');
    }

    this.status = 'word-select';
    this.players.forEach((player) => {
      player.score = 0;
      player.ready = player.isHost;
    });
    this.messages = [];
    this.drawerOrder = shuffle(this.activePlayers.map((player) => player.id));
    this.turnsCompleted = 0;
    this.totalTurns = this.drawerOrder.length * this.settings.rounds;
    this.winner = null;
    this.prepareTurn();
    this.addSystemMessage('Game started. First drawer is choosing a word.');
  }

  prepareTurn() {
    if (this.activePlayers.length < 2) {
      this.status = 'lobby';
      this.addSystemMessage('Game paused because there are not enough players.');
      return false;
    }

    while (this.turnsCompleted < this.totalTurns) {
      const drawerId = this.drawerOrder[this.turnsCompleted % this.drawerOrder.length];
      if (this.players.has(drawerId)) {
        this.currentDrawerId = drawerId;
        break;
      }
      this.turnsCompleted += 1;
    }

    if (this.turnsCompleted >= this.totalTurns) {
      this.finishGame();
      return false;
    }

    this.roundNumber = Math.floor(this.turnsCompleted / this.drawerOrder.length) + 1;
    this.status = 'word-select';
    this.wordChoices = pickWords(this.settings.wordCount, this.settings.customWords);
    this.currentWord = null;
    this.strokes = [];
    this.roundEndsAt = null;
    this.hintsRevealed = 0;
    this.correctGuessIds = new Set();
    this.correctGuessOrder = [];
    this.updatedAt = Date.now();
    return true;
  }

  selectWord(playerId, word) {
    if (this.status !== 'word-select' || playerId !== this.currentDrawerId) {
      throw new Error('Only the current drawer can choose a word.');
    }

    const selected = this.wordChoices.find((choice) => normalizeGuess(choice) === normalizeGuess(word));
    if (!selected) throw new Error('Choose one of the offered words.');

    this.status = 'drawing';
    this.currentWord = selected;
    this.lastWord = selected;
    this.roundEndsAt = Date.now() + this.settings.drawTime * 1000;
    this.hintsRevealed = 0;
    this.addSystemMessage(`${this.drawer?.name || 'The drawer'} started drawing.`);
    this.updatedAt = Date.now();
  }

  revealHint() {
    if (this.status !== 'drawing') return false;
    if (this.hintsRevealed >= this.settings.hints) return false;
    this.hintsRevealed += 1;
    this.updatedAt = Date.now();
    return true;
  }

  submitGuess(playerId, rawText) {
    const player = this.players.get(playerId);
    const text = sanitizeText(rawText, 80);
    if (!player || !text) return { kind: 'ignored' };

    if (this.status !== 'drawing' || playerId === this.currentDrawerId) {
      return this.addChatMessage(player, text);
    }

    const correct = normalizeGuess(text) === normalizeGuess(this.currentWord);
    if (!correct) {
      return this.addChatMessage(player, text, 'guess');
    }

    if (this.correctGuessIds.has(playerId)) {
      return { kind: 'ignored' };
    }

    const timeLeft = Math.max(0, Math.ceil((this.roundEndsAt - Date.now()) / 1000));
    const orderBonus = Math.max(0, this.activePlayers.length - this.correctGuessIds.size - 1) * 20;
    const points = Math.max(100, Math.ceil((timeLeft / this.settings.drawTime) * 500) + orderBonus);
    player.score += points;

    const drawer = this.drawer;
    if (drawer) drawer.score += 50;

    this.correctGuessIds.add(playerId);
    this.correctGuessOrder.push({ playerId, playerName: player.name, points });
    this.addSystemMessage(`${player.name} guessed the word! +${points}`);
    this.updatedAt = Date.now();

    return {
      kind: 'correct',
      player,
      points,
      allGuessed: this.everyoneGuessed()
    };
  }

  addChatMessage(player, text, type = 'chat') {
    const message = {
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      type,
      playerId: player.id,
      playerName: player.name,
      text,
      createdAt: Date.now()
    };
    this.messages.push(message);
    this.messages = this.messages.slice(-80);
    this.updatedAt = Date.now();
    return { kind: 'message', message };
  }

  addSystemMessage(text) {
    const message = {
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      type: 'system',
      playerId: null,
      playerName: 'System',
      text,
      createdAt: Date.now()
    };
    this.messages.push(message);
    this.messages = this.messages.slice(-80);
    this.updatedAt = Date.now();
    return message;
  }

  addStroke(stroke) {
    this.strokes.push({
      id: stroke.id,
      playerId: this.currentDrawerId,
      color: stroke.color,
      size: stroke.size,
      tool: stroke.tool,
      points: stroke.points || []
    });
    this.updatedAt = Date.now();
  }

  appendPoint(strokeId, point) {
    const stroke = this.strokes.find((item) => item.id === strokeId);
    if (stroke && stroke.points.length < 5000) {
      stroke.points.push(point);
      this.updatedAt = Date.now();
    }
  }

  undoStroke() {
    const index = [...this.strokes].reverse().findIndex((stroke) => stroke.playerId === this.currentDrawerId);
    if (index === -1) return null;
    const actualIndex = this.strokes.length - 1 - index;
    const [removed] = this.strokes.splice(actualIndex, 1);
    this.updatedAt = Date.now();
    return removed;
  }

  clearCanvas() {
    this.strokes = [];
    this.updatedAt = Date.now();
  }

  everyoneGuessed() {
    const guessers = this.activePlayers.filter((player) => player.id !== this.currentDrawerId);
    return guessers.length > 0 && guessers.every((player) => this.correctGuessIds.has(player.id));
  }

  endRound(reason = 'time') {
    if (!['drawing', 'word-select'].includes(this.status)) return false;
    const word = this.currentWord || this.wordChoices[0] || this.lastWord || 'unknown';
    this.currentWord = word;
    this.lastWord = word;
    this.status = 'round-end';
    this.roundEndsAt = null;

    const reasonText =
      reason === 'all-guessed'
        ? 'Everyone guessed it.'
        : reason === 'drawer-left'
          ? 'The drawer left the room.'
          : 'Time is up.';

    this.addSystemMessage(`${reasonText} The word was "${word}".`);
    this.updatedAt = Date.now();
    return true;
  }

  advanceAfterRound() {
    if (this.status !== 'round-end') return false;
    this.turnsCompleted += 1;

    if (this.turnsCompleted >= this.totalTurns) {
      this.finishGame();
      return false;
    }

    const prepared = this.prepareTurn();
    if (prepared) {
      this.addSystemMessage(`${this.drawer?.name || 'The drawer'} is choosing a word.`);
    }
    return prepared;
  }

  finishGame() {
    this.status = 'finished';
    this.roundEndsAt = null;
    const ranked = this.activePlayers.sort((a, b) => b.score - a.score);
    this.winner = ranked[0]
      ? {
          id: ranked[0].id,
          name: ranked[0].name,
          score: ranked[0].score
        }
      : null;
    this.addSystemMessage(this.winner ? `${this.winner.name} wins with ${this.winner.score} points.` : 'Game finished.');
    this.updatedAt = Date.now();
  }

  getState(forPlayerId) {
    const isDrawer = forPlayerId === this.currentDrawerId;
    const revealWord = isDrawer || ['round-end', 'finished'].includes(this.status);

    return {
      code: this.code,
      name: this.name,
      status: this.status,
      settings: {
        ...this.settings,
        customWords: undefined
      },
      isPrivate: this.isPrivate,
      hostId: this.hostId,
      players: this.activePlayers.map((player) => player.toJSON()).sort((a, b) => b.score - a.score),
      currentDrawerId: this.currentDrawerId,
      currentDrawerName: this.drawer?.name || '',
      roundNumber: this.roundNumber,
      totalRounds: this.settings.rounds,
      turnsCompleted: this.turnsCompleted,
      totalTurns: this.totalTurns,
      roundEndsAt: this.roundEndsAt,
      word: revealWord ? this.currentWord : null,
      wordHint: this.status === 'drawing' ? buildHint(this.currentWord, this.hintsRevealed, this.settings.hints) : '',
      wordChoices: this.status === 'word-select' && isDrawer ? this.wordChoices : [],
      hintsRevealed: this.hintsRevealed,
      correctGuessIds: [...this.correctGuessIds],
      correctGuessOrder: this.correctGuessOrder,
      messages: this.messages,
      strokes: this.strokes,
      winner: this.winner
    };
  }

  toSnapshot() {
    return {
      code: this.code,
      name: this.name,
      isPrivate: this.isPrivate,
      status: this.status,
      settings: {
        ...this.settings,
        customWords: undefined
      },
      players: this.activePlayers.map((player) => player.toJSON()),
      roundNumber: this.roundNumber,
      turnsCompleted: this.turnsCompleted,
      winner: this.winner,
      lastWord: this.lastWord
    };
  }
}

export function normalizeSettings(settings = {}) {
  const customWords = String(settings.customWords || '')
    .split(/[\n,]/)
    .map((word) => sanitizeText(word, 32))
    .filter((word) => word.length >= 2)
    .slice(0, 300);

  return {
    maxPlayers: clampNumber(settings.maxPlayers, 2, 20, DEFAULT_SETTINGS.maxPlayers),
    rounds: clampNumber(settings.rounds, 2, 10, DEFAULT_SETTINGS.rounds),
    drawTime: clampNumber(settings.drawTime, 15, 240, DEFAULT_SETTINGS.drawTime),
    wordCount: clampNumber(settings.wordCount, 1, 5, DEFAULT_SETTINGS.wordCount),
    hints: clampNumber(settings.hints, 0, 5, DEFAULT_SETTINGS.hints),
    isPrivate: Boolean(settings.isPrivate),
    customWords
  };
}

function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
