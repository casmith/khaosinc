// Achievements (src/engine/achievements.js): the definitions, the checks, awarding on the server
// and how the profile shows them.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { ACHIEVEMENTS, GROUPS, evaluate, describe, RESEARCHABLE, HIREABLE } from '../src/engine/achievements.js';
import { newGame, resolveTurn } from '../src/engine/rules.js';
import { planAI } from '../src/engine/ai.js';
import { openStore } from '../server/store.mjs';
import { Results } from '../server/results.mjs';
import { achievementList } from '../server/profile.mjs';

const st = (seat, rank, o = {}) => ({ seat, name: `B${seat}`, face: 'fixer', color: '#fff', human: false, account: null, rank, alive: true, outTurn: null, outBy: null, ...o });
// A result in the shape the checks read; rankLog is this player's place each week (seat 0).
function res(o = {}) {
  const rank = o.rank ?? (o.won ? 1 : 3);
  return {
    won: false, rank, weeks: 52, difficulty: 1, scenario: 'wealth', timeLimit: 52, mode: 'solo', humans: 1, players: 6, seat: 0,
    tally: { casualties: 3, damage: 10, districtsLost: 1, raided: 4, hired: 12, minCash: 5 },
    standings: [st(0, rank, o.me), st(1, 1), st(2, 2), st(3, 4), st(4, 5), st(5, 6)],
    rankLog: (o.places || [1, 2, 2, 1]).map((p) => [p, 2, 3, 4, 5, 6]),
    ...o,
  };
}
const ids = (rs) => new Set(evaluate(rs).earned.map((e) => (e.tier ? `${e.id}:${e.tier}` : e.id)));

test('definitions: unique ids, known groups, rising tiers, text for every tier', () => {
  const seen = new Set();
  for (const a of ACHIEVEMENTS) {
    assert.ok(!seen.has(a.id), a.id); seen.add(a.id);
    assert.ok(GROUPS[a.group], `${a.id} group`);
    assert.ok(a.name && a.text);
    assert.ok(!!a.tiers === !!a.value && !!a.tiers !== !!a.check, `${a.id}: tiers+value or check`);
    if (a.tiers) {
      assert.equal(a.tiers.length, 3);
      assert.ok(a.tiers[0] < a.tiers[1] && a.tiers[1] < a.tiers[2], `${a.id} tiers rise`);
      assert.ok(['game', 'career'].includes(a.scope));
      assert.ok(!describe(a, 3).includes('{n}'));
    }
  }
  assert.equal(RESEARCHABLE, 24); assert.equal(HIREABLE, 89);
  assert.equal(describe(ACHIEVEMENTS.find((a) => a.id === 'big-fish'), 2), 'Hold $10,000 at once.');
});

test('milestones and tiers are earned once, by the game that reached them', () => {
  const games = Array.from({ length: 12 }, (_, i) => res({ won: i % 2 === 0, weeks: 26 }));
  const { earned, progress } = evaluate(games);
  const at = (id, tier = 0) => earned.find((e) => e.id === id && e.tier === tier)?.index;
  assert.equal(at('open-for-business'), 0);
  assert.equal(at('made'), 0);
  assert.equal(at('seasoned', 1), 1, '52 weeks after the second 26-week game');
  assert.equal(at('seasoned', 2), 7, '208 weeks after the eighth');
  assert.equal(at('crew-boss', 1), undefined, 'six wins, not ten');
  assert.equal(progress['crew-boss'], 6);
  assert.equal(earned.filter((e) => e.id === 'made').length, 1);
});

test('how-you-won checks', () => {
  const clean = { casualties: 0, damage: 0, districtsLost: 0, raided: 0, hired: 4, minCash: -3 };
  const got = ids([res({ won: true, weeks: 60, tally: clean, places: [1, 1, 1, 1] })]);
  for (const id of ['untouchable', 'hands-clean', 'wire-to-wire', 'iron-grip', 'under-the-radar', 'skeleton-crew', 'in-the-red']) assert.ok(got.has(id), id);
  assert.ok(!got.has('from-the-gutter') && !got.has('late-surge'));
  const comeback = ids([res({ won: true, places: [1, 6, 5, 4, 2, 1] })]);
  assert.ok(comeback.has('from-the-gutter')); assert.ok(comeback.has('late-surge'), 'in 4th of 6 at the halfway week');
  assert.ok(!ids([res({ won: false, tally: clean })]).has('untouchable'), 'only for a win');
});

test('scenario and difficulty sets build up over a career', () => {
  const scen = ['wealth', 'territory', 'favor', 'sweep', 'lastboss', 'forty', 'heart', 'decapitate'];
  const psycho = scen.map((s) => res({ won: true, scenario: s, difficulty: 3, timeLimit: 208, weeks: s === 'forty' ? 50 : 208 }));
  const got = ids(psycho);
  for (const s of scen) assert.ok(got.has(`win-${s}`), s);
  for (const id of ['full-spread', 'no-exceptions', 'certified', 'long-haul', 'flash-flood']) assert.ok(got.has(id), id);
  assert.ok(!got.has('short-reign'), 'Last Boss Standing took 208 weeks');
  assert.ok(!ids(psycho.slice(0, 7)).has('no-exceptions'));
});

