# Accounts and saved games plan

Goal: a player can keep any number of single-player/hotseat games, list them, continue any of them
and delete the ones they want to abandon. With an optional account (username + password, reset by
email) the same saves and multiplayer games follow them to any browser.

Constraints carried over from the multiplayer plan: no npm dependencies, one server process, SQLite,
anonymous play keeps working with no sign-up.

## 1. Where things stand

- Local games save to one localStorage key, `khaos-save`. Both the Save button (`main.js:744`) and the
  end of every turn (`main.js:607`) write it, so a new game overwrites the old one after its first turn.
- Multiplayer identity is a random browser key (`khaos-key`, `net.js`). Seats store `sha256(key)` in
  `seats.key_hash`, and "My games" queries by it. Another browser can only get in through a per-game
  rejoin link.
- A full game state is about 20 KB at the start and about 45 KB after 40 weeks. That's well within
  localStorage limits and the server's 512 KB body cap.

## 2. Identity model: owner hashes

Everything the server stores per player (seats, saves) is keyed by an **owner hash**:

- **Anonymous browser:** owner = `sha256(key)`, the same as today.
- **Browser signed in to an account:** owner = the account's `owner_hash`, a random value
  (`acct:` + 32 random bytes in hex) that's never sent to a client.

One function in `server/index.mjs` replaces `playerKeyHash(req)` everywhere:

```
ownerOf(req) = devices[sha256(key)] ? accounts[device.account_id].owner_hash : sha256(key)
```

Seats and game logic don't change. `seats.key_hash` just means "owner" from here on, and the column
name can stay.

Signing in **merges** the browser's anonymous data into the account: one transaction re-points
`seats.key_hash` and `saves.owner_hash` from `sha256(key)` to the account's `owner_hash`.
**Rooms that are loaded in memory cache their seats**, so they have to be updated as well:
`Rooms.repoint(from, to)` walks `this.rooms`. A new browser never needs a new key. Its existing key
just gets attached to the account as a device.

Signing out deletes the device row and makes the client **generate a fresh key**. Without that, the
browser would go back to being the anonymous owner of whatever it had before it signed in, which is
now the account's.

### Seat tokens across devices

Today `join()` replaces a seat's single `token_hash` whenever the owner reclaims it. With two
signed-in browsers, each reclaim would kick the other, and they'd keep kicking each other. Move
tokens to their own table so a seat can have several:

- `seat_tokens(game_id, seat, token_hash, created_at)`. `join()` for an owner who already has the
  seat adds a token instead of replacing one.
- Kick, leave and seat-type changes delete every token for that seat.
- `requireSeat` looks the token up in this table. Backfill it from `seats.token_hash` on startup.
  Drop the old column later.
- Rejoin links keep working, since they're just tokens.

## 3. Schema (additive, `CREATE TABLE IF NOT EXISTS`)

```sql
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,   -- 3–20 chars, [A-Za-z0-9_-]
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,      -- stored trimmed + lowercased
  email_verified INTEGER NOT NULL DEFAULT 0,
  password_hash TEXT NOT NULL,                    -- scrypt$salt$hash (async scrypt, see §8)
  owner_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  password_changed_at INTEGER NOT NULL
);
CREATE TABLE devices (
  key_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  label TEXT,                                     -- from User-Agent, e.g. "Firefox on Linux"
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE TABLE auth_tokens (                        -- password reset + email verification
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL,                          -- reset | verify
  email TEXT,                                     -- address being verified (supports email change)
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE TABLE saves (
  owner_hash TEXT NOT NULL,
  id TEXT NOT NULL,                               -- client-generated, random
  summary TEXT NOT NULL,                          -- JSON, see §5
  state TEXT,                                     -- NULL once deleted
  turn INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,                             -- tombstone
  PRIMARY KEY (owner_hash, id)
);
CREATE TABLE seat_tokens (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  seat INTEGER NOT NULL,
  token_hash TEXT NOT NULL PRIMARY KEY,
  created_at INTEGER NOT NULL
);
CREATE INDEX seat_tokens_seat ON seat_tokens(game_id, seat);
```

