// The player list, leaderboard and server statistics. Public numbers come from public things
// (profiles, finished games) and anonymous counts; the admin view adds what only the server knows
// about accounts (emails, sign-up and last-seen times).
import { createHash } from 'node:crypto';
import { SCENARIOS, TIME_LIMITS } from '../src/engine/data.js';
import { ACHIEVEMENTS, BY_ID, TIERS } from '../src/engine/achievements.js';
import { ENGINE_VERSION } from '../src/engine/rules.js';

export const BOARD_PAGE = 50;
export const MIN_RATE_GAMES = 5;   // the win-rate board only ranks players with this many games
const DAY = 86400e3;
const SORTS = {
  wins: 'wins DESC, games ASC, last DESC',
  rate: 'CAST(wins AS REAL) / games DESC, games DESC, last DESC',
  achievements: 'ach DESC, wins DESC, last DESC',
  games: 'games DESC, wins DESC, last DESC',
  recent: 'last DESC',
};
const likeEscape = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);
const pct = (n, d) => (d ? Math.round((1000 * n) / d) / 10 : null);
const dayOf = (t) => new Date(t).toISOString().slice(0, 10);

export class Stats {
  constructor(store, { started = Date.now() } = {}) {
    const db = store.db;
    this.db = db;
    this.started = started;
    const q = (sql) => db.prepare(sql);
    this.q = {
      insertPlay: q('INSERT OR IGNORE INTO plays (kind, ref, mode, scenario, time_limit, difficulty, weeks, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
      count: q('SELECT COUNT(*) AS n FROM accounts'),
      countWithGames: q('SELECT COUNT(DISTINCT account_id) AS n FROM results'),
      activeSince: q('SELECT COUNT(DISTINCT account_id) AS n FROM results WHERE finished_at >= ?'),
      plays: q('SELECT kind, COUNT(*) AS n, SUM(at >= ?) AS recent FROM plays GROUP BY kind'),
      playDays: q("SELECT date(at / 1000, 'unixepoch') AS day, COUNT(*) AS n FROM plays WHERE kind = 'finish' AND at >= ? GROUP BY day"),
      onlineByStatus: q('SELECT status, COUNT(*) AS n, SUM(created_at >= ?) AS recent FROM games GROUP BY status'),
      onlineDays: q("SELECT date(updated_at / 1000, 'unixepoch') AS day, COUNT(*) AS n FROM games WHERE status = 'over' AND updated_at >= ? GROUP BY day"),
      playSettings: q("SELECT scenario, time_limit, difficulty, mode, COUNT(*) AS n FROM plays WHERE kind = 'start' GROUP BY scenario, time_limit, difficulty, mode"),
      onlineSettings: q("SELECT json_extract(settings, '$.scenario') AS scenario, json_extract(settings, '$.timeLimit') AS time_limit, json_extract(settings, '$.difficulty') AS difficulty, COUNT(*) AS n FROM games WHERE status != 'lobby' GROUP BY 1, 2, 3"),
      byDifficulty: q('SELECT difficulty, COUNT(*) AS games, SUM(won) AS wins FROM results GROUP BY difficulty'),
      achievementHolders: q('SELECT achievement, tier, COUNT(*) AS n FROM achievements GROUP BY achievement, tier'),
      recentResults: q(`SELECT a.username, r.mode, r.scenario, r.time_limit, r.difficulty, r.won, r.rank, r.players, r.weeks, r.face, r.finished_at
                        FROM results r JOIN accounts a ON a.id = r.account_id ORDER BY r.finished_at DESC LIMIT ?`),
      // admin
      accounts: q(`SELECT a.id, a.username, a.email, a.email_verified, a.created_at,
                     (SELECT MAX(last_seen) FROM devices d WHERE d.account_id = a.id) AS last_seen,
                     (SELECT COUNT(*) FROM devices d WHERE d.account_id = a.id) AS browsers,
                     (SELECT COUNT(*) FROM saves s WHERE s.owner_hash = a.owner_hash AND s.deleted_at IS NULL) AS saves,
                     (SELECT COUNT(*) FROM results r WHERE r.account_id = a.id) AS games,
                     (SELECT COALESCE(SUM(won), 0) FROM results r WHERE r.account_id = a.id) AS wins,
                     (SELECT MAX(finished_at) FROM results r WHERE r.account_id = a.id) AS last_game,
                     (SELECT COUNT(DISTINCT achievement) FROM achievements x WHERE x.account_id = a.id) AS ach,
                     (SELECT COUNT(*) FROM seats st JOIN games g ON g.id = st.game_id WHERE st.key_hash = a.owner_hash AND g.status IN ('lobby', 'playing', 'paused')) AS online
                   FROM accounts a ORDER BY a.created_at DESC`),
      seenSince: q('SELECT COUNT(DISTINCT account_id) AS n FROM devices WHERE last_seen >= ?'),
      signupWeeks: q('SELECT created_at FROM accounts WHERE created_at >= ?'),
      jobs: q('SELECT status, COUNT(*) AS n FROM result_jobs GROUP BY status'),
      rejections: q(`SELECT a.username, j.reason, COALESCE(j.done_at, j.created_at) AS at FROM result_jobs j JOIN accounts a ON a.id = j.account_id
                     WHERE j.status = 'rejected' ORDER BY at DESC LIMIT 10`),
      liveGames: q(`SELECT g.id, g.name, g.status, g.settings, g.created_at, g.updated_at, gs.turn,
                      (SELECT COUNT(*) FROM seats st WHERE st.game_id = g.id AND st.type = 'human') AS humans,
                      (SELECT group_concat(a.username, ', ') FROM seats st JOIN accounts a ON a.owner_hash = st.key_hash WHERE st.game_id = g.id) AS players
                    FROM games g LEFT JOIN game_state gs ON gs.game_id = g.id
                    WHERE g.status IN ('lobby', 'playing', 'paused') ORDER BY g.updated_at DESC LIMIT 50`),
      dbSize: q('SELECT page_count * page_size AS n FROM pragma_page_count(), pragma_page_size()'),
    };
    this.boards = new Map();
  }

  // ---------- anonymous counts of browser games ----------
  // body: { kind, mode, seed, scenario, timeLimit, difficulty, weeks }. Returns false if ignored.
  recordPlay(body, now = Date.now()) {
    const kind = body?.kind, mode = body?.mode;
    if (!['start', 'finish'].includes(kind) || !['solo', 'hotseat'].includes(mode)) return false;
    if (!SCENARIOS[body.scenario] || !TIME_LIMITS.includes(+body.timeLimit) || ![0, 1, 2, 3].includes(+body.difficulty)) return false;
    const seed = Number.isInteger(body.seed) ? body.seed : null;
    if (seed === null) return false;
    const ref = createHash('sha256').update(JSON.stringify([seed, mode, body.scenario, +body.timeLimit, +body.difficulty])).digest('hex').slice(0, 24);
    const weeks = kind === 'finish' && Number.isInteger(body.weeks) && body.weeks >= 0 && body.weeks <= 2000 ? body.weeks : null;
    return this.q.insertPlay.run(kind, ref, mode, body.scenario, +body.timeLimit, +body.difficulty, weeks, now).changes > 0;
  }

  // ---------- leaderboard ----------
  // Players with at least one finished game. sort: wins | rate | achievements | games | recent.
  leaderboard({ sort = 'wins', q = '', offset = 0 } = {}) {
    if (!SORTS[sort]) sort = 'wins';
    const search = String(q || '').trim().slice(0, 40);
    const key = `${sort}|${search.toLowerCase()}|${offset}`;
    const hit = this.boards.get(key);
    if (hit && hit.at > Date.now() - 30e3) return hit.data;   // a page is cheap, but a refresh storm needn't hit the DB
    const where = search ? "WHERE a.username LIKE ? ESCAPE '\\'" : '';
    const having = sort === 'rate' ? `HAVING games >= ${MIN_RATE_GAMES}` : '';
    const base = `SELECT a.username, COUNT(*) AS games, SUM(r.won) AS wins, SUM(r.weeks) AS weeks, MAX(r.finished_at) AS last,
                    (SELECT COUNT(DISTINCT achievement) FROM achievements x WHERE x.account_id = a.id) AS ach,
                    (SELECT face FROM results f WHERE f.account_id = a.id AND f.face IS NOT NULL GROUP BY face ORDER BY COUNT(*) DESC LIMIT 1) AS face
                  FROM results r JOIN accounts a ON a.id = r.account_id ${where} GROUP BY a.id ${having}`;
    const args = search ? [`%${likeEscape(search)}%`] : [];
    const total = this.db.prepare(`SELECT COUNT(*) AS n FROM (${base})`).get(...args).n;
    const rows = this.db.prepare(`${base} ORDER BY ${SORTS[sort]}, a.username LIMIT ? OFFSET ?`).all(...args, BOARD_PAGE, offset);
    const data = {
      sort, q: search, offset, total, minRateGames: MIN_RATE_GAMES, achievementCount: ACHIEVEMENTS.length,
      players: rows.map((r, i) => ({
        place: offset + i + 1, username: r.username, face: r.face, games: r.games, wins: r.wins, winRate: pct(r.wins, r.games),
        weeks: r.weeks, achievements: r.ach, lastFinished: r.last,
      })),
      more: total > offset + rows.length,
    };
    this.boards.set(key, { at: Date.now(), data });
    if (this.boards.size > 200) this.boards.clear();
    return data;
  }

  // ---------- public statistics ----------
  publicStats(now = Date.now()) {
    const week = now - 7 * DAY;
    const plays = Object.fromEntries(this.q.plays.all(week).map((r) => [r.kind, r]));
    const online = { lobby: 0, running: 0, over: 0, startedThisWeek: 0 };
    for (const r of this.q.onlineByStatus.all(week)) {
      if (r.status === 'lobby') online.lobby += r.n; else if (r.status === 'over') online.over += r.n; else online.running += r.n;
      if (r.status !== 'lobby') online.startedThisWeek += r.recent || 0;
    }
    // games finished per day for the last 30 days, browser and online
    const from = now - 29 * DAY;
    const days = Array.from({ length: 30 }, (_, i) => ({ day: dayOf(from + i * DAY), local: 0, online: 0 }));
    const at = new Map(days.map((d) => [d.day, d]));
    for (const r of this.q.playDays.all(from - DAY)) if (at.has(r.day)) at.get(r.day).local = r.n;
    for (const r of this.q.onlineDays.all(from - DAY)) if (at.has(r.day)) at.get(r.day).online = r.n;
    // what people pick when they start a game (browser starts plus online games that started)
    const tally = (k) => { const m = {}; return { add: (v, n) => { m[v] = (m[v] || 0) + n; }, out: () => Object.entries(m).map(([v, n]) => ({ [k]: isNaN(+v) ? v : +v, games: n })).sort((a, b) => b.games - a.games) }; };
    const sc = tally('scenario'), len = tally('timeLimit'), diff = tally('difficulty'), mode = { solo: 0, hotseat: 0, online: 0 };
    for (const r of this.q.playSettings.all()) {
      sc.add(r.scenario, r.n); diff.add(r.difficulty, r.n); mode[r.mode] += r.n;
      if (SCENARIOS[r.scenario]?.timed) len.add(r.time_limit, r.n);
    }
    for (const r of this.q.onlineSettings.all()) {
      if (!SCENARIOS[r.scenario]) continue;
      sc.add(r.scenario, r.n); diff.add(r.difficulty, r.n); mode.online += r.n;
      if (SCENARIOS[r.scenario].timed) len.add(r.time_limit, r.n);
    }
    const holders = this.q.achievementHolders.all();
    const players = this.q.countWithGames.get().n;
    const best = new Map();   // achievement -> holders of its lowest tier (everyone with any tier)
    for (const h of holders) if (!best.has(h.achievement) || h.tier < best.get(h.achievement).tier) best.set(h.achievement, h);
    const earned = [...best.values()].filter((h) => BY_ID[h.achievement] && !BY_ID[h.achievement].hidden)
      .map((h) => ({ id: h.achievement, name: BY_ID[h.achievement].name, players: h.n, rarity: pct(h.n, players) }));
    return {
      players: { registered: this.q.count.get().n, withGames: players, activeThisWeek: this.q.activeSince.get(week).n },
      browser: { started: plays.start?.n || 0, finished: plays.finish?.n || 0, startedThisWeek: plays.start?.recent || 0, finishedThisWeek: plays.finish?.recent || 0 },
      online,
      days,
      picks: { scenarios: sc.out(), lengths: len.out(), difficulties: diff.out(), modes: mode },
      difficulty: this.q.byDifficulty.all().map((r) => ({ difficulty: r.difficulty, games: r.games, wins: r.wins, winRate: pct(r.wins, r.games) })),
      achievements: {
        common: earned.slice().sort((a, b) => b.players - a.players).slice(0, 5),
        rare: earned.slice().sort((a, b) => a.players - b.players).slice(0, 5),
        earnedAtLeastOnce: best.size, of: ACHIEVEMENTS.length,
      },
      recent: this.q.recentResults.all(10).map((r) => ({
        username: r.username, mode: r.mode, scenario: r.scenario, timeLimit: r.time_limit, difficulty: r.difficulty,
        won: !!r.won, rank: r.rank, players: r.players, weeks: r.weeks, face: r.face, finishedAt: r.finished_at,
      })),
    };
  }

  // ---------- admin ----------
  adminStats({ rooms, mail } = {}, now = Date.now()) {
    const weeks = 12, from = now - weeks * 7 * DAY;
    const signups = Array(weeks).fill(0);
    for (const r of this.q.signupWeeks.all(from)) signups[Math.min(weeks - 1, Math.floor((r.created_at - from) / (7 * DAY)))]++;
    const live = this.q.liveGames.all().map((g) => {
      const st = JSON.parse(g.settings);
      return {
        id: g.id, name: g.name, status: g.status, scenario: st.scenario, timeLimit: st.timeLimit, difficulty: st.difficulty, imported: !!st.imported,
        turn: g.turn ?? null, humans: g.humans, players: g.players ? g.players.split(', ') : [], createdAt: g.created_at, updatedAt: g.updated_at,
        loaded: !!rooms?.rooms?.has(g.id),
      };
    });
    return {
      accounts: this.q.accounts.all().map((a) => ({
        username: a.username, email: a.email, verified: !!a.email_verified, createdAt: a.created_at, lastSeen: a.last_seen, browsers: a.browsers,
        saves: a.saves, games: a.games, wins: a.wins, lastGame: a.last_game, achievements: a.ach, onlineGames: a.online,
      })),
      active: { day: this.q.seenSince.get(now - DAY).n, week: this.q.seenSince.get(now - 7 * DAY).n, month: this.q.seenSince.get(now - 30 * DAY).n },
      signupsByWeek: signups.map((n, i) => ({ weekOf: dayOf(from + i * 7 * DAY), n })),
      jobs: Object.fromEntries(this.q.jobs.all().map((r) => [r.status, r.n])),
      rejections: this.q.rejections.all().map((r) => ({ username: r.username, reason: r.reason, at: r.at })),
      liveGames: live,
      server: { startedAt: this.started, engineVersion: ENGINE_VERSION, dbBytes: this.q.dbSize.get().n, mail: mail || 'off', node: process.version, roomsLoaded: rooms?.rooms?.size ?? null },
      tiers: TIERS,
    };
  }
}
