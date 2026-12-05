# Multiplayer plan

Goal: from the title screen, **Multiplayer** lets you create a game or join one, everything in the
browser. Play works like the original's network mode: everyone gives orders at once, a "waiting
for…" indicator, an optional turn timer, Comlink messages. Games autosave on the server and can be
reopened later from a lobby.

## 1. Architecture

**Authoritative server, thin clients.**

- A small Node server (`server/`) runs the existing engine (`src/engine/*`, unchanged in spirit) and
  is the only place turns resolve.
- Clients send orders and receive a **redacted view** of the game for their seat.
- Why not lockstep (every client runs the simulation)? It would require sending every client the
  full state, including rival crews, cash, research and the RNG seed. With hidden information that
  makes cheating trivial: anyone could open dev tools and see everything, or predict dice rolls.

**Transport: plain HTTP + Server-Sent Events. No WebSocket library.**

- The game is turn-based and low-traffic.
- Client → server: `fetch` POST (orders, ready, chat, lobby actions).
- Server → client: one SSE stream per connected player (`/api/games/:id/events`), carrying turn
  results, ready-state changes and chat. The browser's `EventSource` reconnects automatically.

**Zero npm dependencies.**

- `node:http` for the server, `node:sqlite` (built into Node 22.5+, confirmed available here) for
  storage, `node:crypto` for tokens.
- The same server also serves the static game files, replacing `python3 -m http.server`. That also
  fixes MP3 seeking: the server will support range requests.

```
browser ──POST /api/...──────────▶ server (node:http)
browser ◀──SSE /api/games/:id/events── │  engine (rules.js, ai.js)
                                         │  sqlite: games, seats, turns, chat
```

## 2. Engine changes (prerequisite, also improves single-player)

1. **Orders as data.** Today the UI mutates crew objects directly (`setOrder`, `hire`). Add:
   - `collectOrders(game, p)` → plain object: `{ crews: {id: order}, hires, fires }`
   - `applyOrders(game, p, payload)`, which validates every order against `availableOrders`,
     ownership, targets and cash, and drops anything illegal.

   Hotseat/local play uses the same path, so there's a single code path.
2. **Per-seat view: `viewFor(game, p)`.** It returns a copy with:
   - the RNG state and seed removed;
   - rival crews removed unless `canSee`, plus rival crews' orders;
   - rival cash, research progress, known gear, hire pools and pending hires removed;
   - venue ownership/resistance hidden in districts you don't own (the original hid rival sites);
   - events filtered to `p === null || p === seat`, and combats filtered to ones involving you.

   - rival scores, cash and crew counts removed. Each seat gets only `rank` (1–6, ties
     shared) for the ranking panel and boss bar.

   Public data stays: map ownership, raids/patrols, rank order, alive/eliminated, Done flags.
   Full stats for everyone are revealed only on the end-of-game screen.
3. **UI reads from a view, not the raw game.** `main.js` gets a small "game client" interface with
   two implementations: `LocalClient` (current behaviour: holds the full game, resolves locally) and
   `NetClient` (talks to the server). The rendering code only uses the view plus the player's draft
   orders.
4. **Tests:** order validation (illegal orders rejected), a redaction test (no hidden data leaks in
   `viewFor`, asserted by scanning for rival crew ids, `rng`, etc.), and determinism (same seed +
   same orders → identical result).

## 3. Lobby and game lifecycle

**Identity (no accounts).**

- On first visit the client generates a `playerKey` (random 128-bit, kept in localStorage) and asks
  for a display name.
- Joining a game issues a **seat token** bound to that seat. Holding it is what lets you reclaim the
  seat later.
- Tokens are also shown as a "rejoin link" you can copy, so you can move to another browser.