test('multiplayer and losing-with-style checks', () => {
  const kat = (rank, o) => st(1, rank, { human: true, account: 'kat', ...o });
  const beat = (o = {}) => res({ mode: 'multi', humans: 2, rank: 1, won: true, standings: [st(0, 1, { human: true, account: 'me' }), kat(2, o)], ...o.r });
  const one = ids([beat({ alive: false, outBy: 0, outTurn: 20 })]);
  for (const id of ['crowd-pleaser', 'bragging-rights', 'personal']) assert.ok(one.has(id), id);
  assert.ok(!one.has('rivalry'));
  assert.ok(ids(Array.from({ length: 5 }, () => beat())).has('rivalry'));
  assert.ok(ids([res({ won: true, humans: 4, mode: 'multi' })]).has('full-house'));

  const out = (turn, o = {}) => res({ rank: 6, me: { alive: false, outTurn: turn }, ...o });
  assert.ok(ids([out(8)]).has('washed-up'));
  assert.ok(!ids([out(12)]).has('washed-up'));
  assert.ok(ids([out(4, { scenario: 'decapitate' })]).has('glass-jaw'));
  assert.ok(ids([res({ rank: 6, places: [1, 3, 4, 5, 1, 6] })]).has('drowned-rat'), 'led in week 5, finished last');
  assert.ok(!ids([res({ rank: 6, places: [1, 3, 4, 5, 6, 6] })]).has('drowned-rat'), 'everyone ties for 1st at the start: that doesn’t count');
  assert.ok(ids(Array.from({ length: 5 }, () => res({ rank: 2 }))).has('so-close'));
});

test('the engine keeps the new counters', () => {
  const g = newGame({ seed: 8, scenario: 'wealth', timeLimit: 52, difficulty: 2, humans: 0 });
  while (!g.over) { for (const p of g.players) planAI(g, p.id); resolveTurn(g); }
  const sum = (k) => g.players.reduce((s, p) => s + (p.stats[k] || 0), 0);
  assert.ok(sum('gearBought') > 0 && sum('studied') > 0 && sum('venuesTurned') > 0);
  for (const p of g.players) {
    assert.equal(new Set(p.stats.crewTypes).size, p.stats.crewTypes.length, 'crew types listed once');
    assert.ok(p.stats.crewTypes.length <= p.stats.hired);
    assert.ok(Number.isInteger(p.stats.minCash) && p.stats.minCash <= p.cash);
  }
});

// ---------- server ----------
const dirs = [], stores = [];
after(() => { for (const s of stores) s.close(); for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'kh-ach-')); dirs.push(dir);
  const store = openStore(dir); stores.push(store);
  const results = new Results(store);
  const account = (name) => { const id = randomBytes(8).toString('hex'); store.s.insertAccount.run(id, name, `${name}@example.test`, 'x', `acct:${id}`, Date.now(), Date.now()); return id; };
  return { store, results, account };
}
// Stores a result row the way the results service does.
function record(results, acct, ref, o = {}) {
  const r = res(o);
  results.insert(acct, ref, r.mode, { ...r, bossName: 'Vex', face: 'fixer', score: 10, summary: { standings: r.standings, rankLog: r.rankLog } });
  results.award(acct);
  return results.s.resultIdByRef.get(acct, ref).id;
}

test('server: awarded with the game that earned them; rollback takes them back; profile hides secrets and shows rarity', () => {
  const { store, results, account } = setup();
  const vex = account('vex'), kat = account('kat');
  const first = record(results, vex, 'solo:a', { won: true, difficulty: 3 });
  const names = results.earnedBy(first).map((a) => a.name);
  assert.ok(names.includes('Made') && names.includes('Certified') && names.includes('Open for Business'));
  const second = record(results, vex, 'solo:b', { won: true });
  assert.ok(!results.earnedBy(second).some((a) => a.id === 'made'), 'already had it');
  record(results, kat, 'solo:c', { won: false });

  results.award(vex);   // running again changes nothing
  assert.equal(store.s.accountAchievements.all(vex).filter((a) => a.achievement === 'made').length, 1);

  store.s.deleteGameResults.run('solo:a');   // as a rollback does
  assert.ok(!store.s.accountAchievements.all(vex).some((a) => a.achievement === 'certified'));
  results.award(vex);
  assert.ok(store.s.accountAchievements.all(vex).some((a) => a.achievement === 'made'), 'earned again by the game still standing');

  const rows = results.forAccount(kat);
  const list = achievementList(rows, store.s.accountAchievements.all(kat), store.s.achievementCounts.all(), store.s.countPlayers.get().n);
  assert.equal(list.length, ACHIEVEMENTS.length);
  const hidden = list.filter((a) => a.hidden && !a.earned);
  assert.ok(hidden.length >= 5 && hidden.every((a) => !a.name && !a.text && !a.id), 'secrets stay secret');
  const open = list.find((a) => a.id === 'open-for-business');
  assert.equal(open.earned, true); assert.equal(open.rarity, 100, 'both players have it');
  const made = list.find((a) => a.id === 'made');
  assert.equal(made.earned, false); assert.equal(made.rarity, 50);
  const seasoned = list.find((a) => a.id === 'seasoned');
  assert.equal(seasoned.tier, 1); assert.equal(seasoned.progress, 52); assert.equal(seasoned.text, 'Play 208 weeks in all.');
});
