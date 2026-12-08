// Public profile data, computed from an account's results on each request (a few hundred rows at
// most). Only public things go out: the username, when the account was made, and game results
// with the boss names and portraits players chose. Account ids are swapped for usernames.
import { SCENARIOS } from '../src/engine/data.js';
import { ACHIEVEMENTS, evaluate, describe } from '../src/engine/achievements.js';
import { asResult } from './result-row.mjs';

// Every achievement as the profile shows it. Hidden ones stay secret until earned.
// earned: [{ achievement, tier, earned_at }]; counts: [{ achievement, tier, n }]; players: how many
// accounts have finished a game (for rarity).
export function achievementList(rows, earned, counts, players) {
  const { progress } = evaluate(rows.slice().reverse().map(asResult));
  const got = new Map();
  for (const e of earned) { const cur = got.get(e.achievement); if (!cur || e.tier > cur.tier) got.set(e.achievement, e); }
  const count = new Map(counts.map((c) => [`${c.achievement}:${c.tier}`, c.n]));
  const rarity = (id, tier) => (players ? Math.round((1000 * (count.get(`${id}:${tier}`) || 0)) / players) / 10 : null);
  return ACHIEVEMENTS.map((a) => {
    const e = got.get(a.id);
    if (a.hidden && !e) return { hidden: true, group: a.group };
    const tier = e ? e.tier : 0;
    const top = a.tiers && tier === a.tiers.length;
    return {
      id: a.id, group: a.group, name: a.name, hidden: !!a.hidden, earned: !!e, earnedAt: e?.earned_at ?? null,
      // tiered: the earned tier and what the next one asks for
      ...(a.tiers ? { tier, tiers: a.tiers, progress: progress[a.id] || 0, text: describe(a, top ? tier : tier + 1) } : { text: describe(a) }),
      rarity: e ? rarity(a.id, tier) : rarity(a.id, a.tiers ? 1 : 0),
    };
  });
}

export const RECENT_PAGE = 10;

const pct = (n, d) => (d ? Math.round((1000 * n) / d) / 10 : null);
const avg = (xs) => (xs.length ? Math.round((10 * xs.reduce((a, b) => a + b, 0)) / xs.length) / 10 : null);
const record = (rows) => ({ games: rows.length, wins: rows.filter((r) => r.won).length, winRate: pct(rows.filter((r) => r.won).length, rows.length), avgRank: avg(rows.map((r) => r.rank)) });

// rows: results.forAccount(id), newest first. usernameOf: account id -> username or null.
export function buildProfile(acct, rows, usernameOf, { offset = 0, achievements = null } = {}) {
  const oldestFirst = rows.slice().reverse();
  let streak = 0, best = 0;
  for (const r of oldestFirst) { streak = r.won ? streak + 1 : 0; best = Math.max(best, streak); }

  const timed = (s) => !!SCENARIOS[s]?.timed;
  const byScenario = Object.keys(SCENARIOS).map((scenario) => {
    const rs = rows.filter((r) => r.scenario === scenario);
    const wins = rs.filter((r) => r.won);
    return {
      scenario, ...record(rs),
      // timed scenarios: best final score; races: fastest win
      bestScore: timed(scenario) && rs.some((r) => r.score !== null) ? Math.max(...rs.filter((r) => r.score !== null).map((r) => r.score)) : null,
      fastestWin: !timed(scenario) && wins.length ? Math.min(...wins.map((r) => r.weeks)) : null,
    };
  });

  const sum = (k) => rows.reduce((s, r) => s + (r.tally[k] || 0), 0);
  const max = (k) => rows.reduce((m, r) => Math.max(m, r.tally[k] || 0), 0);

  // Human opponents finished ahead of most often, in multiplayer.
  const beaten = new Map();
  for (const r of rows) {
    if (r.mode !== 'multi') continue;
    for (const s of r.summary.standings) {
      if (s.account && s.account !== acct.id && s.rank > r.rank) beaten.set(s.account, (beaten.get(s.account) || 0) + 1);
    }
  }
  const rivals = [...beaten].map(([id, n]) => ({ username: usernameOf(id), beaten: n })).filter((x) => x.username)
    .sort((a, b) => b.beaten - a.beaten || a.username.localeCompare(b.username)).slice(0, 5);

  const faces = new Map();
  for (const r of rows) if (r.face) faces.set(r.face, (faces.get(r.face) || 0) + 1);
  const face = [...faces].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  const names = new Map();   // one lookup per account per request
  const nameOf = (id) => { if (!names.has(id)) names.set(id, usernameOf(id)); return names.get(id); };
  const recent = rows.slice(offset, offset + RECENT_PAGE).map((r) => ({
    finishedAt: r.finished_at, mode: r.mode, scenario: r.scenario, timeLimit: r.time_limit, difficulty: r.difficulty,
    players: r.players, humans: r.humans, seat: r.seat, bossName: r.boss_name, face: r.face,
    won: r.won, rank: r.rank, weeks: r.weeks, score: r.score, tally: r.tally,
    standings: r.summary.standings.map(({ account, ...s }) => ({
      ...s,
      // a human seat's player: their username, '(deleted)', or null for a guest
      username: s.seat === r.seat ? acct.username : account ? nameOf(account) ?? '(deleted)' : null,
    })),
    rankLog: r.summary.rankLog,
  }));

  return {
    username: acct.username,
    memberSince: acct.created_at,
    lastFinished: rows[0]?.finished_at ?? null,
    face,
    totals: { ...record(rows), weeks: rows.reduce((s, r) => s + r.weeks, 0), bestStreak: best, currentStreak: streak },
    byDifficulty: [0, 1, 2, 3].map((difficulty) => ({ difficulty, ...record(rows.filter((r) => r.difficulty === difficulty)) })),
    byScenario,
    byMode: { solo: record(rows.filter((r) => r.mode === 'solo')), multi: record(rows.filter((r) => r.mode === 'multi')) },
    career: {
      hired: sum('hired'), lost: sum('casualties'), kills: sum('kills'), claims: sum('claims'), takeovers: sum('takeovers'),
      eliminated: sum('eliminated'), earned: sum('earned'), peakCash: max('peakCash'), peakDistricts: max('peakDistricts'),
    },
    rivals,
    achievements,
    recent,
    more: rows.length > offset + RECENT_PAGE,
  };
}
