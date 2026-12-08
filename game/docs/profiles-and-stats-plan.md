# Public profiles, stats and (later) achievements

Every account gets a public profile page showing career stats and recent games. Achievements are
not built yet, but the design is shaped so they drop in on top of the same data.

## 1. The core problem: trusting results

Multiplayer games resolve on the server, so their results are trustworthy as they stand.

Solo games run in the browser. Anything the browser reports could be edited: "I beat Psychopath in
four weeks". For a private stats page that would hardly matter. On a public profile, and for
achievements, it does.

**The engine is deterministic.** `newGame` takes a seed, the AI draws only from the game's own
seeded generator, and there's no `Math.random` or clock in `src/engine`. A game is therefore fully
determined by its setup plus the orders each human gave each week. So:

- The client records each human's orders per week (`collectOrders`, the same payload that
  `applyOrders` consumes) in the save itself: `game.setup` (the `newGame` arguments) and
  `game.orderLog` (`[{ turn, p, orders }]`).
- When a finished game reaches the server, the server **replays it**: `newGame(setup)`, then for
  each week `applyOrders` for each human, `planAI` for the AI and `resolveTurn`. It accepts the
  result only if the replay reaches the same final state (compare turn, winner, scores, and a hash
  of the state).
- Cost: an AI-vs-AI 208-week game simulates in about 0.5 s (`tests/sim.mjs`). Replays run one at a
  time in a queue (later in a worker thread if needed), never inside a request.
- Size: about 1 KB of orders a week, so ~200 KB for the longest game, uploaded with the save the way
  saves already are.

A solo result counts only if it replays. Games that can't (started before this ships, so no
`setup`/`orderLog`) are simply not counted. Nothing is shown as "unverified".

Multiplayer results are recorded by the room directly when the game ends.

**Engine version.** A replay only works under the rules the game was played with. `ENGINE_VERSION`
(in `rules.js`) is stamped on each game, and the server refuses to replay a game from another
version. A reference game in `tests/replay.test.mjs` fails whenever turn results change, until the
version is bumped. So a balance change ships with a bump, and games in progress at that moment stop
being countable (they still play normally).

**Legitimate setups only.** The server also checks `setup` is one the game screen can make: six
bosses, one human, a known scenario and length, difficulty 0-3. Otherwise someone could replay a
real game against one weak rival.

**Size.** Measured: a 52-week game's order log is about 36 KB next to a ~50 KB state; a 208-week
game's is about 200 KB. Browser storage (about 5 MB) holds fewer saves than before; a full storage
already shows a "delete some old saves" message. Save uploads may be up to 2 MB (other requests stay
at 512 KB). Compressing saves (`CompressionStream`) is the fix if it becomes a problem.

## 2. What counts

- **A finished game** is one that reached `game.over`. In multiplayer, being eliminated finishes it
  for that seat (recorded then, with the rank they finished at).
- **Win** is `winner === my seat`. Every finished game also records a **final rank** (1-6; ties
  share; eliminated rank last) because in timed scenarios "2nd of 6" means something.
- **Abandoned games** (deleted, or never finished) don't count either way. A solo player can always
  delete a losing game, so a "resigned" count would mean nothing. Multiplayer leavers still finish
  when the game ends or they're eliminated.
- **Hotseat** (several humans on one browser): one account played every seat, so it can't be
  credited to anyone fairly. Hotseat games don't count.
- **Signed in when it finished.** The save's account (`acct`) gets the result. A game started
  signed out and moved in later still counts, because the order log covers every week.
- **Multiplayer rollbacks** (host rewinds a finished game): the result rows for that game are
  removed and recorded again when it finishes again.
- **Imported save files** keep their order log, so they replay. Whoever finishes them gets the
  result. An exported nearly-won game handed to a friend is a loophole, accepted.

## 3. Data

### Engine counters (`game.players[p].stats`)

Players already had a `stats` object (earned, spent, damage, casualties, takeovers, hides, shown
on the end-of-game table). The new counters are added to it, kept by `resolveTurn`, deterministic
and replayed like everything else. The plan calls this the "tally":

