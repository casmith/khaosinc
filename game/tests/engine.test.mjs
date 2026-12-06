// node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGame, resolveTurn, neighbors } from '../src/engine/rules.js';
import { planAI } from '../src/engine/ai.js';
import { collectOrders, applyOrders, viewFor, ranks } from '../src/engine/view.js';

const fresh = (seed = 42) => newGame({ seed, scenario: 'territory', timeLimit: 52, humans: 0, difficulty: 2 });

// Plays turns where every seat's orders go through collect -> apply, as networked play does.
function playViaOrders(seed, turns) {
  const g = fresh(seed);
  for (let t = 0; t < turns && !g.over; t++) {
    const payloads = g.players.map((p) => { planAI(g, p.id); return collectOrders(g, p.id); });
    payloads.forEach((pl, i) => applyOrders(g, i, pl));
    resolveTurn(g);
  }
  return g;
}

test('same seed and same orders give an identical game', () => {
  const a = JSON.stringify(playViaOrders(7, 40));
  const b = JSON.stringify(playViaOrders(7, 40));
  assert.equal(a, b);
});

test('collect/apply round trip does not change the outcome vs. direct orders', () => {
  const direct = fresh(11), viaData = fresh(11);
  for (let t = 0; t < 30; t++) {
    for (const p of direct.players) planAI(direct, p.id);
    resolveTurn(direct);
    const payloads = viaData.players.map((p) => { planAI(viaData, p.id); return collectOrders(viaData, p.id); });
    payloads.forEach((pl, i) => applyOrders(viaData, i, pl));
    resolveTurn(viaData);
  }
  assert.equal(JSON.stringify(direct), JSON.stringify(viaData));
});

test('applyOrders drops illegal orders', () => {
  const g = fresh(3);
  const mine = g.crews.find((c) => c.owner === 0);
  const theirs = g.crews.find((c) => c.owner === 1);
  const far = [...Array(64).keys()].find((d) => d !== mine.district && !neighbors(mine.district).includes(d));
  const rejected = applyOrders(g, 0, {
    crews: {
      [mine.id]: { kind: 'move', target: far },           // not adjacent
      [theirs.id]: { kind: 'hustle' },                    // not my crew
      99999: { kind: 'rest' },                            // no such crew
    },
    hires: [{ slot: 0, district: far }, { slot: 7, district: mine.district }], // can't hire there / bad slot
    fires: [9],
  });
  assert.equal(mine.order, null);
  assert.equal(theirs.order, null);
  assert.deepEqual(g.players[0].hires, []);
  assert.deepEqual(g.players[0].fires, []);
  assert.ok(rejected >= 5);

  applyOrders(g, 0, { crews: { [mine.id]: { kind: 'move', target: neighbors(mine.district)[0], continuous: true } } });
  assert.deepEqual(mine.order, { kind: 'move', target: neighbors(mine.district)[0], continuous: false }); // move can't repeat
  applyOrders(g, 0, { crews: { [mine.id]: { kind: 'strike', target: theirs.id } } });
  assert.equal(mine.order, null); // target not visible / not here
});

test('views never leak hidden information', () => {
  const g = playViaOrders(5, 25);
  for (const p of g.players) {
    const v = viewFor(g, p.id);
    const text = JSON.stringify(v);
    assert.ok(!('rng' in v) && !('seed' in v), 'rng/seed hidden');
    for (const other of v.players) {
      if (other.id === p.id) continue;
      for (const k of ['cash', 'known', 'study', 'hirePool', 'hires', 'fires', 'stats', 'points']) assert.ok(!(k in other), `rival ${k} hidden`);
      assert.ok(Number.isInteger(other.rank));
    }
    for (const c of g.crews) {
      const inView = v.crews.find((x) => x.id === c.id);
      if (c.owner === p.id) assert.ok(inView, 'own crews present');
      else if (!g.seen[p.id][c.id]) assert.ok(!inView, `unseen rival crew ${c.id} hidden`);
      else assert.equal(inView.order, null, 'rival orders hidden');
    }
    for (const d of g.districts) if (d.owner !== p.id) {
      for (const ven of v.districts[d.id].venues) if (ven.type !== 'hq') assert.equal(ven.owned, false, 'rival venue control hidden');
    }
    assert.ok(v.events.every((e) => e.p === null || e.p === p.id));
    assert.ok(v.combats.every((r) => r.hits.every((h) => h.fromOwner === p.id || h.toOwner === p.id)));
    assert.ok(!text.includes('"tokenHash"'));
  }
});

test('views are copies: editing a view never touches the game', () => {
  const g = fresh(9);
  const before = JSON.stringify(g);
  const v = viewFor(g, 0);
  v.crews[0].order = { kind: 'rest' };
  v.players[0].cash = 9999;
  assert.equal(JSON.stringify(g), before);
});

test('ranks are 1-based with shared ties', () => {
  const g = fresh(1);
  const r = ranks(g);
  assert.ok(Object.values(r).every((x) => x === 1)); // everyone holds one district at the start
});

test('finished game reveals everything', () => {
  const g = fresh(2);
  g.over = true;
  const v = viewFor(g, 0);
  assert.ok(v.players.every((p) => 'cash' in p && 'stats' in p));
});

test('one hire-pool decision a turn: hire one crew or turn one away', () => {
  const g = fresh(5);
  const home = g.players[0].home;
  let rejected = applyOrders(g, 0, { crews: {}, hires: [{ slot: 0, district: home }, { slot: 1, district: home }], fires: [] });
  assert.deepEqual(g.players[0].hires, [{ slot: 0, district: home }]);
  assert.equal(rejected, 1);
  rejected = applyOrders(g, 0, { crews: {}, hires: [{ slot: 0, district: home }], fires: [2] });
  assert.deepEqual(g.players[0].fires, [2]);
  assert.deepEqual(g.players[0].hires, []);
  assert.equal(rejected, 1);
  rejected = applyOrders(g, 0, { crews: {}, hires: [], fires: [1, 2] });
  assert.deepEqual(g.players[0].fires, [1]);
  assert.equal(rejected, 1);
  // the AI never queues more than one
  for (let t = 0; t < 30; t++) {
    for (const p of g.players) { planAI(g, p.id); assert.ok(p.hires.length + p.fires.length <= 1, `turn ${t} p${p.id}`); }
    resolveTurn(g);
  }
});