Tombstones and used or expired tokens are pruned by a daily `setInterval`: tombstones after 90
days, tokens after a day.

## 4. Accounts

### API (`/api/account/...`, every request still carries `X-Player-Key`)

| Endpoint | Does |
|---|---|
| `GET /account` | `{ signedIn, username, email, emailVerified, smtp }` or `{ signedIn: false, smtp }` |
| `POST /account/register` `{username, email, password}` | Creates the account, attaches this device, merges its anonymous data, sends a verification email |
| `POST /account/login` `{login, password}` | `login` is a username or email. Attaches this device and merges. |
| `POST /account/logout` | Deletes this device. The client then rotates its key. |
| `POST /account/logout-all` | Deletes every device except this one |
| `GET /account/devices` / `POST /account/devices/:hash/remove` | Lists and revokes devices |
| `POST /account/password` `{current, next}` | Changes the password and signs out the other devices |
| `POST /account/username` `{password, username}` | Renames the account. The old name is free for anyone straight away. |
| `POST /account/email` `{password, email}` | Sends a verification email to the new address. It replaces the old one only after it's confirmed. |
| `POST /account/verify` `{token}` | Marks the email verified (or applies a pending email change) |
| `POST /account/resend-verify` | Rate-limited |
| `POST /account/forgot` `{email}` | Always returns the same `{ok:true}`. Emails a reset link if an account matches. |
| `POST /account/reset` `{token, password}` | Sets the password, uses up the token, signs out **all** devices, then signs this one in |
| `POST /account/delete` `{password}` | Deletes the account and everything stored under it on the server (§4, Deleting an account) |

### Rules

- **Usernames can be renamed.**
  - Renaming needs the password and is limited to 3 renames per day per account.
  - Changing only the capitalisation (`clay` → `Clay`) is allowed even though usernames are unique
    regardless of case.
  - A name freed by a rename or an account deletion can be registered or taken by anyone
    **straight away**.
- **Why reusing a name doesn't confuse games:** seats and chat point to the account's owner hash,
  never to the username text. Every game looks the username up live (§7), so:
  - a rename shows up at once in every game the player is in, current and past;
  - whoever takes a freed name later gets none of the old holder's games, seats or chat.
- **Live games update straight away:** after a rename, every loaded room where the account holds a
  seat sends a `meta` update, so open tables show the new name without a refresh.
- Passwords must be 8 to 200 characters and can't equal the username or email. No composition rules.
- Login errors are always "Wrong username or password". When the user doesn't exist, check against a
  dummy hash so the response takes the same time either way.
- Reset tokens are 32 random bytes, stored as sha256, valid for **1 hour**, single use. A new
  request invalidates earlier unused ones. Verification tokens are valid for 7 days.
- Reset is allowed whether or not the email is verified. Verification only shows a badge and catches
  typos while the player is still around to fix them.

### Client (`src/ui/account.js`, new)

- On the title screen, top right: **Sign in** when signed out, or a username chip that opens the
  account modal.
- The modal has Sign in / Create account / Forgot password tabs. When signed in it shows username,
  email (verified or not, with Resend), change username, change password, change email, devices, sign out, sign
  out everywhere, and **Delete account**.
- Before register or login, a line explains: "Your multiplayer games on this browser will move into
  your account. You'll be asked about your saved games next." See §6, Moving browser saves into an
  account.
- On load, `?reset=TOKEN` opens a "Choose a new password" form and `?verify=TOKEN` calls verify and
  shows a toast. Either token is removed from the address bar right away with
  `history.replaceState`.
- If the server reports `smtp: false`, show "Password reset isn't set up on this server" and skip
  the email steps.

### Deleting an account

**UI.** Under Delete account, a modal lists what will happen and asks for two things: the password,
and the username typed out to confirm. It has a checkbox "Also delete the saved games on this
browser", ticked by default. Buttons: [Keep my account] [Delete account].

