# Khaos, Inc.

An original turn-based turf-war strategy game for the browser: six bosses, an 8×8 flooded city,
simultaneous orders. Mechanically it belongs to the same genre as 1996's *Chaos Overlords*
(reference material from that game is kept locally and is not part of this repository). The 90
hireable crews come from a Shadowrun-themed roster; gear, venues and other text are original.

## Run

No build step, no dependencies. Needs Node 22.13 or newer (for the built-in `node:sqlite`).

```sh
cd game
node server/index.mjs        # http://<this machine>:8731
```

Single-player and hotseat games run entirely in the browser. Every game you start is autosaved
in its own slot in localStorage; **Saved games** on the title screen lists them so you can continue,
export or delete any of them (and import an exported file). When you're signed in to an account,
games you start are kept in the account too, so you can continue them on any browser you sign in
on; whichever copy is further along wins. After signing in you're asked whether to move this
browser's other saves into the account, and each card can be moved in or kept on this browser
only later. The server
adds multiplayer and stores those games in `data/khaos.db` (older installs: `blacktide.db` is renamed on first start). Back that file up to keep your saves.

Every account has a public profile at `/u/<username>`: games, wins and win rate by difficulty and
scenario, career totals, and recent games with standings and a chart of places week by week.
Multiplayer results are recorded by the server. A finished solo game counts once the server replays
it from its setup and recorded orders and gets the same ending, so solo records can't be edited.
Hotseat games, and games started before profiles existed, don't count.
Profiles also show 55 achievements (some tiered Bronze/Silver/Gold, a few hidden until earned),
defined in `src/engine/achievements.js`; changing a threshold there re-awards on the next start.

