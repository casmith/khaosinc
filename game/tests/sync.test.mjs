// Server saves and browser sync: the real server, plus src/ui/saves.js + sync.js running as two
// "browsers", each with its own storage stand-in.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createSaves, LEGACY_KEY } from '../src/ui/saves.js';
import { createSync } from '../src/ui/sync.js';
import { newGame, resolveTurn } from '../src/engine/rules.js';
import { planAI } from '../src/engine/ai.js';

const PORT = 20000 + Math.floor(Math.random() * 20000);
const BASE = `http://127.0.0.1:${PORT}`;
let proc, dataDir;

before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'kh-sync-'));
  proc = spawn(process.execPath, ['server/index.mjs'], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: dataDir, TRUST_PROXY: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stderr.on('data', (d) => process.stderr.write(d));
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${BASE}/healthz`)).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('server did not start');
});
after(async () => {
  const done = new Promise((r) => proc.once('exit', r));
  proc.kill('SIGTERM'); await done;
  rmSync(dataDir, { recursive: true, force: true });
});

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
let n = 0;
const uniq = (p) => `${p}${Date.now().toString(36).slice(-4)}${n++}`;

class Browser {
  constructor() {
    this.key = randomBytes(16).toString('hex');
    this.ip = `10.7.${n++ % 250}.${Math.floor(Math.random() * 250)}`;
    this.storage = memStorage();
    this.saves = createSaves(this.storage);
    this.offline = false;
    this.api = async (method, path, body) => {
      if (this.offline) { const e = new Error('offline'); e.status = 0; throw e; }
      const r = await fetch(`${BASE}/api/${path}`, {
        method, headers: { 'Content-Type': 'application/json', 'X-Player-Key': this.key, 'X-Forwarded-For': this.ip },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) { const e = new Error(data.error || r.status); e.status = r.status; e.data = data; throw e; }
      return data;
    };
    this.sync = createSync(this.saves, this.api, this.storage);
  }
  async register(user) { this.acct = (await this.api('POST', 'account/register', { username: user, email: `${user}@example.test`, password: 'correct horse' })).id; }
  async login(user) { this.acct = (await this.api('POST', 'account/login', { login: user, password: 'correct horse' })).id; }
}
const game = (seed = 1) => newGame({ scenario: 'wealth', timeLimit: 52, humans: 1, names: ['Vex'], seed });
const play = (g, k = 1) => { for (let i = 0; i < k; i++) { for (const p of g.players) planAI(g, p.id); resolveTurn(g); } return g; };

test('server: only signed-in players; newer turns win; deletes leave tombstones; accounts are separate', async () => {
  const a = new Browser(), b = new Browser();
  await assert.rejects(a.api('GET', 'saves'), (e) => e.status === 401);
  await a.register(uniq('srv')); await b.register(uniq('srv'));
  const g = play(game(), 2); g.saveId = 'abcdefgh12';
  const summary = { id: g.saveId, scenario: 'wealth', week: 3, humans: [{ name: 'Vex', face: 'fixer' }] };
  await a.api('PUT', 'saves/abcdefgh12', { summary, state: g, turn: 3 });
  assert.equal((await a.api('GET', 'saves')).saves[0].turn, 3);
  assert.equal((await a.api('GET', 'saves/abcdefgh12')).state.turn, 3);
  await assert.rejects(b.api('GET', 'saves/abcdefgh12'), (e) => e.status === 404, 'another account can’t see it');

  const older = play(game(), 1);
  const e = await a.api('PUT', 'saves/abcdefgh12', { summary, state: older, turn: 2 }).catch((x) => x);
  assert.equal(e.status, 409); assert.equal(e.data.turn, 3); assert.equal(e.data.summary.week, 3);
  await assert.rejects(a.api('PUT', 'saves/abcdefgh12', { summary, state: older, turn: 5 }), (x) => x.status === 400, 'turn must match the state');
  await assert.rejects(a.api('PUT', 'saves/abcdefgh12', { summary, state: { nope: 1 }, turn: 3 }), (x) => x.status === 400);
  await assert.rejects(a.api('PUT', 'saves/bad id!', { summary, state: g, turn: 3 }), (x) => x.status === 400);

  await a.api('DELETE', 'saves/abcdefgh12');
  const list = await a.api('GET', 'saves');
  assert.deepEqual(list.saves, []); assert.equal(list.deleted[0].id, 'abcdefgh12');
  const t = await a.api('PUT', 'saves/abcdefgh12', { summary, state: g, turn: 3 }).catch((x) => x);
  assert.equal(t.status, 409); assert.equal(t.data.deleted, true);
  await assert.rejects(a.api('GET', 'saves/abcdefgh12'), (x) => x.status === 410);
});

test('server: the summary other browsers render is cleaned', async () => {
  const a = new Browser();
  await a.register(uniq('cln'));
  const g = game(); g.saveId = 'cleaned001';
  await a.api('PUT', 'saves/cleaned001', { summary: { id: 'evil', scenario: '<img src=x>'.repeat(5), week: '<b>', humans: [{ name: 'x'.repeat(99), face: 1 }], extra: 'dropped', winner: 'nope' }, state: g, turn: 1 });
  const [s] = (await a.api('GET', 'saves')).saves;
  assert.equal(s.id, 'cleaned001'); assert.equal(s.scenario.length, 20); assert.equal(s.week, 0);
  assert.equal(s.humans[0].name.length, 20); assert.equal(s.winner, null); assert.ok(!('extra' in s));
});

test('server: an account holds at most 100 saves', async () => {
  const a = new Browser();
  await a.register(uniq('cap'));
  const tiny = (id) => ({ summary: { id }, state: { players: [{}], turn: 1 }, turn: 1 });
  for (let i = 0; i < 100; i++) await a.api('PUT', `saves/capsave${String(i).padStart(3, '0')}`, tiny('x'));
  const e = await a.api('PUT', 'saves/capsave100', tiny('x')).catch((x) => x);
  assert.equal(e.status, 403); assert.equal(e.data.limit, true);
  await a.api('PUT', 'saves/capsave000', tiny('x')), 'updating an existing save is fine';
  await a.api('DELETE', 'saves/capsave001');
  await a.api('PUT', 'saves/capsave100', tiny('x'));
});

test('two browsers: games follow the account; the further-along copy wins; deletes reach everywhere', async () => {
  const a = new Browser(), b = new Browser(), user = uniq('two');
  await a.register(user); await b.login(user);

  const g = play(game(3), 2);
  a.saves.save(g, { acct: a.acct });
  assert.equal(await a.sync.push(g.saveId, a.acct), 'ok');
  assert.equal(a.saves.entry(g.saveId).synced, true);

  // B sees it, downloads it, plays on
  assert.equal((await b.sync.pull(b.acct)).added, 1);
  assert.equal(b.saves.entry(g.saveId).remote, true);
  assert.equal(b.saves.load(g.saveId), null, 'not downloaded until opened');
  await b.sync.download(g.saveId, b.acct);
  const gb = play(b.saves.load(g.saveId), 2);
  b.saves.save(gb);
  assert.equal(b.saves.entry(g.saveId).acct, b.acct, 'keeps belonging to the account');
  assert.equal(await b.sync.push(g.saveId, b.acct), 'ok');

  // A plays its older copy one week: the server has more, so A's copy is replaced
  const ga = play(a.saves.load(g.saveId), 1);
  a.saves.save(ga);
  assert.equal(await a.sync.push(g.saveId, a.acct), 'conflict');
  const e = a.saves.entry(g.saveId);
  assert.equal(e.remote, true); assert.equal(e.week, 5);
  await a.sync.download(g.saveId, a.acct);
  assert.equal(a.saves.load(g.saveId).turn, 5);

  // B deletes; A's copy goes on its next pull
  await b.sync.remove(g.saveId, b.acct);
  assert.equal((await a.sync.pull(a.acct)).removed, 1);
  assert.equal(a.saves.entry(g.saveId), null);
});

test('saves made signed out are moved only when asked, newest first; kept ones are never uploaded', async () => {
  const a = new Browser(), user = uniq('mov');
  // An old single save from before slots, and two made while signed out.
  a.storage.setItem(LEGACY_KEY, JSON.stringify(play(game(5), 1)));
  const legacy = a.saves.migrateLegacy();
  const s1 = a.saves.save(play(game(6), 2));
  await new Promise((r) => setTimeout(r, 5));
  const s2 = a.saves.save(play(game(7), 3));
  await a.register(user);

  // A pull doesn't touch them: they're not the account's until moved
  await a.sync.pull(a.acct);
  assert.deepEqual((await a.api('GET', 'saves')).saves, []);
  assert.deepEqual(a.sync.pendingMoves().map((e) => e.id).sort(), [legacy.id, s1.id, s2.id].sort());

  const progress = [];
  const r = await a.sync.moveLocal([s1.id, s2.id, legacy.id], a.acct, (i, total) => progress.push(`${i}/${total}`));
  assert.deepEqual(r, { moved: 3, conflicts: 0, deleted: 0, failed: 0, overLimit: 0 });
  assert.deepEqual(progress, ['1/3', '2/3', '3/3']);
  assert.deepEqual(a.sync.pendingMoves(), []);
  const onServer = (await a.api('GET', 'saves')).saves;
  assert.equal(onServer.length, 3);
  assert.ok(onServer.some((s) => s.id === legacy.id && s.turn === 2), 'the legacy save made it into the account');

  // A save kept local is never uploaded or asked about
  const s3 = a.saves.save(play(game(8), 1));
  assert.deepEqual(a.sync.pendingMoves().map((e) => e.id), [s3.id]);
  a.sync.keepLocal([s3.id]);
  assert.deepEqual(a.sync.pendingMoves(), []);
  await a.sync.pull(a.acct);
  assert.ok(!(await a.api('GET', 'saves')).saves.some((s) => s.id === s3.id));
  // ...until the player moves it from its card
  assert.equal(await a.sync.moveOne(s3.id, a.acct), 'ok');
  assert.equal((await a.api('GET', 'saves')).saves.length, 4);
  // and "keep on this browser only" takes it back off the account
  await a.sync.unlink(s3.id);
  assert.equal(a.saves.entry(s3.id).localOnly, true);
  assert.ok(!(await a.api('GET', 'saves')).saves.some((s) => s.id === s3.id));
});

test('moving: over the limit the newest go first; failures stay for next time', async () => {
  const a = new Browser();
  await a.register(uniq('lim'));
  const tiny = { summary: { id: 'x' }, state: { players: [{}], turn: 1 }, turn: 1 };
  for (let i = 0; i < 99; i++) await a.api('PUT', `saves/full${String(i).padStart(4, '0')}`, tiny);
  const old = a.saves.save(play(game(9), 1));
  await new Promise((r) => setTimeout(r, 5));
  const recent = a.saves.save(play(game(10), 1));
  const r = await a.sync.moveLocal([old.id, recent.id], a.acct);
  assert.equal(r.moved, 1); assert.equal(r.overLimit, 1);
  assert.equal(a.saves.entry(recent.id).synced, true, 'the most recent went first');
  assert.equal(a.saves.entry(old.id).acct, null, 'the other stays on this browser');

  const b = new Browser();
  await b.register(uniq('flk'));
  const x = b.saves.save(play(game(11), 1)), y = b.saves.save(play(game(12), 1));
  const realApi = b.api;
  b.sync = createSync(b.saves, async (m, p, body) => { if (p.endsWith(x.id)) { const e = new Error('boom'); e.status = 500; throw e; } return realApi(m, p, body); }, b.storage);
  const r2 = await b.sync.moveLocal([x.id, y.id], b.acct);
  assert.equal(r2.moved, 1); assert.equal(r2.failed, 1);
  assert.deepEqual(b.sync.pendingMoves().map((e) => e.id), [x.id], 'asked about again next time');
});

test('offline: failed uploads retry on the next pull; deletes wait in a queue', async () => {
  const a = new Browser(), user = uniq('off');
  await a.register(user);
  const g = play(game(13), 1);
  a.saves.save(g, { acct: a.acct });
  a.offline = true;
  assert.equal(await a.sync.push(g.saveId, a.acct), 'failed');
  a.offline = false;
  assert.equal((await a.sync.pull(a.acct)).uploaded, 1);
  assert.equal((await a.api('GET', 'saves')).saves.length, 1);

  a.offline = true;
  await a.sync.remove(g.saveId, a.acct);
  assert.equal(a.saves.entry(g.saveId), null);
  a.offline = false;
  await a.sync.pull(a.acct);
  assert.deepEqual((await a.api('GET', 'saves')).saves, [], 'the queued delete went through');

  // deleting the account's save while signed out still reaches the account later
  const h = play(game(14), 1);
  a.saves.save(h, { acct: a.acct });
  await a.sync.push(h.saveId, a.acct);
  await a.api('POST', 'account/logout');
  a.saves.dropRemote();
  await a.sync.remove(h.saveId, null);
  await a.login(user);
  await a.sync.pull(a.acct);
  assert.deepEqual((await a.api('GET', 'saves')).saves, []);
});

test('signing out drops server-only entries; deleting the account removes its server saves', async () => {
  const a = new Browser(), b = new Browser(), user = uniq('out');
  await a.register(user); await b.login(user);
  const g = play(game(15), 1);
  a.saves.save(g, { acct: a.acct }); await a.sync.push(g.saveId, a.acct);
  await b.sync.pull(b.acct);
  assert.equal(b.saves.list().length, 1);
  b.saves.dropRemote();
  assert.equal(b.saves.list().length, 0, 'nothing playable was left on B');

  await a.api('POST', 'account/delete', { password: 'correct horse' });
  a.saves.dropRemote({ unlink: true });
  assert.equal(a.saves.entry(g.saveId).acct, null, 'the local copy stays, now browser-only');
  const c = new Browser();
  await c.register(user);   // the name is free again; the new account has no saves
  assert.deepEqual((await c.api('GET', 'saves')).saves, []);
});

test('server: a finished game uploaded with its save goes on the profile once replayed', async () => {
  const a = new Browser();
  await a.register(uniq('rec'));
  await assert.rejects(new Browser().api('GET', 'results/solo/finished01'), (x) => x.status === 401);
  // played the way the browser plays: recorded, with the human's orders sent in each week
  const g = newGame({ scenario: 'wealth', timeLimit: 26, humans: 1, names: ['Vex'], faces: ['fixer'], seed: 31, record: true });
  while (!g.over) { for (const p of g.players) planAI(g, p.id); resolveTurn(g); }
  g.saveId = 'finished01';
  assert.deepEqual(await a.api('GET', 'results/solo/finished01'), { status: 'none' });
  a.saves.save(g, { acct: a.acct });
  assert.equal(await a.sync.push('finished01', a.acct), 'ok');
  let st;
  for (let i = 0; i < 40 && (st = await a.api('GET', 'results/solo/finished01')).status === 'pending'; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(st.status, 'recorded');
});

test('server: profiles are public, by username in any case; the page works under /u/', async () => {
  const a = new Browser();
  const name = uniq('Prof');
  await a.register(name);
  const anon = new Browser();
  const p = await anon.api('GET', `profile/${name.toLowerCase()}`);
  assert.equal(p.username, name); assert.equal(p.totals.games, 0); assert.deepEqual(p.recent, []);
  assert.equal(JSON.stringify(p).includes('@example.test'), false, 'no email');
  await assert.rejects(anon.api('GET', 'profile/nobody-here'), (e) => e.status === 404);
  const html = await (await fetch(`${BASE}/u/${name}`)).text();
  assert.match(html, /<base href="\.\.\/">/);
  assert.match(await (await fetch(`${BASE}/u/${name}/`)).text(), /<base href="\.\.\/\.\.\/">/);
  await assert.rejects(new Browser().register('Guest'), (e) => e.status === 400, 'reserved');
});