| Tally | Meaning |
|---|---|
| `hired` | crews hired (`casualties`, already there, counts crews lost) |
| `kills` | rival crews killed; the kill goes to whoever dealt the most damage that turn |
| `claims` | districts taken (any; `takeovers` counts those taken from rivals) |
| `districtsLost` | districts lost to rivals or raids |
| `peakDistricts`, `peakCash`, `peakSupport` | high-water marks |
| `eliminated` | rival bosses wiped out, credited to whoever last took a district or crew from them that turn; the victim gets `outTurn` and `outBy` |
| `raided` | raids that cost you a week's take |
| `heartWeeks` | weeks holding all four central districts |

These feed the recent-game summaries now and achievements later. Old saves without `tally` read as
zeros, but they don't count anyway (§1).

### Server tables

```
results (                           -- one row per account per finished game
  id INTEGER PRIMARY KEY,
  account_id TEXT,                  -- accounts.id (not the owner hash)
  game_ref TEXT,                    -- 'solo:<saveId>' or 'mp:<gameId>'
  mode TEXT,                        -- 'solo' | 'multi'
  scenario TEXT, time_limit INT, difficulty INT, players INT, humans INT,
  seat INT, boss_name TEXT, face TEXT,
  won INT, rank INT, weeks INT, score INT,
  tally TEXT,                       -- JSON, the seat's tally
  summary TEXT,                     -- JSON for the recent-games card (below)
  finished_at INT,
  UNIQUE (account_id, game_ref)
)

achievements (                      -- added with achievements; designed for now
  account_id TEXT, achievement TEXT, result_id INT, earned_at INT,
  PRIMARY KEY (account_id, achievement)
)
```

**Stats are computed from `results` on read**, with a short cache per profile, not stored as
counters. That keeps them correct when definitions change and makes new stats free to add. One
account will have hundreds of rows at most.

`summary` holds what the card needs, so it never has to load an old save:

- the final rank of every boss;
- names, faces, and usernames for the human ones;
- the rank chart (`rankLog`, ranks only, already public in-game);
- a few highlights picked from the tally.

### Account deletion and renames

- **Deleting an account** deletes its `results` and `achievements` rows. Other players' multiplayer
  summaries keep the boss name but show "(deleted)" instead of the username.
- **Renaming** needs nothing: summaries store `account_id`, and the username is looked up when the
  page is shown.

### As built (phase 2)

- **Solo:** every save upload of a finished game calls `Results.submitSolo`. Obvious refusals are
  decided at once and stored with a reason: no order log, hotseat, a non-standard setup, or a game
  from another engine version. Otherwise the game waits in `result_jobs`, which keeps a copy of the
  state, so deleting the save straight after doesn't lose it. A worker thread
  (`server/replay-worker.mjs`) replays the jobs one at a time, with a 30-second limit and at most
  1000 weeks.
- **One result per game:** solo `game_ref` is a hash of the setup, seed included, so exported and
  imported copies of one game never count twice for an account.
- **Status for the end-of-game note:** `GET /api/results/solo/:saveId` returns
  `none | pending | recorded | rejected | duplicate`, and a message when rejected.
- **Multiplayer:** `Room.resolve` calls `recordRoom` after every turn. Rollback calls `redoRoom`,
  which deletes the game's rows and records again from the rolled-back state. Rooms imported from a
  file are marked `settings.imported` and never count.
- **Mode:** `multi` for any server room, `solo` for replayed saves.
- **Places:** the living are ranked by score. An eliminated boss ranks below everyone who outlasted
  them; bosses out in the same week share a place. The winner is always 1st and nobody else is.
- **Account deletion:** `results` and `result_jobs` reference `accounts` with `ON DELETE CASCADE`.

## 4. The profile page

**URL:** `/u/<username>`, plus `GET /api/profile/<username>` for the data.

Usernames free up immediately on rename (an earlier decision), so an old link can point at whoever
takes the name next. The alternative is a permanent `/p/<id>` link with `/u/<name>` redirecting to
it. Decided: the plain username URL.

The page renders client-side like the rest of the game. It's reachable without signing in, and
links to it are shareable.

**Header:**
- username;
- the most-used boss face as the avatar;
- member since, last played;
- headline numbers: games, wins, win rate, best finish streak.

