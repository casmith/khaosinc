// Profile results: places, multiplayer recording (with eliminations and rollback), and solo games
// checked by replay before they count.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { openStore } from '../server/store.mjs';
import { Rooms } from '../server/rooms.mjs';
import { Results, soloRef } from '../server/results.mjs';
import { places, resultFor, soloSetupProblem } from '../server/result-row.mjs';
import { wouldEarn } from '../src/engine/results.js';
import { Accounts } from '../server/accounts.mjs';
import { newGame, resolveTurn } from '../src/engine/rules.js';
import { planAI } from '../src/engine/ai.js';
import { applyOrders, collectOrders } from '../src/engine/view.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const dirs = [];
const stores = [];
after(() => { for (const s of stores) s.close(); for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'kh-results-')); dirs.push(dir);
  const store = openStore(dir); stores.push(store);
  const owners = new Map();
  const account = (name) => {
    const id = randomBytes(8).toString('hex'), owner = `acct:${randomBytes(8).toString('hex')}`;
    store.s.insertAccount.run(id, name, `${name}@example.test`, 'x', owner, Date.now(), Date.now());
    owners.set(owner, id);
    return { id, owner };
  };
  const results = new Results(store, () => {}, { accountOf: (o) => owners.get(o) ?? null });
  return { store, results, account };
}

// A solo game played like the browser does (the human's orders come from the AI on a copy).
function playSolo(opts, maxTurns = 400) {
  const g = newGame({ record: true, seed: 77, scenario: 'wealth', timeLimit: 26, difficulty: 1, names: ['Vex'], faces: ['fixer'], ...opts });
  while (!g.over && g.turn <= maxTurns) {
    for (const p of g.players) if (p.human && p.alive) {
      const s = clone(g); delete s.orderLog; planAI(s, p.id); applyOrders(g, p.id, collectOrders(s, p.id));
    }
    for (const p of g.players) if (!p.human) planAI(g, p.id);
    resolveTurn(g);
  }
  return clone(g);
}

test('places: the winner is 1st, the eliminated rank by how long they lasted', () => {
  const g = newGame({ seed: 1, humans: 0 });
  g.over = true; g.winner = 3;
  for (const [id, t] of [[0, 10], [1, 20], [2, 20]]) Object.assign(g.players[id], { alive: false, outTurn: t });
  const p = places(g);
  assert.equal(p[3], 1);
  assert.deepEqual([p[1], p[2]], [4, 4], 'behind the three survivors; out the same week: shared place');
  assert.equal(p[0], 6);
  assert.ok(p[4] >= 2 && p[5] >= 2);
  const r = resultFor(g, 1);
  assert.equal(r.won, false); assert.equal(r.weeks, 20); assert.equal(r.score, null);
  assert.equal(r.summary.standings.length, 6);
});

test('solo setups: only what the new-game screen makes', () => {
  const ok = newGame({ names: ['Vex'], faces: ['fixer'] }).setup;
  assert.equal(soloSetupProblem(ok), null);
  assert.equal(soloSetupProblem({ ...ok, humans: 2 }), 'hotseat');
  assert.equal(soloSetupProblem({ ...ok, playerCount: 2 }), 'not a standard game');
  assert.equal(soloSetupProblem({ ...ok, difficulty: 7 }), 'unknown difficulty');
  assert.equal(soloSetupProblem({ ...ok, timeLimit: 3 }), 'unknown game length');
  assert.equal(soloSetupProblem({ ...ok, faces: ['ai-skull'] }), 'bad portrait');
});

test('solo: a finished game counts after replay, once; tampered, hotseat and old games do not', async () => {
  const { results, account } = setup();
  const vex = account('vex');
  const g = playSolo({});
  results.submitSolo(vex.id, 'save-aaaa1', clone(g).players && { ...g, over: false });   // unfinished: ignored
  assert.deepEqual(results.soloStatus(vex.id, 'save-aaaa1'), { status: 'none' });
  results.submitSolo(vex.id, 'save-aaaa1', g);
  assert.equal(results.soloStatus(vex.id, 'save-aaaa1').status, 'pending');
  await results.drain();
  assert.equal(results.soloStatus(vex.id, 'save-aaaa1').status, 'recorded');
  const [r] = results.forAccount(vex.id);
  assert.equal(r.mode, 'solo'); assert.equal(r.game_ref, soloRef(g.setup));
  assert.equal(r.boss_name, 'Vex'); assert.equal(r.won, g.winner === 0); assert.equal(r.weeks, 26);
  assert.equal(r.tally.hired, g.players[0].stats.hired);

  // the same game again (an imported copy): not counted twice
  results.submitSolo(vex.id, 'save-copy01', g);
  assert.equal(results.soloStatus(vex.id, 'save-copy01').status, 'duplicate');

  const rich = clone(playSolo({ seed: 78 })); rich.players[0].cash += 5000;
  results.submitSolo(vex.id, 'save-rich1', rich);
  await results.drain();
  assert.deepEqual(results.soloStatus(vex.id, 'save-rich1'), { status: 'rejected', reason: 'replay does not match', message: "This game couldn't be checked, so it isn't on your profile." });

  const hot = playSolo({ seed: 79, humans: 2, names: ['A', 'B'], faces: ['fixer', 'don'] });
  results.submitSolo(vex.id, 'save-hot01', hot);
  assert.equal(results.soloStatus(vex.id, 'save-hot01').reason, 'hotseat');
  assert.match(results.soloStatus(vex.id, 'save-hot01').message, /Hotseat/);

  const old = clone(playSolo({ seed: 80 })); delete old.orderLog;
  results.submitSolo(vex.id, 'save-old01', old);
  assert.equal(results.soloStatus(vex.id, 'save-old01').reason, 'no order log');
  assert.equal(results.forAccount(vex.id).length, 1);
  await results.close();
});

