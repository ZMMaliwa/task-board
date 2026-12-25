# Task Board

A shared Kanban board. Drag tasks between columns and everyone with the link sees it happen live.

**[Try it live](https://task-board-clzz.onrender.com)** (free hosting, so the first visit can take a minute, and boards are cleared when it restarts)

![The board in light mode](docs/screenshot.png)

## Features

- **Live for everyone:** changes appear on every open copy of the board, with a count of who's here
- **Drag and drop** by mouse or touch, or focus a card's handle and use the arrow keys
- **No sign-up:** each visitor gets their own board with sample tasks, and shares it by link
- **Progress at a glance:** percentage done, work per column and late tasks
- **Search** by word, person or priority, without losing the board's layout
- **Keeps up:** changes show at once, go back if they fail, and the board reconnects by itself
- Light and dark mode, and a phone layout

## Tech stack

| Layer | Tools |
|---|---|
| Frontend | React 19, TypeScript, Vite, dnd-kit |
| Backend | Node.js 24, Express 5, WebSockets (`ws`), zod |
| Database | SQLite, using Node's built-in `node:sqlite` |
| Tests | Vitest |

## Run it

You need Node 24 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
npm test
npm run typecheck
```

For production, `npm run build` and then `npm start` serve everything from one address on port 4100.

## How it works

- **Changes go in over HTTP and come out over WebSockets.** One route handles each kind of change, so validation and rate limits live in one place. Sockets only send.
- **Each update is the whole board with a version number.** Boards hold up to 200 tasks, so this stays small, and a client only has to ignore anything older than what it has.
- **Changes show before the server answers.** They're sent in order, and if one fails the board returns to the server's copy.
- **Moves are a column and a position.** The server renumbers the column in one transaction, so two people moving cards at once can't leave a broken order.
- **Edits send only what changed,** so renaming a task doesn't undo someone else's move.

## Limits

- Anyone with a board's link can edit it. The link holds a random 96-bit id, and there are no accounts.
- Boards are deleted after two weeks without changes. On Render's free plan the disk is also cleared whenever the service sleeps, restarts or redeploys.
- Live updates are sent by a single server process. Running several would need something like Redis between them.

| Setting | Default | What it does |
|---|---|---|
| `PORT` | `4100` | Port to listen on |
| `DATABASE_PATH` | `board.db` | Where the SQLite file is kept |
| `TRUST_PROXY` | `0` | How many proxies in front of the app to trust for the visitor's address (Render needs `2`) |
