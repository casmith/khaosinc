// Achievements: pure checks over finished games (profile results), shared by the server (which
// awards them) and the profile page (which shows them).
//
// Every check sees one result `r` and the player's career `c` up to and including that result, so
// the whole list can be re-run over an account's history at any time: changing a threshold or
// adding an achievement awards it to everyone who already qualifies.
//
//   r: { won, rank, weeks, difficulty, scenario, timeLimit, mode, humans, players, seat, tally,
//        standings, rankLog }   (see server/result-row.mjs; tally is the seat's pl.stats)
//   c: career totals, see careerStep below
//
// Thresholds were set from AI-vs-AI simulations (tests/sim.mjs) and can be tuned freely: only the
// numbers here change.
import { SCENARIOS, GEAR, CREWS, UNHIREABLE } from './data.js';

export const RESEARCHABLE = GEAR.filter((g) => g.study > 0).length;
export const HIREABLE = CREWS.filter((c) => !UNHIREABLE.has(c.id)).length;
export const TIERS = ['Bronze', 'Silver', 'Gold'];
export const GROUPS = {
  milestones: 'Milestones', difficulty: 'Difficulty', scenarios: 'Scenarios', style: 'How you won',
  feats: 'Feats', multi: 'Multiplayer', craft: 'Tradecraft', losing: 'Losing with style',
};

const t = (r, k) => r.tally?.[k] || 0;
const me = (r) => r.standings[r.seat];
// my place each week (rankLog has one array of places per week)
const places = (r) => (r.rankLog || []).map((w) => w[r.seat]);
const lastPlaceThatWeek = (w, seat) => w[seat] > 1 && w[seat] === Math.max(...w);

// Career totals after each result, oldest first.
export function careerStep(c, r) {
  c ||= { games: 0, wins: 0, weeks: 0, seconds: 0, scenariosWon: new Set(), psychoWon: new Set(), crewTypes: new Set(), beaten: new Map(), fenced: 0, tipoffs: 0, payoffs: 0, venuesTurned: 0, lockdowns: 0 };
  c.games++; c.weeks += r.weeks;
  if (r.won) { c.wins++; c.scenariosWon.add(r.scenario); if (r.difficulty === 3) c.psychoWon.add(r.scenario); }
  if (r.rank === 2 && !r.won) c.seconds++;
  for (const id of r.tally?.crewTypes || []) c.crewTypes.add(id);
  for (const k of ['fenced', 'tipoffs', 'payoffs', 'venuesTurned', 'lockdowns']) c[k] += t(r, k);
  if (r.mode === 'multi') for (const s of r.standings) if (s.account && s.seat !== r.seat && s.rank > r.rank) c.beaten.set(s.account, (c.beaten.get(s.account) || 0) + 1);
  return c;
}

const SCENARIO_NAMES = {
  wealth: 'Liquid Assets', territory: 'Map Painter', favor: 'Beloved', sweep: 'Clean Sweep',
  lastboss: 'Last One Standing', forty: 'Forty Fathoms', heart: 'Heartbeat', decapitate: 'Head Hunter',
};
const DIFF = [['paper-crown', 'Paper Crown', 'Pushover'], ['street-smart', 'Street Smart', 'Hustler'], ['kingpin', 'Kingpin', 'Kingpin'], ['certified', 'Certified', 'Psychopath']];