**Record by difficulty:** Pushover / Hustler / Kingpin / Psychopath, each showing W-L, win rate and
average rank. This is the table that matters most, since difficulty is the main ladder.

**By scenario:** Fortune, Empire, Favor, Sweep, Last Boss Standing, Forty, Heart of the Tide,
Decapitate, each showing played, wins, and best result:
- fastest win in weeks, for the untimed race scenarios;
- best score, for the timed ones.

**Solo vs multiplayer:** separate W-L, and in multiplayer the human opponents beaten most.

**Career totals:** weeks played, crews hired and lost, kills, districts taken, rivals eliminated,
biggest fortune, and peak empire (districts).

**Recent games:** the last 10, newest first. Each card shows:
- scenario, length, difficulty;
- result ("Won", "2nd of 6", "Eliminated week 31") and how many weeks it ran;
- the final standings with boss faces; human bosses are shown as "Boss name (username)", linked
  to their profiles;
- a small rank chart over the game;
- 2-3 highlights from the tally ("Took 23 districts", "Wiped out Madame Kreel", "Peak fortune
  ¥48k").

A "show more" link pages back further.

**Achievements strip** (placeholder until they exist).

**Empty state:** a new account shows "No finished games yet". Games still in progress are never
shown, since that would leak positions in live multiplayer games.

**Getting there:**
- the account chip menu gets "Your profile";
- multiplayer lobby and game seats link usernames to profiles;
- the end-of-game screen says "Added to your record" (or why not: hotseat, signed out, etc.).

**Privacy:** the page shows only the username, game results, and the boss names and faces players
chose. It never shows email, browsers or account ids. Rank charts use ranks, never cash or scores
from games in progress. No "hide my profile" setting for now.

### As built (phase 3)

- **Data:** `GET /api/profile/:username` (case-insensitive, `?offset=` pages recent games 10 at a
  time) is built by `server/profile.mjs` from the result rows on every request; no cache was
  needed. Account ids are swapped for usernames before anything leaves the server: deleted players
  show "(deleted)" and guests show nothing. Rate limit: 120 a minute per IP.
- **The page:** the server serves `index.html` for `/u/<name>` with a `<base>` tag, so every
  relative link still reaches the site root; `src/ui/profile.js` draws the page.
- **Links:** "Your profile" in the account panel. Usernames in lobbies, seats, chat and the final
  report link to profiles in a new tab, so a live game isn't left behind. The guest placeholder
  isn't linked.
- **Reserved names:** "guest" and "deleted" can't be registered or taken in a rename, since they'd
  look like the labels for players without accounts.
- **Achievements strip:** left out until achievements exist, rather than an empty placeholder.

## 5. Achievements, later

An achievement is a pure function over one finished game's result row (with its tally) plus the
player's earlier results. For example:

```js
{ id: 'psycho-win', name: 'Certified', text: 'Win against Psychopath rivals.',
  check: (r) => r.won && r.difficulty === 3 }
{ id: 'clean-sweep', name: 'Untouched', text: 'Win without losing a crew.',
  check: (r) => r.won && r.tally.lost === 0 }
{ id: 'ten-wins', name: 'Made', text: 'Win ten games.',
  check: (r, career) => career.wins >= 10 }
```

- They're evaluated when a result is recorded, and earned ones are inserted into `achievements`
  with the result that earned them.
- Because every result keeps its tally, **adding a new achievement later can backfill** by running
  its check over existing results.
- Anything an achievement needs that isn't in the tally means adding a tally field. That only
  applies to games finished after the field exists, which is the main reason to make the tally
  generous now.
- Hidden or secret achievements and rarity ("12% of players") come cheaply from the same table.

### As built (phase 4)

- **Definitions:** 55 achievements in `src/engine/achievements.js`, shared by the server and the
  profile page, in eight groups: milestones, difficulty, scenarios, how you won, feats,
  multiplayer, tradecraft, and losing with style.
- **Tiers:** 12 are tiered (Bronze, Silver, Gold). A tier is earned when a value reaches its
  threshold. The value is either the best single game (`scope: 'game'`) or a career total
  (`scope: 'career'`).
- **Hidden:** the losing-with-style four and High Tide show as "???" until earned. The API sends
  nothing about them until then.
- **New counters (engine version 3):** gear bought and fenced, techs researched, payoffs,
  tip-offs, venues turned by leaning on them, attacks dodged while laying low, rival districts
  locked down, the lowest cash at the end of a week, the crew types hired, and whether a casino,
  fight barge and dive bar worked for the player at once.
- **Awarding:** `Results.award` re-runs every check over the account's whole history after each new
  result, and again for every account at startup. So changing a threshold or adding an achievement
  awards it to everyone who already qualifies. Each achievement keeps the result that first earned
  it. If that result is removed (a multiplayer rollback), the achievement goes with it and is
  re-awarded from whatever still qualifies.
- **Hotseat:** no achievements, since hotseat games never become results.
- **Thresholds:** set from AI-vs-AI simulations at Kingpin, re-checked after the heat and raid rules (#7). The AI never fences, pays off or tips
  off, rarely eliminates anyone, and never finished Forty or Last Boss Standing in 300+ weeks, so
  those thresholds are judgment calls:

  | Achievement | Thresholds | AI reference |
  |---|---|---|
  | Big Fish (one game) | $2,500 / $10,000 / $25,000 | 1-year winners ~$1,400; 4-year winners ~$14,900, max $18.5k |
  | Sprawl (one game) | 16 / 24 / 32 districts | max 29 in any game |
  | Body Count (one game) | 25 / 75 / 150 kills | 1 year ~14; 4 years ~155 |
  | Gear Head (one game) | 50 / 150 / 300 | 1 year ~61; 4 years ~250 |
  | Bookworm (one game) | 10 / 20 / all 24 techs | 1 year ~17 |
  | Ghost (one game) | 10 / 40 / 100 dodges | 1 year ~5; 4 years ~70 |
  | Collector (career) | 30 / 60 / all 89 crew types | 72-88 within one long game |
  | Pawn Shop, Snitch, Grease (career) | 10 / 50 / 200 | AI never does these |
  | Heavy (career) | 25 / 150 / 500 venues | ~23 per AI year |
  | Lockdown (career) | 1 / 5 / 20 | 0-8 per AI game |
  | Crew Boss (career wins) | 10 / 25 / 50 | |
  | Seasoned (career weeks) | 52 / 208 / 1,000 | |
  | Flash Flood / Short Reign | Forty within 52 weeks / Last Boss Standing within 104 | AI never finishes either |
  | Skeleton Crew | win having hired 5 or fewer | AI hires ~30 a year |

- **Rarity:** the share of players with at least one finished game who hold the achievement (or
  that tier). It's shown on each badge.
- **End-of-game note:** it names anything the game just earned. Solo uses
  `GET /api/results/solo/:saveId`; multiplayer uses `GET /api/results/mp/:gameId`.

- **Guests:** the final report of a guest's finished game lists what it would have earned
  (`wouldEarn` in `src/engine/results.js`, the same checks on this game alone, which is exactly what
  a new account gets) with "Create an account to keep it" / "or sign in". Signing up from there
  moves that game into the account at once; the click is the player's say-so for that one game, so
  it skips the move-saves prompt. A guest's online seat moves with the browser on sign-in, and a
  finished game (or an elimination) is then recorded for the new account.

## 6. Phases

1. **Engine:** `game.setup`, `game.orderLog` and `tally`. Recorded in solo and multiplayer. Old
   saves keep working. Tests: a replay reproduces a full game exactly, for every scenario and with
   hotseat; tallies match hand-checked fights.
2. **Results:**
   - the `results` table;
   - multiplayer recording, including elimination and rollback;
   - the solo replay queue, triggered by the save upload that reaches `over`;
   - the end-of-game "added to your record" note;
   - account deletion cleanup.
3. **Profile page:** `/api/profile/:username`, the `/u/<name>` page, links from the account chip and
   seats.
4. **Achievements** (when wanted): the definition list, evaluation and backfill, the profile strip,
   and an in-game toast when one is earned.

## 7. Decisions

1. Hotseat games don't count.
2. Imported save files count (their order log must still replay).
3. Profile URL by username: `/u/<username>`.
4. No "hide my profile" setting for now.
