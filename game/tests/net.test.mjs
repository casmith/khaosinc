// End-to-end: starts the real server and plays through the HTTP API with bot clients.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { planAI } from '../src/engine/ai.js';
import { collectOrders } from '../src/engine/view.js';

const PORT = 20000 + Math.floor(Math.random() * 20000);
const BASE = `http://127.0.0.1:${PORT}`;
let proc, dataDir;

async function startServer() {
  proc = spawn(process.execPath, ['server/index.mjs'], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stderr.on('data', (d) => process.stderr.write(d));
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${BASE}/healthz`)).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('server did not start');
}
async function stopServer() {
  if (!proc) return;
  const done = new Promise((r) => proc.once('exit', r));
  proc.kill('SIGTERM');
  await done;
  proc = null;
}

before(async () => { dataDir = mkdtempSync(join(tmpdir(), 'bt-')); await startServer(); });
after(async () => { await stopServer(); rmSync(dataDir, { recursive: true, force: true }); });

class Bot {
  constructor(name) { this.key = randomBytes(16).toString('hex'); this.name = name; }
  async call(method, path, body) {
    const r = await fetch(BASE + path, {
      method, headers: { 'Content-Type': 'application/json', 'X-Player-Key': this.key, ...(this.token ? { 'X-Seat-Token': this.token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(data.error || r.status); e.status = r.status; throw e; }
    return data;
  }
  async create(opts) { const r = await this.call('POST', '/api/games', { playerName: this.name, ...opts }); Object.assign(this, { gameId: r.gameId, token: r.token, seat: r.seat, code: r.code }); return r; }
  async join(gameId, password) { const r = await this.call('POST', `/api/games/${gameId}/join`, { playerName: this.name, password }); Object.assign(this, { gameId, token: r.token, seat: r.seat }); return r; }
  state() { return this.call('GET', `/api/games/${this.gameId}/state`); }
  async playTurn() {
    const st = await this.state();
    const v = st.view;
    if (!v.players[this.seat].alive || st.draft?.done) return st;
    v.rng = Math.floor(Math.random() * 2 ** 31); // the AI planner needs dice; views carry none
    planAI(v, this.seat);
    await this.call('POST', `/api/games/${this.gameId}/done`, { orders: collectOrders(v, this.seat) });
    return st;
  }
}

test('static files, range requests and private paths', async () => {
  assert.equal((await fetch(`${BASE}/`)).status, 200);
  assert.equal((await fetch(`${BASE}/src/engine/rules.js`)).status, 200);
  for (const p of ['/server/index.mjs', '/data/blacktide.db', '/src/../server/store.mjs', '/tests/net.test.mjs', '/%2e%2e/README.md']) {
    assert.equal((await fetch(BASE + p)).status, 404, p);
  }
  const r = await fetch(`${BASE}/src/engine/rng.js`, { headers: { Range: 'bytes=0-9' } });
  assert.equal(r.status, 206);
  assert.equal((await r.text()).length, 10);
});

test('full multiplayer game flow', async () => {
  const host = new Bot('Host'), b = new Bot('Bea'), c = new Bot('Cy');
  await host.create({ name: 'Test match', scenario: 'territory', timeLimit: 26, difficulty: 1, humanSeats: 3, password: 'tide' });

  // listed with a lock, password enforced
  const open = (await host.call('GET', '/api/games')).games.find((g) => g.id === host.gameId);
  assert.ok(open.locked && open.seatsTaken === 1 && open.seatsTotal === 3);
  await assert.rejects(b.join(host.gameId, 'nope'), (e) => e.status === 401);
  await b.join(host.gameId, 'tide');
  const byCode = await c.call('GET', `/api/code/${host.code}`);
  await c.join(byCode.gameId, 'tide');
  assert.deepEqual([host.seat, b.seat, c.seat], [0, 1, 2]);

  // only the host can start
  await assert.rejects(b.call('POST', `/api/games/${host.gameId}/start`), (e) => e.status === 403);
  await host.call('POST', `/api/games/${host.gameId}/start`);
  assert.ok(!(await host.call('GET', '/api/games')).games.some((g) => g.id === host.gameId), 'started games leave the open list');

  // views are redacted
  const st = await b.state();
  assert.equal(st.view.me, 1);
  assert.ok(!('rng' in st.view));
  assert.ok(!('cash' in st.view.players[0]) && 'cash' in st.view.players[1]);
  assert.ok(st.view.players.every((p) => Number.isInteger(p.rank)));

  // Done locks orders
  const t1 = st.meta.turn;
  await host.playTurn();
  await assert.rejects(host.call('POST', `/api/games/${host.gameId}/draft`, { orders: { crews: {} } }), (e) => e.status === 409);
  assert.equal((await b.state()).meta.turn, t1, 'turn waits for everyone');
  await b.playTurn();
  await c.playTurn();
  assert.equal((await host.state()).meta.turn, t1 + 1, 'turn resolves when all are done');

  // garbage orders are dropped, not fatal
  await host.call('POST', `/api/games/${host.gameId}/done`, { orders: { crews: { 1: { kind: 'strike', target: 9999 }, 424242: { kind: 'rest' } }, hires: [{ slot: 5, district: -1 }] } });
  await b.playTurn(); await c.playTurn();
  assert.equal((await host.state()).meta.turn, t1 + 2);

  // chat: private and public
  await b.call('POST', `/api/games/${host.gameId}/chat`, { to: [2], text: 'psst' });
  await b.call('POST', `/api/games/${host.gameId}/chat`, { to: [], text: 'hello all' });
  const hostChat = (await host.state()).chat.map((m) => m.text);
  const cChat = (await c.state()).chat.map((m) => m.text);
  assert.deepEqual(hostChat, ['hello all']);
  assert.deepEqual(cChat, ['psst', 'hello all']);

  // caretaker: hand Cy to the AI; turns then need only host + Bea
  await host.call('POST', `/api/games/${host.gameId}/caretaker`, { seat: 2, on: true });
  await host.playTurn(); await b.playTurn();
  assert.equal((await host.state()).meta.turn, t1 + 3);
  await c.call('POST', `/api/games/${host.gameId}/caretaker`, { seat: 2, on: false }); // Cy takes it back

  // save & close, appears in My games, survives a server restart, resume
  await host.call('POST', `/api/games/${host.gameId}/pause`);
  const mine = (await b.call('GET', '/api/my-games')).games.find((g) => g.id === host.gameId);
  assert.equal(mine.status, 'paused');
  await stopServer(); await startServer();
  // a new token for the same browser identity (playerKey), no password needed
  const rejoin = await b.call('POST', `/api/games/${host.gameId}/join`, {});
  assert.equal(rejoin.seat, 1);
  b.token = rejoin.token;
  await host.call('POST', `/api/games/${host.gameId}/resume`);
  const resumed = await b.state();
  assert.equal(resumed.meta.status, 'playing');
  assert.equal(resumed.meta.turn, t1 + 3);

  // rollback (host only) and export
  const hist = (await host.state()).meta.history;
  assert.ok(hist.includes(t1 + 1));
  await assert.rejects(b.call('POST', `/api/games/${host.gameId}/rollback`, { turn: t1 + 1 }), (e) => e.status === 403);
  await host.call('POST', `/api/games/${host.gameId}/rollback`, { turn: t1 + 1 });
  assert.equal((await c.state()).meta.turn, t1 + 1);
  const exp = await host.call('GET', `/api/games/${host.gameId}/export`);
  assert.equal(exp.format, 'blacktide-save');

  // import the export as a new game; Bea picks up an open seat in it
  const imp = await host.call('POST', '/api/import', { file: exp, seat: 0 });
  const host2 = Object.assign(new Bot('Host'), { key: host.key, token: imp.token, seat: 0, gameId: imp.gameId });
  const b2 = Object.assign(new Bot('Bea2'), {});
  await host2.call('POST', `/api/games/${imp.gameId}/resume`);
  await b2.join(imp.gameId);
  assert.equal(b2.seat, 1);

  // play the original game to the end
  for (let i = 0; i < 40; i++) {
    const s = await host.state();
    if (s.meta.status === 'over') break;
    await Promise.all([host.playTurn(), b.playTurn(), c.playTurn()]);
  }
  const end = await host.state();
  assert.equal(end.meta.status, 'over');
  assert.ok(end.view.players.every((p) => 'stats' in p), 'final screen reveals everyone');
});

test('turn timer resolves without everyone', async () => {
  const host = new Bot('H'), b = new Bot('B');
  await host.create({ scenario: 'wealth', humanSeats: 2, turnTimer: 30 });
  await b.join(host.gameId);
  await host.call('POST', `/api/games/${host.gameId}/start`);
  const st = await host.state();
  assert.ok(st.meta.deadline > Date.now() + 25000 && st.meta.deadline <= Date.now() + 30000);
});

test('live events stream (SSE)', async () => {
  const host = new Bot('H'), b = new Bot('B');
  await host.create({ humanSeats: 2 });
  const ctrl = new AbortController();
  const r = await fetch(`${BASE}/api/games/${host.gameId}/events?token=${host.token}`, { signal: ctrl.signal });
  assert.equal(r.headers.get('content-type'), 'text/event-stream');
  const reader = r.body.getReader();
  let text = '';
  const until = async (pred) => { while (!pred(text)) { const { value } = await reader.read(); text += new TextDecoder().decode(value); } };
  await until((t) => t.includes('event: meta'));
  await b.join(host.gameId);
  await until((t) => (t.match(/event: meta/g) || []).length >= 3 && t.includes('"B"'));
  ctrl.abort();
});

test('portraits: players keep their pick, clashes fall back, AI bosses get robots', async () => {
  const a = new Bot('Ana'), b = new Bot('Bo'), c = new Bot('Cy');
  await a.call('POST', '/api/games', { playerName: a.name, face: 'mage', humanSeats: 3 }).then((r) => Object.assign(a, { gameId: r.gameId, token: r.token, seat: r.seat }));
  await b.call('POST', `/api/games/${a.gameId}/join`, { playerName: b.name, face: 'mage' }).then((r) => Object.assign(b, { gameId: a.gameId, token: r.token, seat: r.seat }));
  await c.call('POST', `/api/games/${a.gameId}/join`, { playerName: c.name, face: 'ai-chrome' }).then((r) => Object.assign(c, { gameId: a.gameId, token: r.token, seat: r.seat }));
  let meta = (await a.state()).meta;
  const faces = meta.seats.filter((s) => s.type === 'human').map((s) => s.face);
  assert.equal(faces[0], 'mage');
  assert.notEqual(faces[1], 'mage');                     // taken: falls back to a free portrait
  assert.ok(faces[2] && !faces[2].startsWith('ai-'));    // robots are AI-only
  assert.equal(new Set(faces).size, 3);
  await a.call('POST', `/api/games/${a.gameId}/start`, {});
  const view = (await a.state()).view;
  assert.deepEqual(view.players.slice(0, 3).map((p) => p.face), faces);
  assert.ok(view.players.slice(3).every((p) => p.face.startsWith('ai-')));
});
