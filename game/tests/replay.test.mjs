// Replaying games from setup + order log (src/engine/replay.js), and the career counters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { newGame, resolveTurn, ENGINE_VERSION } from '../src/engine/rules.js';
import { planAI } from '../src/engine/ai.js';
import { applyOrders, collectOrders, viewFor } from '../src/engine/view.js';
import { replay, verify, outcome, replayable } from '../src/engine/replay.js';

const clone = (o) => JSON.parse(JSON.stringify(o));

// Humans played by the AI on a scratch copy, then sent in as orders, the way the UI does it.
function humanOrders(game, p) {
  const scratch = clone(game);
  delete scratch.orderLog;
  planAI(scratch, p);
  return collectOrders(scratch, p);
}

// Plays like the solo client: each human's orders, then the AI, then the turn.
function play(opts, maxTurns = 400) {
  const g = newGame({ record: true, ...opts });
  while (!g.over && g.turn <= maxTurns) {
    for (const p of g.players) if (p.human && p.alive) applyOrders(g, p.id, humanOrders(g, p.id));
    for (const p of g.players) if (!p.human) planAI(g, p.id);
    resolveTurn(g);
  }
  return g;
}

test('finished games replay exactly, through JSON like a save', () => {
  for (const scenario of ['wealth', 'territory', 'favor', 'sweep']) {
    const g = clone(play({ seed: 11, scenario, timeLimit: 26, difficulty: 2 }));
    assert.ok(g.over, `${scenario} finished`);
    const v = verify(g);
    assert.equal(v.ok, true, `${scenario}: ${v.reason}`);
    assert.equal(outcome(v.game), outcome(g));
  }
});

test('an untimed game in progress, and a hotseat game, replay too', () => {
  const mid = clone(play({ seed: 5, scenario: 'lastboss', difficulty: 3 }, 30));
  assert.equal(mid.over, false);
  assert.equal(verify(mid).ok, true);
  const hot = clone(play({ seed: 9, scenario: 'territory', timeLimit: 26, humans: 2, names: ['A', 'B'], faces: ['fixer', 'don'] }));
  assert.equal(verify(hot).ok, true);
});

test('tampering is caught', () => {
  const g = clone(play({ seed: 3, scenario: 'wealth', timeLimit: 26, difficulty: 3 }));
  const rich = clone(g); rich.players[0].cash += 1000;
  assert.deepEqual(verify(rich), { ok: false, reason: 'replay does not match' });
  const won = clone(g); won.winner = 0;
  if (g.winner !== 0) assert.equal(verify(won).ok, false);
  const easier = clone(g); easier.setup.difficulty = 0;
  assert.equal(verify(easier).ok, false, 'claiming other settings changes the game');
  const short = clone(g); short.orderLog = short.orderLog.slice(0, -10);
  assert.equal(verify(short).ok, false);
  const swapped = clone(g); const e = swapped.orderLog.find((x) => x.o && Object.keys(x.o.crews).length);
  for (const k of Object.keys(e.o.crews)) e.o.crews[k] = null;
  assert.equal(verify(swapped).ok, false, 'different orders, different game');
  assert.equal(replayable({ ...g, orderLog: undefined }), 'no order log');
  assert.equal(replayable({ ...g, engine: ENGINE_VERSION + 1 }), 'recorded under another engine version');
  assert.equal(verify({ ...g, orderLog: [{ t: 1, p: 99, ai: 1 }] }).ok, false);
});

test('career counters add up', () => {
  const g = play({ seed: 11, scenario: 'lastboss', difficulty: 3, humans: 0 }, 120);
  const ps = g.players, sum = (k) => ps.reduce((s, p) => s + (p.stats[k] || 0), 0);
  assert.ok(sum('kills') > 0 && sum('kills') <= sum('casualties'), 'every kill is a casualty (cops kill too)');
  assert.ok(sum('claims') >= sum('takeovers'));
  assert.ok(sum('hired') > 0);
  const out = ps.filter((p) => !p.alive);
  assert.ok(out.length > 0, 'someone was eliminated in 120 brutal weeks');
  for (const p of out) assert.ok(p.outTurn > 1);
  assert.equal(sum('eliminated'), ps.filter((p) => p.outBy !== undefined).length);
  for (const p of ps.filter((x) => x.alive)) {
    assert.ok(p.stats.peakDistricts >= g.districts.filter((d) => d.owner === p.id).length);
    assert.ok(p.stats.peakCash >= p.cash);
  }
});

test('the setup and order log never reach a player view', () => {
  const g = play({ seed: 2, scenario: 'wealth', timeLimit: 26 });
  for (const p of [0, 1, null]) {
    const v = viewFor(g, p);
    assert.equal(v.orderLog, undefined); assert.equal(v.setup, undefined); assert.equal(v.rng, undefined);
  }
});

// A fixed game whose result must not change unless ENGINE_VERSION is bumped. If this fails after
// a rules, tuning or AI change, bump ENGINE_VERSION in src/engine/rules.js and update the hash.
const GOLDEN = { version: 2, hash: '6223914b47e24cf3' };
test('engine results are stable for this ENGINE_VERSION', () => {
  const g = play({ seed: 1234, scenario: 'sweep', timeLimit: 52, difficulty: 2 });
  const hash = createHash('sha256').update(outcome(g)).digest('hex').slice(0, 16);
  assert.equal(ENGINE_VERSION, GOLDEN.version, 'update GOLDEN.version with the new hash below');
  assert.equal(hash, GOLDEN.hash, `engine results changed: bump ENGINE_VERSION and set GOLDEN to { version: ${ENGINE_VERSION + 1}, hash: '…' }`);
});