**Server**, in one transaction (`Rooms.deleteOwner(ownerHash)`):

1. **Saves:** hard-delete every `saves` row for the owner. No tombstones are needed, because no
   browser is signed in to the owner any more.
2. **Multiplayer seats**, for each game where the owner holds a seat:

   | Game status | What happens |
   |---|---|
   | Lobby, they're the host | The game is deleted (the same as the host leaving today) |
   | Lobby, not the host | The seat is emptied (the same as leaving) |
   | Playing or paused | The seat goes to the AI for good (`caretaker`, `key_hash` cleared, every seat token deleted). The boss name stays so the game still makes sense. If they were host, host passes to the next human seat that has an owner. If there isn't one, the game is deleted. |
   | Over | `key_hash` cleared. The game stays in the other players' My games. |

   Rooms loaded in memory get the same changes, and connected players get a `meta` update.
3. **Account:** delete the `accounts` row. `devices` and `auth_tokens` go with it through cascade.
4. After the commit, send a short "Your Khaos, Inc. account was deleted" email.

Chat messages stay, because they belong to a seat in a game, not to the account. Once the account
is gone they show only the boss name.

**Client.** The deleting browser rotates its key. If the checkbox was ticked, it also clears its
local save slots. Any other browser that was signed in finds out on its next request
(`signedIn: false`), rotates its key and shows "You've been signed out". Saved games on those
browsers stay there as local-only saves, since they're on that person's own machine. If that browser
syncs later, it uploads them under its new anonymous key.

## 5. Email (`server/mail.mjs`, no dependencies)

A minimal SMTP client built on `node:net` and `node:tls`, about 120 lines:

- Connect with implicit TLS (port 465) or plain TCP plus `STARTTLS` (587). `none` is only for local
  testing.
- `EHLO`, then `AUTH PLAIN` (fall back to `AUTH LOGIN`), `MAIL FROM`, `RCPT TO`, `DATA` with
  dot-stuffing and CRLF line endings, `QUIT`. Check every reply code, with a timeout of 15 s.
- Messages are plain text, UTF-8, with `Date`, `Message-ID`, `From`, `To` and `Subject` headers.
- `sendMail()` runs in the background after the HTTP response is sent, so a slow mail server
  doesn't slow the request or reveal whether an account exists. Failures are logged without the
  token.
- If `SMTP_HOST` isn't set, the email (including its link) is written to the console log instead,
  for local development.

The Node standard library has no SMTP client. Writing this one keeps the "no npm dependencies" rule;
the alternative would be adding nodemailer.

### Configuration

| Env | Default | Notes |
|---|---|---|
| `PUBLIC_URL` | none (required for email) | e.g. `https://khaos.example.com` (include `BASE_PATH`). Links are **never** built from the `Host` header, so a forged header can't redirect reset links. |
| `SMTP_HOST` | unset, so emails are logged | |
| `SMTP_PORT` | 587 | |
| `SMTP_SECURE` | `starttls` | `starttls` \| `tls` \| `none` |
| `SMTP_USER` / `SMTP_PASS` | | Secret |
| `MAIL_FROM` | | e.g. `Khaos, Inc. <noreply@example.com>` |

Kubernetes: add a `Secret` named `khaos-inc-smtp` (keys `SMTP_USER`, `SMTP_PASS`) referenced with
`envFrom`. Host, port, sender and `PUBLIC_URL` go in plain `env` in `deploy/k8s/khaos-inc.yaml`.
The README documents both.

## 6. Single-player saves

### Local slots (works without the server or an account)

- `newGame` callers in `main.js` give each game `local.id` (random, 12 bytes base64url) and
  `local.createdAt`.
- Storage:
  - `khaos-saves` holds an index, `{ [id]: summary }`.
  - `khaos-save:<id>` holds the full state.
- `summary` = `{ id, scenario, timeLimit, difficulty, week, humans: [{name, face}], over, winner, updatedAt, synced, localOnly }`.
  `localOnly` means the player chose to keep this save off their account (see below).