**Create game (host).** Choose:
- scenario, length, AI difficulty;
- turn time limit (none, 30s–5min, like the original);
- number of human seats (2–6; the rest are AI);
- game name (shown in the open-games list);
- optional password. If set, the game is listed with 🔒 and the password is required to take a seat.
  It's stored as a salted hash, never sent back to clients. Rejoining your own seat uses your seat
  token and needs no password.

The server returns a short **join code** (e.g. `TIDE-4KQ2`) and a shareable link (`/?join=TIDE-4KQ2`).

**Join game.** Enter a code or open the link → pick a free seat, name and color → land in the
**waiting room**: player list, ready checkboxes, chat. The host can kick someone, switch a seat
between human and AI, and press **Start** once seats are filled (or fill empty seats with AI).

**Lobby screen** (Multiplayer from the title screen) has three tabs:
- **Join:** a live list of open games on this server: name, host, scenario, length, seats filled
  (e.g. 3/4), turn timer, and a 🔒 badge if password-protected. Click to join; locked games ask for
  the password. Joining by code or link still works.
- **Create:** the settings above.
- **My games:** every game your `playerKey` holds a seat in, with status: waiting / in progress
  (turn N, "your move" badge) / paused / finished. Each one has Resume or Reopen.

## 4. Turn flow (networked)

1. **Command phase.** Each client edits orders locally. Drafts are sent to the server every few
   seconds and on every change. So a refresh or disconnect doesn't lose them, and the timer can use
   them if it runs out.
2. **Done.** Locks your orders for the turn, as in the original: there's no un-Done. The client
   asks for confirmation first (and warns about idle crews or orders with no target), and the server
   rejects any order changes from a seat that is Done. Everyone sees your "Wait" light go out.
   While waiting, the map and your locked orders stay viewable, and Comlink still works, as in the
   original's v1.1 patch.
3. **Resolve.** When every connected human is Done, or the timer expires (using drafts), the server:
   - runs `planAI` for AI seats (and for any human seat handed to AI);
   - calls `applyOrders` for each human, then `resolveTurn`;
   - autosaves;
   - pushes each player their new view plus their turn report (events and combats).
4. **Elimination / game over.** Eliminated players become spectators of the public map. The final
   screen shows the full stats table for everyone.

## 5. Saving and resuming

**Autosave every turn.** SQLite tables:

| table | contents |
|---|---|
| `games` | id, name, join code, settings, status, host seat, password hash (nullable), created/updated |
| `game_state` | game id → full engine JSON (latest), turn number |
| `turn_history` | game id, turn, full JSON snapshot (last N turns; allows host rollback/undo) |
| `seats` | game id, seat index, display name, color, type (human/AI), seat-token hash, playerKey hash |
| `drafts` | game id, seat, orders JSON, done flag |
| `chat` | game id, from seat, to-seats, text, turn, time |

- **Explicit Save** in multiplayer becomes **Save & close**. The host pauses the game; it moves to
  "paused" and the SSE streams close.
- **Reopen:** the host clicks Resume in *My games*. The game returns to a waiting room with each seat
  marked present/absent. Players see it in their own *My games* list (via playerKey), or the host
  re-shares the join code.
- **Missing players:** the host can continue with absent seats played by AI ("AI caretaker", which
  the player takes back on return), or wait.
- **Rollback (host only):** restore an earlier turn from `turn_history` if something goes wrong.
- **Export/import:** download the game JSON from the host menu. That also allows moving a game
  between servers or continuing it as a local hotseat game.

## 6. Robustness

- **Disconnects:** seat shows "offline"; the turn waits for them unless the timer is on. After a
  host-configured grace period, the host can hand the seat to the AI caretaker.
- **Host leaves:** the game keeps running server-side. Host powers move to the next human (or any
  human can pause).
- **Passwords:** salted scrypt hashes (`node:crypto`). Password attempts are rate-limited per IP
  and per game.
- **Validation:** the server rejects or strips illegal orders, and refuses changes after Done. Light rate limits on POST and chat.
  Tokens are stored hashed.