test('multiplayer: eliminated seats are recorded when they go out, the rest at the end; rollback re-records', () => {
  const { store, results, account } = setup();
  const host = account('host'), kat = account('kat');
  const rooms = new Rooms(store);
  rooms.results = results;
  const { room } = rooms.create({ playerName: 'Vex', scenario: 'wealth', timeLimit: 26, difficulty: 0, humanSeats: 2 }, host.owner);
  room.join({ playerName: 'Kat' }, kat.owner);
  room.start();
  let killedAt = null;
  while (!room.game.over) {
    if (room.game.turn === 5) {   // Kat's boss is wiped out in week 5
      room.game.crews = room.game.crews.filter((c) => c.owner !== 1);
      for (const d of room.game.districts) if (d.owner === 1) d.owner = null;
      killedAt = 5;
    }
    room.resolve('test');
    if (room.game.turn === 6) {
      assert.equal(results.forAccount(kat.id).length, 1, 'recorded as soon as Kat is out');
      assert.equal(results.forAccount(host.id).length, 0, 'the host is still playing');
    }
  }
  room.clearTimer();
  const [k] = results.forAccount(kat.id), [h] = results.forAccount(host.id);
  assert.equal(k.weeks, killedAt); assert.equal(k.won, false); assert.equal(k.rank, 6);
  assert.equal(h.mode, 'multi'); assert.equal(h.weeks, 26); assert.equal(h.humans, 2);
  assert.equal(h.summary.standings[1].account, kat.id, 'standings link human seats to their accounts');
  assert.equal(h.summary.standings[2].account, null);

  room.rollback(3);   // before Kat went out: neither result stands any more
  room.clearTimer();
  assert.equal(results.forAccount(kat.id).length, 0);
  assert.equal(results.forAccount(host.id).length, 0);
});

test('imported multiplayer games never count', () => {
  const { store, results, account } = setup();
  const vex = account('vex');
  const rooms = new Rooms(store);
  rooms.results = results;
  const g = newGame({ seed: 4, scenario: 'wealth', timeLimit: 26, ai: [false, false, true, true, true, true] });
  g.over = true; g.winner = 0;
  const { room } = rooms.import({ format: 'khaos-save', game: g, settings: { scenario: 'wealth', timeLimit: 26, difficulty: 3, humanSeats: 2 } }, { seat: 0 }, vex.owner);
  results.recordRoom(room);
  assert.equal(results.forAccount(vex.id).length, 0);
});

test('deleting an account deletes its results', async () => {
  const { store, results, account } = setup();
  const vex = account('vex');
  results.submitSolo(vex.id, 'save-del01', playSolo({ seed: 90 }));
  await results.drain();
  assert.equal(results.forAccount(vex.id).length, 1);
  store.s.deleteAccount.run(vex.id);
  assert.equal(results.forAccount(vex.id).length, 0);
  await results.close();
});