- Saves happen in the same two places as now: autosave after each turn resolves, and the Save
  button. Both write that game's own slot.
- `migrate.js` moves an existing `khaos-save` into a slot with a new id the first time it runs.
- If localStorage is full (`QuotaExceededError`), show a toast suggesting the player delete old
  saves. Never fail silently.
- All of this lives in a new `src/ui/saves.js` that only touches `localStorage`, so it can be
  tested under Node with a stub.

### Server copy (sync)

The browser stays authoritative for its own single-player games. Cheating in single-player only
affects the player, so the server just stores what it's sent.

| Endpoint | Does |
|---|---|
| `GET /api/saves` | Summaries plus tombstones (`{id, deletedAt}`) for `ownerOf(req)` |
| `GET /api/saves/:id` | Full state |
| `PUT /api/saves/:id` `{summary, state, turn}` | Upsert. Returns **409 with the server summary** if the server has a higher `turn` or a tombstone. Limit: 100 live saves per owner. |
| `DELETE /api/saves/:id` | Sets the tombstone and clears `state` |

**Signed-in players only** (changed while building it). Anonymous sync would add nothing, since the
browser key lives in the same localStorage as the saves. It would also slip anonymous saves into an
account at sign-in without asking. Each index entry records the account it belongs to (`acct`, the
account id from `GET /api/account`), so only that account's saves sync. Saves made while signed out,
or tagged with a different account, are only ever moved through the prompt below.

**Sync rules** (`saves.js`):

1. After each local save, `PUT` in the background, unless the save is `localOnly`. If it fails, mark
   the save `synced: false` and retry the next time the list is opened.
2. Opening the Saved games list fetches `GET /api/saves`, then:
   - server-only saves appear in the list, and the state is downloaded when the player continues;
   - unsynced local saves are uploaded, except `localOnly` ones;
   - a tombstone deletes the local copy;
   - when both sides have a save, the higher `turn` wins.
3. On a 409, keep the newer server copy and warn: "This game was played further on another device;
   loaded week N." The older local state is dropped.
4. If the server can't be reached (offline, or files served statically), local slots still work
   and nothing syncs.

### Moving browser saves into an account

Players switching to an account will have saved games that exist only in this browser's
localStorage. These come from three places:
- the old single `khaos-save`, which phase 1 already moves into a slot;
- slots created before server saves shipped;
- slots created while offline.

Every save that isn't in an account is browser-only, so the client has to upload it. Moving them is
**always offered, never silent**, because the browser could be a shared computer whose saves belong
to someone else.

**When it's offered.** The browser is signed in and has at least one slot with `synced: false` and
`localOnly` not set. That's checked:
- straight after register or login;
- on every load while signed in.

The load check means players who signed up in phase 2 are offered it as soon as phase 4 ships.

**The prompt** is a modal listing the saves as small cards, each with a checkbox (all ticked by
default):
> **Move saved games into your account?**
> This browser has 4 saved games that aren't in your account yet. Moved games can be continued from
> any browser you sign in on.
> [Not now] [Keep selected on this browser only] [Move selected]

- **Move selected** uploads the ticked saves.
- **Keep … only** marks the unticked saves `localOnly`, so the prompt won't ask about them again.
- **Not now** changes nothing, so the prompt returns on the next load.

**Upload** (`saves.js`, `moveLocalSaves(ids)`):

- The client sends one `PUT /api/saves/:id` per save, one after another, with a progress line
  ("Moving 2 of 4…"). There's no bulk endpoint: a few saves of up to about 150 KB each would go
  past the 512 KB body limit.
- A save is marked `synced: true` only after the server confirms it. The local copy is kept, so the
  game still works offline.
- **Same id already on the server**, which can happen if this browser was signed in before:
  - the existing rule applies, and the higher turn wins;
  - on a 409 the server copy wins and the local copy is replaced by it.
  - A tombstone means the game was deleted elsewhere. The local copy is removed and the result
    message mentions it.
- **Over the 100-save cap:** the most recently played saves are moved first. The rest stay
  browser-only, and the result message says how many and suggests deleting old games.