`/players` is the leaderboard: every player with a finished game, sortable by wins, win rate (from 5
games), achievements, games or last played, with a search. `/stats` shows what's being played:
games finished per day, online games running, popular scenarios, rivals and lengths, how players do
against each rival, and the most common and rarest achievements. Browser games (solo and hotseat)
are counted for it anonymously when they start and finish: only the settings and the game's seed
(so a reload doesn't count twice) are sent, never the player key or account. `/admin` adds every
account with its email, sign-up and last-seen times, open online games, sign-ups by week and solo
games that failed the replay check; it's for the usernames in `ADMIN_USERS` (comma-separated). An
admin can't rename away from that name, since whoever took it next would be an admin.

Settings come from environment variables: `PORT` (8731), `HOST` (0.0.0.0), `DATA_DIR` (./data),
`MUSIC_DIR` (./music), `BASE_PATH` (serve under a sub-path, e.g. `/khaos`), `TRUST_PROXY`
(set to 1 behind a reverse proxy or Cloudflare Tunnel so rate limits see real client IPs),
`ADMIN_USERS` (usernames who can open `/admin`).

Account emails (verification, password reset, email-change and deletion notices) need SMTP:
`SMTP_HOST`, `SMTP_PORT` (587), `SMTP_SECURE` (`starttls`, `tls` for port 465, or `none`),
`SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` (e.g. `Khaos, Inc. <noreply@example.com>`) and `PUBLIC_URL`,
the address players use (including any `BASE_PATH`), which every emailed link starts with. Links
are never built from the request's Host header. Without `SMTP_HOST` the emails, links included,
are written to the server log instead, which is handy for local testing.

## Multiplayer

Click **Multiplayer** on the title screen and enter a boss name. Your browser gets a private identity
key (stored in localStorage), so you can come back to your games later without a password.

**Accounts are optional.** **Sign in** (top right of the title screen) creates an account with a
username, email and password; the multiplayer games on that browser move into it, and signing in on
another browser brings them there too. In multiplayer, bosses show as `Boss name (username)`, or
`(guest)` for players without an account. From the account panel you can rename (the old name is
free for anyone straight away; 3 renames a day), change your password (signs out your other
browsers), see and sign out browsers, sign out, or delete the account. Deleting it closes lobbies you
host and hands your bosses in running games to the AI. The email confirms with a link, and
**Forgot your password?** emails a reset link that works once, for an hour; resetting signs out
every browser. Changing your email takes effect once the new address is confirmed.

- **Open games**: games waiting for players. 🔒 means a password is required. Or type a join
  code (`TIDE-XXXX`), or open an invite link (`?join=CODE`).
- **Create**: pick scenario, length, AI difficulty, number of human seats (the rest are AI) and an
  optional turn timer. In the waiting room the host can flip seats between human and AI, kick
  people, and start. Open seats become AI.
- **My games**: everything you're in. "your move" means the game is waiting on you.

Everyone plans at once. **Done** locks your orders for the turn, and the week resolves once every
human is done (or the turn timer runs out). Your plans are saved as you go, so a refresh or a dropped
connection loses nothing. Rival bosses show only their rank order. The comlink (✉) sends messages
to everyone or to the players you tick.

Host tools (Menu): **Save & close** pauses the game; it then sits in everyone's My games until the
host resumes it. **Hand to AI** lets the AI play an absent player's seat until they take it back.
**Roll back** returns to any of the last 30 turns. **Export save** downloads the game as JSON, and
Create → Import starts a new game from that file.

For another device, use the rejoin link in the in-game menu. It works like a password, so keep it private.

### Deploying

`Dockerfile` builds a dependency-free image; mount a volume at `/data` and, optionally, your
music at `/music`. `deploy/k8s/khaos-inc.yaml` has a namespace, PVC, Deployment and Service. Keep it
at **one replica** with the `Recreate` strategy, because state lives in SQLite and the live
connections are in memory. For a Cloudflare Tunnel, route a hostname to the Service; the 20 s
heartbeat keeps live updates open through Cloudflare. For account emails, uncomment the SMTP
settings and `PUBLIC_URL` in the manifest and put the SMTP login in a Secret named
`khaos-inc-smtp` (`kubectl -n khaos-inc create secret generic khaos-inc-smtp
--from-literal=SMTP_USER=... --from-literal=SMTP_PASS=...`); the Deployment picks it up if it exists.

```sh
docker build -t khaos-inc . && docker run -p 8731:8731 -v khaos-inc-data:/data -v "$PWD/music:/music:ro" khaos-inc
```

Tests: `node --test tests/` (engine rules, hidden-information checks, and an end-to-end
multiplayer run against a real server).

## Music

Background music plays from `game/music/` (a symlink to `../music`). Tracks play in natural order
(2, 3, … 10), advance automatically and loop. Controls live in the top bar (on/off, skip, volume)
and in Menu (adds previous track and the current track name). Settings persist between sessions.
After adding or removing tracks, regenerate the playlist:

```sh
node tools/make-playlist.mjs
```

## Crew portraits

The 90 crew portraits in `src/ui/portraits/` are 120×120 driver's-licence style ID photos: each crew
straight-on, head and shoulders, drawn in the style of its own battle sprite, on a blurred Tenements
backdrop. `tools/crew-portraits/make-crew-portraits.mjs` makes them with the local ComfyUI pipeline:

```sh
node tools/crew-portraits/make-crew-portraits.mjs design [id...]   # 3 candidates per crew (raw-id/, not committed)
node tools/crew-portraits/make-crew-portraits.mjs sheet [from] [n] # contact sheet to pick from
node tools/crew-portraits/make-crew-portraits.mjs pack <id> <pick> # finish one into src/ui/portraits/
```

Each candidate is generated on plain grey with the crew's sprite design as the style reference, then
cropped to ID framing, cut out and composited onto the backdrop. `tools/crew-portraits/picks.json`
records each crew's seed and pick, plus optional `backdrop` (any venue id) and `fillBottom` (clear grey
pockets between arms and body; off by default because it can eat light clothing).
The older code-drawn portraits (`tools/make-portraits.mjs`, `tools/portrait-specs.mjs`) are no longer
used for crews.

Headless balance check (all-AI games):

```sh
node tests/sim.mjs [games] [turns]
```

## Battle sprites

Full-body battle sprites are generated with a local SDXL model through ComfyUI (`tools/sprites/`): OpenPose skeletons keep the poses identical across crews, and IP-Adapter keeps each crew's look consistent across its frames. Each sheet in `src/ui/sprites/<id>.png` is a row of 128px frames (idle, two attack frames, hurt), described in `sprites.json`. Crews without their own sheet use `generic`.

```
node tools/sprites/make-sprites.mjs design <id>         # 4 candidate designs
node tools/sprites/make-sprites.mjs frames <id> <pick>  # animation frames from the chosen design
node tools/sprites/make-sprites.mjs pack <id>           # key, downscale, palette, outline
```

Descriptions and attack types live in `tools/sprites/crews.mjs`; picks and seeds in `picks.json`.

When a turn resolves, each sector you fought in plays out in turn in `src/ui/battle.js` (click **Next sector**, or Enter, to move on; Esc skips the rest), then the turn summary opens: your crews on the left, the opposition mirrored on the right, a strike and its return fire played together. Damage is simultaneous, so crews knocked to zero fight on and fall when the fight ends. Open `/#battle-demo` to see a sample fight.