test('profile: records, streaks, bests, rivals and recent games, with no account ids', async () => {
  const { buildProfile } = await import('../server/profile.mjs');
  const me = { id: 'me1', username: 'vex', created_at: 1 };
  const st = (seat, rank, account = null, extra = {}) => ({ seat, name: `B${seat}`, face: 'fixer', color: '#fff', human: !!account, account, rank, alive: true, outTurn: null, outBy: null, ...extra });
  let t = 100;
  const row = (o) => ({
    mode: 'solo', scenario: 'wealth', time_limit: 26, difficulty: 1, players: 6, humans: 1, seat: 0, boss_name: 'Vex', face: 'don',
    won: false, rank: 3, weeks: 26, score: 50, tally: { hired: 2, kills: 1, peakCash: 90 }, finished_at: t++, ...o,
    summary: { standings: [st(0, o.rank ?? 3, 'me1'), st(1, 1), st(2, 2, o.opp ?? null)], rankLog: [[1, 2, 3], [3, 1, 2]] },
  });
  // oldest first here; forAccount returns newest first
  const rows = [
    row({ won: true, rank: 1, difficulty: 3, score: 400 }),
    row({ won: true, rank: 1, scenario: 'forty', weeks: 40, score: null }),
    row({ won: false, rank: 4, mode: 'multi', humans: 2, opp: 'kat1' }),
    row({ won: true, rank: 1, scenario: 'forty', weeks: 31, score: null, mode: 'multi', humans: 2, opp: 'kat1' }),
    row({ won: true, rank: 1 }),
  ].reverse();
  const p = buildProfile(me, rows, (id) => ({ kat1: 'kat' }[id] ?? null));
  assert.equal(p.totals.games, 5); assert.equal(p.totals.wins, 4); assert.equal(p.totals.winRate, 80);
  assert.equal(p.totals.bestStreak, 2); assert.equal(p.totals.currentStreak, 2);
  assert.equal(p.byDifficulty[3].wins, 1); assert.equal(p.byDifficulty[1].games, 4);
  const forty = p.byScenario.find((s) => s.scenario === 'forty'), wealth = p.byScenario.find((s) => s.scenario === 'wealth');
  assert.equal(forty.fastestWin, 31); assert.equal(forty.bestScore, null);
  assert.equal(wealth.bestScore, 400); assert.equal(wealth.fastestWin, null);
  assert.deepEqual(p.byMode.multi, { games: 2, wins: 1, winRate: 50, avgRank: 2.5 });
  assert.deepEqual(p.rivals, [{ username: 'kat', beaten: 1 }], 'finished ahead of kat once (rank 1 vs 2), behind once');
  assert.equal(p.career.hired, 10); assert.equal(p.career.peakCash, 90);
  assert.equal(p.face, 'don');
  assert.equal(p.recent.length, 5); assert.equal(p.more, false);
  assert.equal(p.recent[0].standings[0].username, 'vex');
  assert.equal(p.recent[1].standings[2].username, 'kat');
  const json = JSON.stringify(p);
  assert.ok(!json.includes('me1') && !json.includes('kat1'), 'account ids never leave the server');
  const many = buildProfile(me, Array.from({ length: 23 }, () => row({})), () => null, { offset: 20 });
  assert.equal(many.recent.length, 3); assert.equal(many.more, false);
  assert.equal(buildProfile(me, Array.from({ length: 23 }, () => row({})), () => null).more, true);
  const gone = buildProfile(me, [row({ mode: 'multi', opp: 'zz9' })], () => null);
  assert.equal(gone.recent[0].standings[2].username, '(deleted)');
});

test("a guest's game: the browser's would-earn list matches what a new account is awarded", () => {
  const { store, results, account } = setup();
  const g = playSolo({ scenario: 'territory', timeLimit: 26, difficulty: 0 });
  const seat = g.players.findIndex((p) => p.human);
  const promised = wouldEarn(g, seat);
  assert.ok(promised.some((a) => a.id === 'open-for-business'), 'any finished game earns something');
  const fresh = account('fresh');
  results.insert(fresh.id, 'solo:x', 'solo', resultFor(g, seat));
  results.award(fresh.id);
  const got = store.s.accountAchievements.all(fresh.id).map((a) => `${a.achievement}/${a.tier}`).sort();
  assert.deepEqual(promised.map((a) => `${a.id}/${a.tier}`).sort(), got);
});

test('a guest who signs up after an online game gets it on the new profile', () => {
  const { store, results, account } = setup();
  const host = account('host');
  const rooms = new Rooms(store);
  rooms.results = results;
  const accounts = new Accounts(store, rooms);
  const { room } = rooms.create({ playerName: 'Vex', scenario: 'wealth', timeLimit: 26, difficulty: 0, humanSeats: 2 }, host.owner);
  room.join({ playerName: 'Kat' }, 'guest-browser-key');
  room.start();
  while (!room.game.over) room.resolve('test');
  room.clearTimer();
  assert.equal(results.forAccount(host.id).length, 1);

  const kat = account('kat');
  accounts.attach('guest-browser-key', { id: kat.id, owner_hash: kat.owner }, 'test');
  const [k] = results.forAccount(kat.id);
  assert.ok(k, 'recorded once the seat moved to the account');
  assert.equal(k.seat, 1); assert.equal(k.mode, 'multi');
  assert.ok(store.s.accountAchievements.all(kat.id).length > 0, 'and its achievements awarded');
  accounts.attach('guest-browser-key', { id: kat.id, owner_hash: kat.owner }, 'test');
  assert.equal(results.forAccount(kat.id).length, 1, 'signing in again adds nothing');
});