- **Failures** (network, quota): those saves stay `synced: false`. The result reads, for example,
  "Moved 3 of 4. The rest will try again next time." The prompt comes back on the next load for
  whatever is left.
- **Result toast:** "Moved 4 saved games into your account."

**Later changes.** A `localOnly` save's card has a **Move to account** action that uploads it and
clears the flag. A synced card has **Keep on this browser only**, which removes the server copy
with a `DELETE` and sets the flag. That second action gets its own confirmation, because the other
browsers will lose the game.

**Signing out** keeps every local slot on the browser. Saves that were synced stay visible locally
but stop syncing, because the browser's new anonymous key doesn't own them. If the player signs in
again, they line up with the server copies by id.

### Saved games screen

- Title screen: **Continue** (resumes the most recent game, shown only if one exists) and
  **Saved games (n)**.
- The list is sorted by last played. Each card shows:
  - boss portraits and names;
  - scenario, "Week 12 of 52" (or "Week 12" for untimed scenarios), and rival difficulty;
  - when it was last played, as relative time;
  - a status: In progress, Won or Lost;
  - a small "only on this browser" note when it isn't synced.
- Card actions: **Continue**, **Export** (downloads the `khaos-save` JSON), **Delete**. When signed
  in, cards also have **Move to account** or **Keep on this browser only** (see above).
- A footer **Import** button loads an exported single-player file into a new slot.
- **Delete confirmation** is a modal, not `confirm()`:
  > **Abandon this game?** Wealth, week 12 of 52, with Clay and Player 2.
  > It will be deleted from every browser signed in to your account. This can't be undone.
  > [Keep it] [Delete game]

  It deletes the local slot and sends `DELETE` to the server. If the server can't be reached, it
  queues a pending delete in `khaos-saves-pending` and sends it on the next sync.
- Finished games stay in the list, marked Won or Lost, until the player deletes them.

## 7. Multiplayer with accounts

- `ownerOf` replaces `playerKeyHash` for create, import, join and my-games, so "My games" is the
  same on every signed-in browser. Opening a game there calls `join()`, which adds a seat token for
  that device (§2).
- The client already handles a 401 from a stale token: it calls `join()` again and keeps the new
  token.

### Boss names and usernames

- Players still choose a **boss name** (and portrait) for each game, when they create or join it.
  It's stored in `seats.name`, as today.
- The server adds `username` to every seat it sends (in `summary()` and `meta()`). It finds it by
  looking up `seats.key_hash` in `accounts.owner_hash`. Because it's looked up every time, never
  copied, a deleted account simply shows no username. Usernames are public, so sending them to
  everyone at the table is fine.
- Everywhere a human boss is named in a multiplayer game, show **`Boss name (username)`**, with the
  username dimmed:
  - lobby and open-games list (the host);
  - waiting-room seats;
  - boss bar and rankings;
  - comlink sender and recipient list;
  - turn-result lines;
  - the end-of-game screen.

  Where space is tight (boss bar chips), show the boss name alone and put the username in the
  `title` tooltip. AI seats show no username.
- Anonymous players show **`Boss name (guest)`**. That tells other players the name isn't tied to an
  account, so anyone could be using it.
- One helper renders this everywhere: `bossLabel(seat, { compact })` in `main.js`. Usernames are
  limited to `[A-Za-z0-9_-]`, but they still go through `esc()` like any other text.
- Hotseat and single-player games are on one screen, so they don't show usernames.
- Later, the title screen could show one **Games** list combining saves and multiplayer games with
  "your move" flags. Accounts with verified emails also make "your move" email notifications
  possible. Both are left out of this plan.

## 8. Security checklist

- scrypt with a random salt per hash (reuse the `hashPassword` format), but switch to the **async**
  `crypto.scrypt` for accounts, so login doesn't block live game streams. Game-password checks can
  keep the sync version.
