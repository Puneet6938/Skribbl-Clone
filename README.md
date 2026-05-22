# Skribbl Clone MERN

Live URL: pending deployment credentials in this workspace.

A MERN + Socket.IO clone of `skribbl.io` with multiplayer rooms, turn rotation, word selection, realtime canvas drawing, guesses, chat, hints, scoring, and a leaderboard.

## Stack

- React + Vite frontend
- HTML5 Canvas drawing surface
- Node.js + Express API/server
- Socket.IO realtime transport
- MongoDB + Mongoose for optional room snapshots

The game state is intentionally kept in memory for low-latency realtime play. If `MONGO_URI` is configured, room snapshots are persisted for observability and deployment validation.

## Local Setup

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

For production-style local verification:

```bash
npm run build
npm start
```

Open `http://localhost:5000`.

## Environment

Copy `.env.example` to `.env` and set:

```bash
PORT=5000
CLIENT_ORIGIN=http://localhost:5173
MONGO_URI=mongodb+srv://USER:PASSWORD@cluster.mongodb.net/skribbl-clone
```

`MONGO_URI` is optional for local play. Without it, the app still works with in-memory room state.

## Gameplay

1. A host creates a public or private room.
2. Players join by room code or invite URL.
3. Everyone readies up and the host starts the game.
4. The drawer chooses one of the offered words.
5. The drawer uses brush, colors, size, eraser, undo, and clear tools.
6. Other players guess in chat. Correct guesses score more when answered faster.
7. Turns rotate through all players for the configured number of rounds.
8. The final leaderboard declares the winner.

## Architecture

`server/src/game/Room.js` owns room state: players, scores, current drawer, word choices, hints, strokes, chat messages, and turn progression.

`server/src/game/RoomManager.js` wires Socket.IO events to room actions. It validates drawer-only canvas events, broadcasts personalized game state, schedules timers, reveals hints, and advances rounds.

The React client stores the latest `game:state` and listens for drawing deltas:

- `draw:start`
- `draw:point`
- `draw:end`
- `draw:undo`
- `draw:clear`

Canvas points are sent in a stable `1000 x 700` coordinate space, so strokes replay consistently across different screen sizes.

Guess matching is case-insensitive, trims whitespace, removes diacritics, normalizes punctuation to spaces, and requires an exact normalized match.

## Socket Events

Room and lobby:

- `room:create`
- `room:join`
- `room:joinRandom`
- `room:ready`
- `room:start`
- `room:leave`

Game:

- `round:selectWord`
- `guess:send`
- `chat:send`
- `game:state`

Drawing:

- `draw:start`
- `draw:point`
- `draw:end`
- `draw:undo`
- `draw:clear`

## Deploy

### Render

This repository includes `render.yaml`.

1. Push the project to GitHub.
2. Create a new Render Blueprint from the repository.
3. Add `MONGO_URI` as a secret environment variable.
4. After deploy, update the Live URL at the top of this README.

Render build command:

```bash
npm ci && npm run build
```

Render start command:

```bash
npm start
```

### Docker

```bash
docker build -t skribbl-clone-mern .
docker run -p 5000:5000 --env-file .env skribbl-clone-mern
```
