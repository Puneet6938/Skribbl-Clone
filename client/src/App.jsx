import {
  Brush,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  DoorOpen,
  Eraser,
  Globe2,
  Link as LinkIcon,
  Lock,
  Palette,
  Play,
  RefreshCw,
  Send,
  Trash2,
  Undo2,
  Users
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';

const CANVAS_WIDTH = 1000;
const CANVAS_HEIGHT = 700;
const COLORS = ['#111827', '#ef4444', '#f97316', '#f59e0b', '#22c55e', '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899'];

const socket = io(import.meta.env.VITE_SOCKET_URL || '/', {
  transports: ['websocket', 'polling']
});

const initialSettings = {
  maxPlayers: 8,
  rounds: 3,
  drawTime: 80,
  wordCount: 3,
  hints: 3,
  isPrivate: false,
  customWords: ''
};

export default function App() {
  const [connected, setConnected] = useState(socket.connected);
  const [gameState, setGameState] = useState(null);
  const [publicRooms, setPublicRooms] = useState([]);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [strokes, setStrokes] = useState([]);

  useEffect(() => {
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    const onState = (state) => {
      setGameState(state);
      if (Array.isArray(state.strokes)) setStrokes(state.strokes);
    };
    const onPublicRooms = (rooms) => setPublicRooms(rooms);
    const onError = ({ message }) => setNotice(message);
    const onDrawStart = (stroke) => {
      setStrokes((current) => (current.some((item) => item.id === stroke.id) ? current : [...current, stroke]));
    };
    const onDrawPoint = ({ strokeId, point }) => {
      setStrokes((current) =>
        current.map((stroke) => {
          if (stroke.id !== strokeId) return stroke;
          const last = stroke.points[stroke.points.length - 1];
          if (last && last.x === point.x && last.y === point.y) return stroke;
          return { ...stroke, points: [...stroke.points, point] };
        })
      );
    };
    const onDrawUndo = ({ strokeId }) => setStrokes((current) => current.filter((stroke) => stroke.id !== strokeId));
    const onDrawClear = () => setStrokes([]);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('game:state', onState);
    socket.on('rooms:public', onPublicRooms);
    socket.on('room:error', onError);
    socket.on('draw:start', onDrawStart);
    socket.on('draw:point', onDrawPoint);
    socket.on('draw:undo', onDrawUndo);
    socket.on('draw:clear', onDrawClear);

    fetch('/api/rooms/public')
      .then((response) => response.json())
      .then((data) => setPublicRooms(data.rooms || []))
      .catch(() => undefined);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('game:state', onState);
      socket.off('rooms:public', onPublicRooms);
      socket.off('room:error', onError);
      socket.off('draw:start', onDrawStart);
      socket.off('draw:point', onDrawPoint);
      socket.off('draw:undo', onDrawUndo);
      socket.off('draw:clear', onDrawClear);
    };
  }, []);

  async function request(event, payload = {}) {
    setBusy(true);
    setNotice('');
    try {
      const response = await emitWithAck(event, payload);
      return response;
    } catch (error) {
      setNotice(error.message);
      throw error;
    } finally {
      setBusy(false);
    }
  }

  async function leaveRoom() {
    try {
      await request('room:leave');
    } finally {
      setGameState(null);
      setStrokes([]);
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <span className="eyebrow">MERN realtime drawing game</span>
          <h1>Skribbl Clone</h1>
        </div>
        <div className={`connection ${connected ? 'online' : 'offline'}`}>
          <span />
          {connected ? 'Connected' : 'Offline'}
        </div>
      </header>

      {notice ? <div className="notice">{notice}</div> : null}

      {gameState ? (
        <GameRoom
          busy={busy}
          gameState={gameState}
          leaveRoom={leaveRoom}
          request={request}
          setNotice={setNotice}
          strokes={strokes}
        />
      ) : (
        <Home busy={busy} publicRooms={publicRooms} request={request} setGameState={setGameState} setNotice={setNotice} />
      )}
    </div>
  );
}

function Home({ busy, publicRooms, request, setGameState, setNotice }) {
  const queryRoom = new URLSearchParams(window.location.search).get('room') || '';
  const [playerName, setPlayerName] = useState(localStorage.getItem('skribbl:name') || '');
  const [roomName, setRoomName] = useState('');
  const [joinCode, setJoinCode] = useState(queryRoom.toUpperCase());
  const [settings, setSettings] = useState(initialSettings);

  function rememberName() {
    localStorage.setItem('skribbl:name', playerName.trim() || 'Player');
  }

  async function createRoom(event) {
    event.preventDefault();
    rememberName();
    const response = await request('room:create', {
      playerName,
      name: roomName,
      settings
    });
    setGameState(response.state);
  }

  async function joinRoom(event, code = joinCode) {
    event.preventDefault();
    rememberName();
    const response = await request('room:join', {
      playerName,
      code
    });
    setGameState(response.state);
  }

  async function joinRandom() {
    rememberName();
    const response = await request('room:joinRandom', { playerName });
    setGameState(response.state);
  }

  return (
    <main className="home-grid">
      <section className="panel create-panel">
        <div className="panel-heading">
          <div>
            <h2>Create a room</h2>
            <p>Host controls rounds, timer, hints, and private invite links.</p>
          </div>
          <Palette size={22} />
        </div>

        <form onSubmit={createRoom} className="form-stack">
          <label>
            Player name
            <input value={playerName} onChange={(event) => setPlayerName(event.target.value)} placeholder="Your name" maxLength={24} />
          </label>
          <label>
            Room name
            <input value={roomName} onChange={(event) => setRoomName(event.target.value)} placeholder="Friday drawing table" maxLength={36} />
          </label>

          <div className="settings-grid">
            <NumberField label="Max players" min={2} max={20} value={settings.maxPlayers} onChange={(value) => setSettings({ ...settings, maxPlayers: value })} />
            <NumberField label="Rounds" min={2} max={10} value={settings.rounds} onChange={(value) => setSettings({ ...settings, rounds: value })} />
            <NumberField label="Draw time" min={15} max={240} value={settings.drawTime} onChange={(value) => setSettings({ ...settings, drawTime: value })} />
            <NumberField label="Word choices" min={1} max={5} value={settings.wordCount} onChange={(value) => setSettings({ ...settings, wordCount: value })} />
            <NumberField label="Hints" min={0} max={5} value={settings.hints} onChange={(value) => setSettings({ ...settings, hints: value })} />
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={settings.isPrivate}
              onChange={(event) => setSettings({ ...settings, isPrivate: event.target.checked })}
            />
            Private room
          </label>

          <label>
            Custom words
            <textarea
              value={settings.customWords}
              onChange={(event) => setSettings({ ...settings, customWords: event.target.value })}
              placeholder="One word per line or comma separated"
              rows={4}
            />
          </label>

          <button className="primary-button" type="submit" disabled={busy}>
            <Play size={18} />
            Create room
          </button>
        </form>
      </section>

      <section className="panel join-panel">
        <div className="panel-heading">
          <div>
            <h2>Join a game</h2>
            <p>Use a room code, invite link, or open public room.</p>
          </div>
          <Users size={22} />
        </div>

        <form onSubmit={joinRoom} className="join-form">
          <input
            value={joinCode}
            onChange={(event) => setJoinCode(event.target.value.toUpperCase())}
            placeholder="ROOM CODE"
            maxLength={8}
          />
          <button type="submit" disabled={busy || !joinCode.trim()}>
            <LinkIcon size={18} />
            Join
          </button>
        </form>

        <button className="secondary-button full" onClick={joinRandom} disabled={busy}>
          <RefreshCw size={18} />
          Join random public room
        </button>

        <div className="public-list">
          <h3>Public rooms</h3>
          {publicRooms.length ? (
            publicRooms.map((room) => (
              <button key={room.code} className="room-row" onClick={(event) => joinRoom(event, room.code)}>
                <span>
                  <strong>{room.name}</strong>
                  <small>{room.code}</small>
                </span>
                <span className="room-count">
                  {room.players}/{room.maxPlayers}
                </span>
              </button>
            ))
          ) : (
            <p className="empty-copy">No public rooms yet. Create one and the lobby appears here.</p>
          )}
        </div>

        <button className="text-button" type="button" onClick={() => setNotice('Tip: private rooms are still joinable by direct code or invite URL.')}>
          How private rooms work
        </button>
      </section>
    </main>
  );
}

function GameRoom({ busy, gameState, leaveRoom, request, setNotice, strokes }) {
  const me = gameState.players.find((player) => player.id === socket.id);
  const isHost = gameState.hostId === socket.id;
  const isDrawer = gameState.currentDrawerId === socket.id;
  const [tool, setTool] = useState('brush');
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(8);

  if (gameState.status === 'lobby' || gameState.status === 'finished') {
    return (
      <Lobby
        busy={busy}
        gameState={gameState}
        isHost={isHost}
        leaveRoom={leaveRoom}
        me={me}
        request={request}
        setNotice={setNotice}
      />
    );
  }

  return (
    <main className="game-grid">
      <section className="play-surface">
        <GameHeader gameState={gameState} isDrawer={isDrawer} leaveRoom={leaveRoom} setNotice={setNotice} />
        <WordChooser gameState={gameState} isDrawer={isDrawer} request={request} />
        <DrawingToolbar
          color={color}
          isDrawer={isDrawer}
          setColor={setColor}
          setSize={setSize}
          setTool={setTool}
          size={size}
          tool={tool}
        />
        <DrawingCanvas
          color={color}
          enabled={isDrawer && gameState.status === 'drawing'}
          gameState={gameState}
          size={size}
          strokes={strokes}
          tool={tool}
        />
      </section>

      <aside className="side-stack">
        <Scoreboard players={gameState.players} hostId={gameState.hostId} currentDrawerId={gameState.currentDrawerId} />
        <ChatPanel gameState={gameState} isDrawer={isDrawer} request={request} />
      </aside>
    </main>
  );
}

function Lobby({ busy, gameState, isHost, leaveRoom, me, request, setNotice }) {
  async function copyInvite() {
    const url = `${window.location.origin}?room=${gameState.code}`;
    await navigator.clipboard?.writeText(url);
    setNotice('Invite link copied.');
  }

  return (
    <main className="lobby-grid">
      <section className="panel lobby-panel">
        <div className="room-title">
          <div>
            <span className="eyebrow">{gameState.isPrivate ? 'Private room' : 'Public room'}</span>
            <h2>{gameState.name}</h2>
          </div>
          <div className="room-code">
            {gameState.code}
            <button onClick={copyInvite} aria-label="Copy invite link" title="Copy invite link">
              <Copy size={16} />
            </button>
          </div>
        </div>

        {gameState.status === 'finished' ? <WinnerBanner winner={gameState.winner} /> : null}

        <div className="player-list">
          {gameState.players.map((player) => (
            <div key={player.id} className="player-row">
              <span className="avatar-dot" style={{ background: player.avatarColor }} />
              <span>
                <strong>{player.name}</strong>
                <small>{player.score} pts</small>
              </span>
              <span className="player-badges">
                {player.isHost ? <Crown size={16} /> : null}
                {player.ready || player.isHost ? <CheckCircle2 size={16} /> : null}
              </span>
            </div>
          ))}
        </div>

        <div className="lobby-actions">
          <button className="secondary-button" onClick={() => request('room:ready', { ready: !me?.ready })} disabled={busy || me?.isHost}>
            <CheckCircle2 size={18} />
            {me?.ready ? 'Unready' : 'Ready'}
          </button>
          <button className="primary-button" onClick={() => request('room:start')} disabled={busy || !isHost}>
            <Play size={18} />
            Start game
          </button>
          <button className="danger-button" onClick={leaveRoom}>
            <DoorOpen size={18} />
            Leave
          </button>
        </div>
      </section>

      <aside className="panel settings-panel">
        <h2>Room settings</h2>
        <dl className="settings-list">
          <div>
            <dt>Players</dt>
            <dd>
              {gameState.players.length}/{gameState.settings.maxPlayers}
            </dd>
          </div>
          <div>
            <dt>Rounds</dt>
            <dd>{gameState.settings.rounds}</dd>
          </div>
          <div>
            <dt>Draw time</dt>
            <dd>{gameState.settings.drawTime}s</dd>
          </div>
          <div>
            <dt>Word choices</dt>
            <dd>{gameState.settings.wordCount}</dd>
          </div>
          <div>
            <dt>Hints</dt>
            <dd>{gameState.settings.hints}</dd>
          </div>
          <div>
            <dt>Visibility</dt>
            <dd>{gameState.isPrivate ? <Lock size={16} /> : <Globe2 size={16} />}</dd>
          </div>
        </dl>
        <p className="empty-copy">Everyone except the host needs to ready up before the game starts.</p>
      </aside>
    </main>
  );
}

function GameHeader({ gameState, isDrawer, leaveRoom, setNotice }) {
  const timeLeft = useCountdown(gameState.roundEndsAt);
  const inviteUrl = `${window.location.origin}?room=${gameState.code}`;

  async function copyInvite() {
    await navigator.clipboard?.writeText(inviteUrl);
    setNotice('Invite link copied.');
  }

  return (
    <div className="game-header">
      <div className="header-cluster">
        <span className="room-pill">{gameState.code}</span>
        <button className="icon-button" onClick={copyInvite} aria-label="Copy invite link" title="Copy invite link">
          <Copy size={17} />
        </button>
        <button className="icon-button" onClick={leaveRoom} aria-label="Leave room" title="Leave room">
          <DoorOpen size={17} />
        </button>
      </div>

      <div className="round-copy">
        <strong>
          Round {gameState.roundNumber}/{gameState.totalRounds}
        </strong>
        <span>{gameState.currentDrawerName} is drawing</span>
      </div>

      <div className="timer-pill">
        <Clock size={17} />
        {gameState.status === 'drawing' ? `${timeLeft}s` : 'Choosing'}
      </div>

      <div className="word-pill">{isDrawer ? gameState.word || 'Choose a word' : gameState.wordHint || 'Waiting for word'}</div>
    </div>
  );
}

function WordChooser({ gameState, isDrawer, request }) {
  if (gameState.status !== 'word-select') return null;

  return (
    <div className="word-chooser">
      {isDrawer ? (
        <>
          <strong>Pick a word</strong>
          <div className="word-options">
            {gameState.wordChoices.map((word) => (
              <button key={word} onClick={() => request('round:selectWord', { word })}>
                {word}
              </button>
            ))}
          </div>
        </>
      ) : (
        <strong>{gameState.currentDrawerName} is choosing a word</strong>
      )}
    </div>
  );
}

function DrawingToolbar({ color, isDrawer, setColor, setSize, setTool, size, tool }) {
  if (!isDrawer) return null;

  return (
    <div className="toolbar">
      <div className="segmented">
        <button className={tool === 'brush' ? 'active' : ''} onClick={() => setTool('brush')} title="Brush" aria-label="Brush">
          <Brush size={18} />
        </button>
        <button className={tool === 'eraser' ? 'active' : ''} onClick={() => setTool('eraser')} title="Eraser" aria-label="Eraser">
          <Eraser size={18} />
        </button>
      </div>

      <div className="color-swatches">
        {COLORS.map((item) => (
          <button
            key={item}
            aria-label={`Use color ${item}`}
            className={color === item ? 'selected' : ''}
            onClick={() => {
              setColor(item);
              setTool('brush');
            }}
            style={{ background: item }}
          />
        ))}
      </div>

      <label className="size-slider">
        Size
        <input min={2} max={56} type="range" value={size} onChange={(event) => setSize(Number(event.target.value))} />
      </label>

      <button className="tool-button" onClick={() => socket.emit('draw:undo')} title="Undo last stroke">
        <Undo2 size={18} />
        Undo
      </button>
      <button className="tool-button" onClick={() => socket.emit('draw:clear')} title="Clear canvas">
        <Trash2 size={18} />
        Clear
      </button>
    </div>
  );
}

function DrawingCanvas({ color, enabled, gameState, size, strokes, tool }) {
  const canvasRef = useRef(null);
  const activeStrokeId = useRef(null);
  const lastPoint = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    strokes.forEach((stroke) => drawStroke(context, stroke));
  }, [strokes]);

  function beginStroke(event) {
    if (!enabled) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = getCanvasPoint(event);
    const id = `${socket.id}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    activeStrokeId.current = id;
    lastPoint.current = point;
    socket.emit('draw:start', { id, color, size, tool, points: [point] });
  }

  function moveStroke(event) {
    if (!enabled || !activeStrokeId.current) return;
    const point = getCanvasPoint(event);
    const last = lastPoint.current;
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < 2) return;
    lastPoint.current = point;
    socket.emit('draw:point', { strokeId: activeStrokeId.current, point });
  }

  function finishStroke() {
    if (!activeStrokeId.current) return;
    socket.emit('draw:end', { strokeId: activeStrokeId.current });
    activeStrokeId.current = null;
    lastPoint.current = null;
  }

  return (
    <div className="canvas-wrap">
      <canvas
        ref={canvasRef}
        width={CANVAS_WIDTH}
        height={CANVAS_HEIGHT}
        onPointerDown={beginStroke}
        onPointerMove={moveStroke}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        onPointerLeave={finishStroke}
      />
      {!enabled ? (
        <div className="canvas-status">
          {gameState.status === 'drawing' ? `${gameState.currentDrawerName} is drawing` : 'Waiting for the next drawing'}
        </div>
      ) : null}
    </div>
  );
}

function Scoreboard({ currentDrawerId, hostId, players }) {
  return (
    <section className="panel scoreboard">
      <h2>Leaderboard</h2>
      <div className="score-list">
        {players.map((player, index) => (
          <div key={player.id} className="score-row">
            <span className="rank">{index + 1}</span>
            <span className="avatar-dot" style={{ background: player.avatarColor }} />
            <span className="score-name">
              <strong>{player.name}</strong>
              <small>
                {player.id === currentDrawerId ? 'Drawing' : player.id === hostId ? 'Host' : 'Player'}
              </small>
            </span>
            <span className="score-value">{player.score}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function ChatPanel({ gameState, isDrawer, request }) {
  const [text, setText] = useState('');
  const listRef = useRef(null);
  const inputMode = gameState.status === 'drawing' && !isDrawer ? 'guess' : 'chat';

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [gameState.messages]);

  async function submit(event) {
    event.preventDefault();
    if (!text.trim()) return;
    const eventName = inputMode === 'guess' ? 'guess:send' : 'chat:send';
    await request(eventName, { text });
    setText('');
  }

  return (
    <section className="panel chat-panel">
      <h2>{inputMode === 'guess' ? 'Guesses' : 'Chat'}</h2>
      <div className="messages" ref={listRef}>
        {gameState.messages.map((message) => (
          <div key={message.id} className={`message ${message.type}`}>
            <span>{message.playerName}</span>
            <p>{message.text}</p>
          </div>
        ))}
      </div>
      <form className="message-form" onSubmit={submit}>
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={inputMode === 'guess' ? 'Type your guess' : 'Send a message'}
          maxLength={80}
        />
        <button aria-label="Send message">
          <Send size={18} />
        </button>
      </form>
    </section>
  );
}

function WinnerBanner({ winner }) {
  if (!winner) return null;
  return (
    <div className="winner-banner">
      <Crown size={22} />
      <span>
        <strong>{winner.name}</strong> wins with {winner.score} points
      </span>
    </div>
  );
}

function NumberField({ label, max, min, onChange, value }) {
  return (
    <label>
      {label}
      <input min={min} max={max} type="number" value={value} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  );
}

function emitWithAck(event, payload = {}) {
  return new Promise((resolve, reject) => {
    socket.emit(event, payload, (response = {}) => {
      if (response.ok) resolve(response);
      else reject(new Error(response.error || 'Request failed.'));
    });
  });
}

function useCountdown(endAt) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);

  if (!endAt) return 0;
  return Math.max(0, Math.ceil((endAt - now) / 1000));
}

function getCanvasPoint(event) {
  const rect = event.currentTarget.getBoundingClientRect();
  return {
    x: Math.round(((event.clientX - rect.left) / rect.width) * CANVAS_WIDTH),
    y: Math.round(((event.clientY - rect.top) / rect.height) * CANVAS_HEIGHT)
  };
}

function drawStroke(context, stroke) {
  if (!stroke.points?.length) return;

  context.save();
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.lineWidth = stroke.size;
  context.strokeStyle = stroke.color;
  context.globalCompositeOperation = stroke.tool === 'eraser' ? 'destination-out' : 'source-over';

  context.beginPath();
  context.moveTo(stroke.points[0].x, stroke.points[0].y);

  if (stroke.points.length === 1) {
    context.lineTo(stroke.points[0].x + 0.1, stroke.points[0].y + 0.1);
  } else {
    for (let i = 1; i < stroke.points.length; i += 1) {
      const point = stroke.points[i];
      context.lineTo(point.x, point.y);
    }
  }

  context.stroke();
  context.restore();
}