`/#crews` is the crew gallery: every crew's portrait, sprite frames and sounds, with a stage that
previews its attack and defence against an identical twin (also dodge, no damage, wiped out).

Battle sounds are set per crew in `src/ui/crew-sounds.js`. Each event (windup, attack, hurt, evade,
fall) is a built-in synth effect name or an audio file under `src/ui/sounds/`; crews fall back to the
defaults for their attack type.

## Boss portraits

Players pick a portrait (and name) on the setup screen, or in the multiplayer lobby. There are 48
player portraits (`BOSS_FACES` in `src/engine/data.js`) and 6 robotic ones (`AI_FACES`) that only AI
bosses get, so rivals never take a portrait a player wants. Online, the server keeps portraits unique.
They're 128×128 scenes in `src/ui/bosses/`, from the same ComfyUI setup:

```sh
node tools/bosses/make-bosses.mjs design [id...]    # 4 candidates per portrait (all if none given)
node tools/bosses/make-bosses.mjs sheet             # tools/bosses/raw/candidates.png
node tools/bosses/make-bosses.mjs pack <id> [pick]  # pixelate candidate 0-3 into src/ui/bosses/
```

## Venue art

Each venue has a 152×96 pixel scene in `src/ui/venues/<id>.png`, shown in the district panel (the
SVG icon stands in for any venue without one). They come from the same local ComfyUI setup as the
battle sprites, as plain text-to-image scenes:

```sh
node tools/venues/make-venues.mjs design [id...]    # 4 candidates per venue (all venues if none given)
node tools/venues/make-venues.mjs sheet             # tools/venues/raw/candidates.png, one row per venue
node tools/venues/make-venues.mjs pack <id> [pick]  # pixelate candidate 0-3 into src/ui/venues/
```

Scene descriptions live in `VENUES` at the top of the script; seeds and picks in `tools/venues/picks.json`.

## Layout

```
src/engine/data.js   crews, gear, venues, scenarios (pure content)
src/engine/rules.js  game state, turn resolution, TUNING knobs
src/engine/rng.js    seeded RNG stored in the save, so saves replay deterministically
src/engine/ai.js     rival bosses
src/engine/view.js   per-player redacted views, orders as data (shared by client and server)
src/ui/              DOM UI (main.js, net.js multiplayer client, saves.js save slots, sync.js server copies, account.js, art.js, music.js, style.css)
server/              Node server: static files, REST + SSE API (index.mjs), rooms.mjs, store.mjs, accounts.mjs, saves.mjs, results.mjs + replay-worker.mjs (profile results), profile.mjs, mail.mjs (SMTP)
tools/               make-portraits.mjs (+ portrait.mjs, poses.mjs, pixel.mjs, portrait-specs.mjs), make-playlist.mjs
tests/               engine, net, saves, sync, accounts, mail and reset (email flows) tests; fake-smtp.mjs; sim.mjs (AI-vs-AI simulation)
deploy/k8s/          Kubernetes manifest
```

The engine has no DOM dependencies; the multiplayer server runs the same code authoritatively.

The city view is one continuous map of the Barrens with the 8×8 sectors drawn as borders over it, and
each boss's territory outlined as a single region. The map is drawn per game in `cityMap()` in
`src/ui/art.js` (building density follows sector tiers). To use a painted or generated map instead,
set `CITY_IMAGE` there to an image URL such as `src/ui/map/city.png`.

## Turn structure

1. Everyone plans orders (hotseat humans in sequence, or all at once online; AI plans on resolve).
2. Phases resolve for all players at once: instant (rest, lay low, lean on, study, pay off, tip off),
   strikes, transactions (buy, hand off, fence), hustle, movement, claims.
3. Hires arrive, eliminations happen, the clock advances, then tax, venue income and upkeep settle.

## Mechanics

The rules below follow the reference game wherever its code was decoded:
- **Combat**: roll a d6 pool of attacker force + combat rating − target armor; count 5+ (the AI's
  threshold depends on difficulty). Damage is at least pool/4. Targets hit back with half the hits.
  Disciplined unarmed fighters take no return fire. Crews laying low can dodge. All damage applies at once.
- **Detection**: pooled per player per district, using the best perception, +1 per extra crew, plus
  a bonus for sharp-eyed extras. Rival crews with stealth at or below that score are visible.
- **Patrols**: on the 3rd raid in 5 weeks the district goes neutral and drones sweep it for 3–5 weeks.
  Each crew there is hit with chance 115 − 5×stealth (−20 if laying low).
- **Rest**: force regained = successes on (recover + 4) d6.