- Rate limits (existing token buckets):
  - login: 10/min per IP and 5/min per username;
  - register: 5/hour per IP;
  - forgot: 5/hour per IP and 3/hour per email;
  - verify/reset submissions: 10/min per IP.
- Every token (reset, verify, seat, device key) is stored only as sha256. Tokens never appear in
  logs.
- `Referrer-Policy: no-referrer` on `index.html`, since reset links carry the token in the URL.
- No account enumeration: forgot-password always returns the same answer, and login errors are
  generic. Register does reveal "username taken". That's unavoidable and fine.
- CSRF: the API needs the custom `X-Player-Key` header and a JSON body, which a cross-site form
  can't send. Keep it that way: no cookie auth.
- A reset or password change revokes the other devices, so a stolen key stops working.

## 9. Tests (`node --test tests/`)

- `accounts.test.mjs`:
  - register, login and logout;
  - the merge re-points seats in the database **and** in loaded rooms;
  - username and email uniqueness ignores case;
  - wrong-password timing path;
  - logout-all and password change revoke devices;
  - account deletion, for each game status: lobby host (game deleted), lobby guest (seat emptied),
    playing (AI takes over, host moves on, game deleted when no human is left), over (owner
    cleared). Also: saves are gone, devices are revoked, the username can be registered again at
    once, and the deleted user's old seats show no username;
  - rename:
    - needs the password, and the 4th rename in a day is refused;
    - a capitalisation-only change is allowed;
    - the old name can be registered at once by someone else, and its new holder doesn't see the
      previous holder's games;
    - existing seats show the new name;
    - connected players get a `meta` update;
  - `summary()`/`meta()` include `username` for account seats, nothing for guests, nothing for AI.
- `reset.test.mjs`:
  - forgot gives the same response for known and unknown emails;
  - a token works once, expires, and is invalidated by a newer one;
  - a reset revokes all devices.
- `mail.test.mjs`: a fake SMTP server on `node:net` checks the command sequence, AUTH, dot-stuffing
  and failure handling. Includes a STARTTLS case with a self-signed certificate.
- `saves.test.mjs`:
  - server side: PUT/GET/DELETE, 409 on an older turn, tombstones block re-upload, owner isolation,
    the per-owner cap;
  - client side (`saves.js` with a localStorage stub): migrating `khaos-save`, merge rules, pending
    deletes;
  - moving browser saves (`saves.js` with a stubbed `fetch`):
    - when the prompt appears (signed in, unsynced, not `localOnly`) and that it doesn't appear
      for `localOnly` saves;
    - a save is marked synced only after the server confirms it;
    - 409 and tombstone handling;
    - over the cap, the newest go first and the rest stay local;
    - after a partial failure, the prompt returns for the rest;
    - the legacy `khaos-save` goes from the phase 1 slot all the way into the account.
- Extend `net.test.mjs`: two devices on one account both hold valid tokens for the same seat, and a
  kick revokes both.

## 10. Phases (each ships on its own)

1. **Local save slots**: `saves.js`, the migration, the Saved games screen with delete
   confirmation, export and import. This fixes the overwrite bug.
2. **Accounts core**:
   - the `accounts`, `devices` and `seat_tokens` tables;
   - `ownerOf` and the merge;
   - register, login, logout, devices and password change;
   - username rename and account deletion;
   - showing `Boss name (username)` in multiplayer;
   - the account UI.

   Emails are logged to the console at this stage.
3. **Email**: `mail.mjs`, verification, forgot/reset, `PUBLIC_URL`, the k8s Secret, README.
4. **Server saves**:
   - the `saves` table and endpoints;
   - sync and tombstones;
   - the "only on this browser" note;
   - the **Move saved games into your account** prompt with the Move/Keep card actions. It shows
     up for players who already have accounts the first time they load after this phase ships.

## 11. Open questions

None at the moment. Decisions so far:

- usernames can be renamed;
- a username freed by a rename or an account deletion is available again straight away;
- account deletion is supported;
- players choose a boss name for each game, shown with their username;
- browser saves move into the account when the player agrees in a prompt, with a choice for each
  save.
