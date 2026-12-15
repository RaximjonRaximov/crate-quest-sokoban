# 📦 Crate Quest: Sokoban

A full-stack **Sokoban** puzzle game. The board is drawn on HTML5 Canvas with tweened animation and Web Audio sound effects. A Node.js/Express backend keeps leaderboards honest by **replaying every submitted solution on the server**. Every generated puzzle is solvable, and a solver built into the browser can give you a hint whenever you get stuck.

![stack](https://img.shields.io/badge/frontend-Canvas%20%2B%20vanilla%20JS-ffb84d) ![stack](https://img.shields.io/badge/backend-Node.js%20%2F%20Express-5ee6b5) ![tests](https://img.shields.io/badge/tests-12%20passing-6b4fa8)

## Features

- **10-level campaign.** It starts with three tutorials. Levels unlock in order, and you earn ★★★ by matching the par.
- **Daily puzzle.** Everyone gets the same level each day. It is generated from the date, and the size grows towards the weekend (2 crates early in the week, up to 5 on Saturday). Future dailies can't be fetched early.
- **Endless generated levels.** There are four sizes (S/M/L/XL, 2–5 crates). Levels are seeded, so `#/play/R-m-abc123` is a level you can share.
- **Solvable by design.** The generator works backwards. It starts with every crate on a goal and *pulls* crates around at random. Reversing those pulls is always a valid solution.
- **💡 Hints.** A push-optimal BFS solver runs in a **Web Worker**. It prunes dead squares and frozen 2×2 blocks, and plays you up to the next push. Runs that use a hint are not submitted to the leaderboard.
- **Deadlock warning.** A crate that can never reach a goal turns red and a warning appears.
- Undo/redo history, restart, click-to-walk (shortest path), keyboard/WASD, swipe and an on-screen d-pad on mobile.
- **Replay-verified leaderboards.** The client sends its LURD move list, and the server replays it, checks that it solves the level, and ranks it by moves, then pushes, then time. Each player's best run is kept.
- **Watch replays.** Click any leaderboard entry to watch that solution play out.
- **Level editor.** Paint walls, floor, goals, crates and the player. You can import or export XSB, and ask the solver whether the level is solvable. To **publish** a level you must beat it in test play first; the server verifies your solution and rejects duplicates.
- **Community levels** with likes (one per voter) and play counts.

## Tech stack

| Layer | Details |
| --- | --- |
| Frontend | Vanilla JS, HTML5 Canvas renderer (`public/render.js`), Web Audio, Web Worker solver |
| Shared engine | `public/engine.js` (UMD): rules, XSB parser/serializer, LURD replay, live-square analysis, BFS solver, reverse-play generator, seeded PRNG |
| Backend | Node.js 20+, Express 4, JSON file storage with atomic writes |
| Tooling | `node:test`, Dockerfile with healthcheck, GitHub Actions (Node 20/22 + Docker build) |

## Run locally

```bash
git clone https://github.com/RaximjonRaximov/crate-quest-sokoban.git
cd crate-quest-sokoban
npm install
npm start          # http://localhost:3000
npm test           # 12 tests: engine + API
```

With Docker:

```bash
docker build -t crate-quest .
docker run -p 3000:3000 -v crate-data:/data crate-quest
```

Environment variables: `PORT` (default `3000`) and `DATA_FILE` (default `./data/db.json`).

## Controls

| Key | Action |
| --- | --- |
| Arrows / WASD | Move or push |
| Click a tile | Walk there |
| Z / Backspace | Undo |
| Y | Redo |
| R | Restart |
| H | Hint |

## API

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/health` | Health check |
| GET | `/api/levels` | Campaign list with par, best score and play count |
| GET | `/api/level/:key` | Level XSB and top-10 leaderboard. Keys: `L01`, `D-YYYY-MM-DD`, `R-<s\|m\|l\|xl>-<seed>`, `C-<id>` |
| GET | `/api/daily` | Today's daily key |
| GET | `/api/random?size=m&seed=` | A random (or seeded) level key |
| POST | `/api/scores` | `{ key, name, moves: "lurdLURD…", timeMs }`, replay-verified |
| GET | `/api/scores/:key` | Leaderboard (`?limit=` up to 100) |
| GET | `/api/replay/:id` | Full move list of a leaderboard run |
| POST | `/api/custom` | Publish `{ name, author, xsb, solution }`; the solution must solve the level |
| GET | `/api/custom?sort=top\|new` | Community levels |
| POST | `/api/custom/:id/like` | Like a level (once per voter) |
| GET | `/api/stats` | Global stats |

Moves use standard **LURD** notation. Lowercase is a walk, and uppercase is a push (the server normalises the case).

## Project structure

```
public/  engine.js · render.js · app.js · solver-worker.js · index.html · style.css
src/     levels.js (campaign, par from the solver) · store.js (JSON persistence)
server.js  Express app (createApp for tests)
test/    engine.test.js · api.test.js
```

## License

MIT
