// Heat, tolerance and raids, matched to the original game's code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGame, resolveTurn, districtTolerance, setOrder, TUNING } from '../src/engine/rules.js';

// A district owned by player 0 whose venues drag its tolerance to -3, so it is raided every turn
// with nobody hustling (0 heat beats -3). Player 0's starting crew stands in it, doing nothing.
function setup() {
  const g = newGame({ seed: 7, humans: 6 });
  const crew = g.crews.find((c) => c.owner === 0);
  const d = g.districts[crew.district];
  d.tolerance = 1; d.tolAdj = 0;
  d.venues = [{ type: 'exchange', resist: 0, owned: true }, { type: 'shrine', resist: 0, owned: true }, { type: 'hq', resist: 0, owned: true }];
  return { g, d, crew };
}
const raided = (g, d) => g.events.some((e) => e.text.startsWith('Raid') && e.d === d.id);

test('district tiers come from the original blob generator: 1..5, every tier present across maps', () => {
  const seen = new Set();
  for (let s = 0; s < 20; s++) for (const d of newGame({ seed: s }).districts) {
    assert.ok(d.tier >= 1 && d.tier <= 5);
    assert.equal(d.tolerance, 15 - d.tier);
    seen.add(d.tier);
  }
  assert.deepEqual([...seen].sort(), [1, 2, 3, 4, 5]);
});

test('a district with tolerance below zero is raided with nobody hustling; the third raid loses it and brings patrols', () => {
  const { g, d } = setup();
  assert.equal(districtTolerance(g, d.id), -1); // 1 - 2 - 2 + 2 (safehouse)
  resolveTurn(g);
  assert.ok(raided(g, d)); assert.equal(d.owner, 0); assert.equal(d.cops, 0);
  resolveTurn(g);
  assert.ok(raided(g, d)); assert.equal(d.owner, 0); assert.equal(d.cops, 0);
  resolveTurn(g);
  assert.ok(raided(g, d));
  assert.equal(d.owner, null, 'third raid in the window costs the district');
  assert.ok(d.cops >= TUNING.copsMinTurns - 1 && d.cops <= TUNING.copsMaxTurns - 1, `patrols arrive (${d.cops} turns left)`);
});

test('payoffs and tip-offs only count from the next turn, and base tolerance stays within 1..40', () => {
  const { g, d, crew } = setup();
  setOrder(g, crew, 'payoff', null, false);
  g.players[0].cash = 100;
  resolveTurn(g);
  assert.ok(raided(g, d), 'this turn is still judged on the old tolerance');
  assert.equal(districtTolerance(g, d.id), 2, 'shown tolerance includes the payoff');
  resolveTurn(g);
  assert.ok(!raided(g, d), 'next turn the payoff counts (0 heat vs 2)');
  for (let i = 0; i < 20; i++) { setOrder(g, crew, 'tipoff', null, false); resolveTurn(g); if (d.owner === null) break; }
  assert.ok(d.tolerance + d.tolAdj >= TUNING.tolMin);
});