// Plain achievements have check(r, c) -> boolean. Tiered ones have value(r, c) -> number and
// tiers [bronze, silver, gold]; a tier is earned when value reaches it. `scope` says whether the
// value is per game ('game': the best single game counts) or a career total ('career').
export const ACHIEVEMENTS = [
  // --- milestones ---
  { id: 'open-for-business', group: 'milestones', name: 'Open for Business', text: 'Finish your first game.', check: () => true },
  { id: 'made', group: 'milestones', name: 'Made', text: 'Win your first game.', check: (r) => r.won },
  { id: 'crew-boss', group: 'milestones', name: 'Crew Boss', text: 'Win {n} games.', scope: 'career', tiers: [10, 25, 50], value: (r, c) => c.wins },
  { id: 'seasoned', group: 'milestones', name: 'Seasoned', text: 'Play {n} weeks in all.', scope: 'career', tiers: [52, 208, 1000], value: (r, c) => c.weeks },

  // --- difficulty ---
  ...DIFF.map(([id, name, label], d) => ({ id, group: 'difficulty', name, text: `Win against ${label} rivals.`, check: (r) => r.won && r.difficulty === d })),
  { id: 'no-exceptions', group: 'difficulty', name: 'No Exceptions', text: 'Win every scenario against Psychopath rivals.', check: (r, c) => c.psychoWon.size === Object.keys(SCENARIOS).length },
  { id: 'long-haul', group: 'difficulty', name: 'Long Haul, No Brakes', text: 'Win a 4-year game against Psychopath rivals.', check: (r) => r.won && r.difficulty === 3 && r.timeLimit === 208 && SCENARIOS[r.scenario]?.timed },

  // --- scenarios ---
  ...Object.keys(SCENARIOS).map((s) => ({ id: `win-${s}`, group: 'scenarios', name: SCENARIO_NAMES[s] || SCENARIOS[s].name, text: `Win a game of ${SCENARIOS[s].name}.`, check: (r) => r.won && r.scenario === s })),
  { id: 'full-spread', group: 'scenarios', name: 'Full Spread', text: 'Win every scenario.', check: (r, c) => c.scenariosWon.size === Object.keys(SCENARIOS).length },
  { id: 'flash-flood', group: 'scenarios', name: 'Flash Flood', text: 'Win Forty within a year.', check: (r) => r.won && r.scenario === 'forty' && r.weeks <= 52 },
  { id: 'short-reign', group: 'scenarios', name: 'Short Reign', text: 'Win Last Boss Standing within two years.', check: (r) => r.won && r.scenario === 'lastboss' && r.weeks <= 104 },

  // --- how you won ---
  { id: 'untouchable', group: 'style', name: 'Untouchable', text: 'Win without losing a crew.', check: (r) => r.won && t(r, 'casualties') === 0 },
  { id: 'hands-clean', group: 'style', name: 'Hands Clean', text: 'Win without dealing any damage.', check: (r) => r.won && t(r, 'damage') === 0 },
  { id: 'wire-to-wire', group: 'style', name: 'Wire to Wire', text: 'Win while in first place every week.', check: (r) => r.won && places(r).every((p) => p === 1) },
  { id: 'from-the-gutter', group: 'style', name: 'From the Gutter', text: 'Win after being in last place.', check: (r) => r.won && (r.rankLog || []).some((w) => lastPlaceThatWeek(w, r.seat)) },
  { id: 'late-surge', group: 'style', name: 'Late Surge', text: 'Be in the bottom half at the halfway week, and win.', check: (r) => { const p = places(r); return r.won && p.length > 2 && p[Math.floor(p.length / 2)] > r.players / 2; } },
  { id: 'iron-grip', group: 'style', name: 'Iron Grip', text: 'Win without losing a district.', check: (r) => r.won && t(r, 'districtsLost') === 0 },
  { id: 'under-the-radar', group: 'style', name: 'Under the Radar', text: 'Win a game of a year or more without being raided.', check: (r) => r.won && r.weeks >= 52 && t(r, 'raided') === 0 },
  { id: 'skeleton-crew', group: 'style', name: 'Skeleton Crew', text: 'Win having hired 5 crews or fewer.', check: (r) => r.won && t(r, 'hired') <= 5 },
  { id: 'in-the-red', group: 'style', name: 'In the Red', text: 'Win after ending a week in debt.', check: (r) => r.won && t(r, 'minCash') < 0 },

  // --- feats (one game) ---
  { id: 'big-fish', group: 'feats', name: 'Big Fish', text: 'Hold ${n} at once.', scope: 'game', tiers: [2500, 10000, 25000], money: true, value: (r) => t(r, 'peakCash') },
  { id: 'sprawl', group: 'feats', name: 'Sprawl', text: 'Hold {n} districts at once.', scope: 'game', tiers: [16, 24, 32], value: (r) => t(r, 'peakDistricts') },
  { id: 'high-tide', group: 'feats', name: 'High Tide', text: 'Hold every district in the city.', hidden: true, check: (r) => t(r, 'peakDistricts') >= 64 },
  { id: 'heart-holder', group: 'feats', name: 'Heart Holder', text: 'Hold the four central districts for 10 weeks in one game.', check: (r) => t(r, 'heartWeeks') >= 10 },
  { id: 'exterminator', group: 'feats', name: 'Exterminator', text: 'Wipe out 3 rival bosses in one game.', check: (r) => t(r, 'eliminated') >= 3 },
  { id: 'body-count', group: 'feats', name: 'Body Count', text: 'Kill {n} rival crews in one game.', scope: 'game', tiers: [25, 75, 150], value: (r) => t(r, 'kills') },
  { id: 'den-of-vice', group: 'feats', name: 'Den of Vice', text: 'Have a Riverboat Casino, a Fight Barge and a Dive Bar working for you at once.', check: (r) => t(r, 'denOfVice') > 0 },

  // --- multiplayer ---
  { id: 'crowd-pleaser', group: 'multi', name: 'Crowd Pleaser', text: 'Win an online game.', check: (r) => r.won && r.mode === 'multi' },
  { id: 'bragging-rights', group: 'multi', name: 'Bragging Rights', text: 'Finish ahead of another signed-in player.', check: (r) => r.mode === 'multi' && r.standings.some((s) => s.account && s.seat !== r.seat && s.rank > r.rank) },
  { id: 'personal', group: 'multi', name: 'Personal', text: 'Wipe out a boss played by another person.', check: (r) => r.standings.some((s) => s.human && s.seat !== r.seat && s.outBy === r.seat) },
  { id: 'full-house', group: 'multi', name: 'Full House', text: 'Win a game with 4 or more human players.', check: (r) => r.won && r.humans >= 4 },
  { id: 'rivalry', group: 'multi', name: 'Rivalry', text: 'Finish ahead of the same player 5 times.', check: (r, c) => [...c.beaten.values()].some((n) => n >= 5) },

  // --- tradecraft ---
  { id: 'gear-head', group: 'craft', name: 'Gear Head', text: 'Buy {n} pieces of gear in one game.', scope: 'game', tiers: [50, 150, 300], value: (r) => t(r, 'gearBought') },
  { id: 'pawn-shop', group: 'craft', name: 'Pawn Shop', text: 'Fence {n} pieces of gear.', scope: 'career', tiers: [10, 50, 200], value: (r, c) => c.fenced },
  { id: 'bookworm', group: 'craft', name: 'Bookworm', text: 'Finish researching {n} techs in one game.', scope: 'game', tiers: [10, 20, RESEARCHABLE], value: (r) => t(r, 'studied') },
  { id: 'snitch', group: 'craft', name: 'Snitch', text: 'Tip off the patrols {n} times.', scope: 'career', tiers: [10, 50, 200], value: (r, c) => c.tipoffs },
  { id: 'grease', group: 'craft', name: 'Grease', text: 'Pay off the patrols {n} times.', scope: 'career', tiers: [10, 50, 200], value: (r, c) => c.payoffs },
  { id: 'heavy', group: 'craft', name: 'Heavy', text: 'Lean on {n} venues until they work for you.', scope: 'career', tiers: [25, 150, 500], value: (r, c) => c.venuesTurned },
  { id: 'collector', group: 'craft', name: 'Collector', text: 'Hire {n} different kinds of crew.', scope: 'career', tiers: [30, 60, HIREABLE], value: (r, c) => c.crewTypes.size },
  { id: 'ghost', group: 'craft', name: 'Ghost', text: 'Dodge {n} attacks while laying low in one game.', scope: 'game', tiers: [10, 40, 100], value: (r) => t(r, 'dodges') },
  { id: 'lockdown', group: 'craft', name: 'Lockdown', text: 'Bring patrol drones down on {n} rival districts.', scope: 'career', tiers: [1, 5, 20], value: (r, c) => c.lockdowns },

  // --- losing with style (hidden until earned) ---
  { id: 'washed-up', group: 'losing', name: 'Washed Up', text: 'Get wiped out before week 10.', hidden: true, check: (r) => !me(r).alive && me(r).outTurn < 10 },
  { id: 'drowned-rat', group: 'losing', name: 'Drowned Rat', text: 'Lead the city, then finish last.', hidden: true, check: (r) => places(r).slice(4).includes(1) && r.rank === Math.max(...r.standings.map((s) => s.rank)) && r.rank > 1 },
  { id: 'so-close', group: 'losing', name: 'So Close', text: 'Finish second in 5 games.', hidden: true, check: (r, c) => c.seconds >= 5 },
  { id: 'glass-jaw', group: 'losing', name: 'Glass Jaw', text: 'Lose your Prime Runners in Decapitate within 5 weeks.', hidden: true, check: (r) => r.scenario === 'decapitate' && !me(r).alive && me(r).outTurn <= 5 },
];
export const BY_ID = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a]));

// The text for one tier ("Win 25 games.").
export function describe(a, tier = 0) {
  const n = a.tiers ? a.tiers[Math.max(0, tier - 1)] : null;
  return a.text.replace('{n}', n === null ? '' : Number(n).toLocaleString('en-US'));
}

// Everything earned over a history, oldest result first: [{ id, tier, index }] where tier is 0 for
// plain achievements and 1-3 for tiered ones, and index is the result that first earned it.
// Also returns progress: the best value reached for each tiered achievement.
export function evaluate(results) {
  const earned = [], have = new Set(), progress = {};
  let c = null;
  results.forEach((r, index) => {
    c = careerStep(c, r);
    for (const a of ACHIEVEMENTS) {
      if (a.tiers) {
        const v = a.value(r, c);
        progress[a.id] = Math.max(progress[a.id] || 0, v);
        a.tiers.forEach((n, i) => { const key = `${a.id}:${i + 1}`; if (v >= n && !have.has(key)) { have.add(key); earned.push({ id: a.id, tier: i + 1, index }); } });
      } else if (!have.has(a.id) && a.check(r, c)) { have.add(a.id); earned.push({ id: a.id, tier: 0, index }); }
    }
  });
  return { earned, progress };
}