- **Versioning:** game JSON already has `version`. The server refuses to resume games from an
  incompatible engine version, or migrates them.

## 7. Comlink (chat)

- Send to one or more bosses, or everyone. Stored per game, with the last 50 shown.
- A blinking Comlink button when unread, as in the original. Messages are allowed while waiting on
  slow players (the original's best feature).

## 8. Hosting

**Now: home server on the LAN.** A friend joins over the existing VPN tunnel.

- `node server/index.mjs` binds `0.0.0.0:8731` (configurable).
- Players open `http://<home-server-ip>:8731`. The VPN friend uses the address it can route to.
- No TLS or accounts needed: the network itself is the security boundary. Room passwords stay
  optional.

**Later: k8s + Cloudflare Tunnel.** Built in from the start so moving is just a deploy:

- **Config by environment only:** `PORT`, `HOST`, `DATA_DIR` (SQLite file location), `BASE_PATH`
  (if served under a sub-path), `TRUST_PROXY` (read `CF-Connecting-IP` / `X-Forwarded-For` for
  logging and rate limits).
- **Relative URLs everywhere** in the client (`api/...`, `music/...`), so it works behind any
  hostname or path.
- **SSE through Cloudflare:** a heartbeat comment every 20s (Cloudflare drops idle connections at
  about 100s), `Cache-Control: no-cache`, `X-Accel-Buffering: no`. Clients resync full state on every
  reconnect, so a dropped stream never loses anything.
- **Health:** `GET /healthz`, for liveness/readiness probes.
- **Graceful shutdown:** on SIGTERM, finish any in-progress turn resolution, flush SQLite, and close
  SSE streams with a "server restarting" event so clients reconnect.
- **Single replica by design:** live game state and SSE connections sit in one process, and SQLite
  is a single file. Deploy as one pod (`replicas: 1`, `strategy: Recreate`) with a small
  PersistentVolumeClaim mounted at `DATA_DIR`. One pod comfortably handles many simultaneous games
  of this size. Scaling out would mean Postgres plus a pub/sub layer, which isn't needed.
- **Container:** a `Dockerfile` (`node:<lts>-alpine`, copy `game/`, `CMD node server/index.mjs`)
  and example manifests (`deploy/k8s/`: Deployment, Service, PVC) in phase 7. Music stays out of
  the image: mount it as a volume (`MUSIC_DIR`) so the image stays small and tracks can change
  without a rebuild.
- **When exposed to the internet:** turn on room passwords, the existing rate limits and request
  size caps. Optionally put Cloudflare Access in front if it should stay friends-only. Nothing in
  the app needs to change for that.

## 9. Implementation phases

1. **Engine refactor:** orders-as-data, `viewFor`, `LocalClient`, tests. Single-player keeps working;
   no visible change.
2. **Server core:** static files with range requests, SQLite schema, create/join/seat tokens, game
   start, orders/done/resolve, SSE push.
3. **Lobby UI:** title → Multiplayer → Join/Create/My games, waiting room.
4. **Networked play UI:** `NetClient`, Wait lights, turn timer, report delivery, spectator mode.
5. **Save/resume:** pause, *My games* resume flow, AI caretaker, rollback, export/import.
6. **Comlink chat.**
7. **Hardening, testing and deploy:**
   - a headless bot-client script that plays full games through the HTTP API (several bots + AI);
   - a multi-tab browser test;
   - reconnect and timer edge cases;
   - `Dockerfile` and example k8s manifests (`deploy/k8s/`).

## 10. Decisions

1. **Hosting:** home LAN + VPN now, k8s + Cloudflare Tunnel later (§8).
2. **Done locks:** no taking it back once submitted, as in the original (§4).
3. **Rivals:** only the ranking order is visible; no rival scores, cash or crew counts until the
   end-of-game screen (§2).
4. **Lobby:** lists open games, with an optional per-game password (🔒) (§3).
