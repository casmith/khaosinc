// Local save slots (src/ui/saves.js) against an in-memory localStorage stand-in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSaves, summarize, exportFile, INDEX_KEY, LEGACY_KEY, slotKey } from '../src/ui/saves.js';
import { newGame, resolveTurn } from '../src/engine/rules.js';
import { planAI } from '../src/engine/ai.js';

function memStorage(quota = Infinity) {
  const m = new Map();
  return {
    m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => {
      const used = [...m].reduce((n, [kk, vv]) => n + (kk === k ? 0 : kk.length + vv.length), 0);
      if (used + k.length + String(v).length > quota) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; }
      m.set(k, String(v));
    },
    removeItem: (k) => m.delete(k),
  };
}
const game = (opts = {}) => newGame({ scenario: 'wealth', timeLimit: 52, difficulty: 1, humans: 1, names: ['Vex'], faces: [], seed: 7, ...opts });
const play = (g, n) => { for (let i = 0; i < n; i++) { for (const p of g.players) planAI(g, p.id); resolveTurn(g); } return g; };

test('each new game gets its own slot; nothing is overwritten', () => {
  const st = memStorage(), saves = createSaves(st);
  const a = game(), b = game({ seed: 8, names: ['Kat'] });
  saves.save(a); saves.save(b);
  assert.ok(a.saveId && b.saveId && a.saveId !== b.saveId);
  assert.equal(saves.list().length, 2);
  assert.equal(saves.load(a.saveId).players[0].name, 'Vex');
  assert.equal(saves.load(b.saveId).players[0].name, 'Kat');
});

test('saving again updates the same slot and moves it to the top of the list', async () => {
  const saves = createSaves(memStorage());
  const a = game(), b = game({ seed: 8 });
  saves.save(a); await new Promise((r) => setTimeout(r, 5)); saves.save(b);
  assert.equal(saves.list()[0].id, b.saveId);
  play(a, 3); await new Promise((r) => setTimeout(r, 5)); saves.save(a);
  const list = saves.list();
  assert.equal(list.length, 2);
  assert.equal(list[0].id, a.saveId);
  assert.equal(list[0].week, 4);
  assert.equal(saves.load(a.saveId).turn, 4);
});

test('summary carries what the list shows', () => {
  const g = game({ humans: 2, names: ['Vex', 'Kat'] });
  g.saveId = 'x'; g.createdAt = 1;
  const s = summarize(g);
  assert.deepEqual(s.humans.map((x) => x.name), ['Vex', 'Kat']);
  assert.equal(s.scenario, 'wealth'); assert.equal(s.timeLimit, 52); assert.equal(s.week, 1);
  assert.equal(s.over, false); assert.equal(s.winner, null);
  g.over = true; g.winner = 1;
  assert.deepEqual(summarize(g).winner, { name: 'Kat', human: true });
});

test('remove deletes the slot and its index entry', () => {
  const st = memStorage(), saves = createSaves(st);
  const a = game(), b = game({ seed: 8 });
  saves.save(a); saves.save(b);
  saves.remove(a.saveId);
  assert.equal(st.getItem(slotKey(a.saveId)), null);
  assert.deepEqual(saves.list().map((s) => s.id), [b.saveId]);
  assert.equal(saves.load(a.saveId), null);
});

test('an index entry whose slot went missing is dropped', () => {
  const st = memStorage(), saves = createSaves(st);
  const a = game(); saves.save(a);
  st.removeItem(slotKey(a.saveId));
  assert.deepEqual(saves.list(), []);
  assert.deepEqual(JSON.parse(st.getItem(INDEX_KEY)), {});
});

test('a full storage throws and leaves no index entry without its state', () => {
  const st = memStorage(30000), saves = createSaves(st);
  saves.save(game());                                   // ~20 KB fits
  assert.throws(() => saves.save(game({ seed: 9 })), { name: 'QuotaExceededError' });
  assert.equal(saves.list().length, 1);
});

test('the old single save moves into a slot once', () => {
  const st = memStorage(), saves = createSaves(st);
  const old = play(game(), 2);
  st.setItem(LEGACY_KEY, JSON.stringify(old));
  const s = saves.migrateLegacy();
  assert.equal(s.week, 3);
  assert.equal(st.getItem(LEGACY_KEY), null);
  assert.equal(saves.load(s.id).turn, 3);
  assert.equal(saves.migrateLegacy(), null);
  assert.equal(saves.list().length, 1);
});

test('a corrupt old save is left alone', () => {
  const st = memStorage(), saves = createSaves(st);
  st.setItem(LEGACY_KEY, '{not json');
  assert.equal(saves.migrateLegacy(), null);
  assert.equal(st.getItem(LEGACY_KEY), '{not json');
});

test('export and import round-trip into a new slot', () => {
  const saves = createSaves(memStorage());
  const a = play(game(), 2); saves.save(a);
  const file = JSON.parse(JSON.stringify(exportFile(saves.load(a.saveId))));
  assert.equal(file.format, 'khaos-save');
  assert.equal(file.seats.filter((s) => s.type === 'human').length, 1);
  const s = saves.importFile(file);
  assert.notEqual(s.id, a.saveId);
  assert.equal(saves.list().length, 2);
  assert.equal(saves.load(s.id).turn, 3);
  assert.throws(() => saves.importFile({ format: 'nope' }), /Not a Khaos/);
});
