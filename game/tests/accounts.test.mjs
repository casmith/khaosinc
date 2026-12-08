// Accounts end to end: starts the real server and drives it over HTTP like browsers would.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const PORT = 20000 + Math.floor(Math.random() * 20000);
const BASE = `http://127.0.0.1:${PORT}`;
let proc, dataDir;
const ADMIN = `adm${randomBytes(3).toString('hex')}`;

before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'kh-acct-'));
  // TRUST_PROXY so each test browser can come from its own address and per-IP limits stay real.
  proc = spawn(process.execPath, ['server/index.mjs'], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: dataDir, TRUST_PROXY: '1', ADMIN_USERS: `someone-else, ${ADMIN.toUpperCase()}` }, stdio: ['ignore', 'pipe', 'pipe'],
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

let n = 0;
const uniq = (p) => `${p}${Date.now().toString(36).slice(-4)}${n++}`;

// One browser: its own key and address. Seat tokens per game, like localStorage khaos-seats.
class Browser {
  constructor() { this.key = randomBytes(16).toString('hex'); this.ip = `10.${n % 250}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`; n++; this.tokens = {}; }
  async call(method, path, body, token) {
    const r = await fetch(BASE + '/api' + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Player-Key': this.key, 'X-Forwarded-For': this.ip, 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0', ...(token ? { 'X-Seat-Token': token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(data.error || r.status); e.status = r.status; throw e; }
    return data;
  }
  register(username, password = 'correct horse', email = `${username}@example.com`) { return this.call('POST', '/account/register', { username, email, password }); }
  login(login, password = 'correct horse') { return this.call('POST', '/account/login', { login, password }); }
  me() { return this.call('GET', '/account'); }
  async create(opts = {}) {
    const r = await this.call('POST', '/games', { playerName: 'Boss', scenario: 'territory', timeLimit: 26, humanSeats: 2, ...opts });
    this.tokens[r.gameId] = r.token; return r;
  }
  async join(id, name = 'Guest') { const r = await this.call('POST', `/games/${id}/join`, { playerName: name }); this.tokens[id] = r.token; return r; }
  state(id) { return this.call('GET', `/games/${id}/state`, undefined, this.tokens[id]); }
  host(id, action, body = {}) { return this.call('POST', `/games/${id}/${action}`, body, this.tokens[id]); }
  mine() { return this.call('GET', '/my-games').then((r) => r.games); }
}

test('register, then sign in on a second browser: games follow, both browsers stay seated', async () => {
  const a = new Browser(), user = uniq('vex');
  const g = await a.create({ name: 'Before signup' });
  const me = await a.register(user);
  assert.deepEqual(me, { signedIn: true, username: user, email: `${user}@example.com`, emailVerified: false, mail: 'log', id: me.id });
  assert.deepEqual((await a.mine()).map((x) => x.id), [g.gameId], 'anonymous game moved into the account');

  const b = new Browser();
  assert.deepEqual(await b.mine(), []);
  await b.login(user);
  assert.deepEqual((await b.mine()).map((x) => x.id), [g.gameId]);
  const r = await b.join(g.gameId);
  assert.equal(r.seat, 0, 'reclaims the same seat, not a new one');
  await a.state(g.gameId);   // a's token still works alongside b's
  await b.state(g.gameId);

  // signing in by email works too; a browser already signed in must sign out first
  const c = new Browser();
  await c.login(`${user.toUpperCase()}@EXAMPLE.COM`);
  assert.equal((await c.me()).username, user);
  await assert.rejects(c.login(user), (e) => e.status === 409);
});

test('validation and uniqueness', async () => {
  const a = new Browser(), user = uniq('kat');
  await assert.rejects(a.register('ab'), (e) => e.status === 400);
  await assert.rejects(a.register('bad name!'), (e) => e.status === 400);
  await assert.rejects(a.register(user, 'short'), (e) => e.status === 400 && /8 characters/.test(e.message));
  await assert.rejects(a.register(user, user), (e) => e.status === 400);
  await assert.rejects(a.register(user, 'correct horse', 'not-an-email'), (e) => e.status === 400);
  await a.register(user);
  const b = new Browser();
  await assert.rejects(b.register(user.toUpperCase(), 'correct horse', `${uniq('x')}@example.com`), (e) => e.status === 409 && /taken/.test(e.message));
  await assert.rejects(b.register(uniq('other'), 'correct horse', `${user}@EXAMPLE.com`), (e) => e.status === 409 && /email/.test(e.message));
  // the same answer for a wrong password and an unknown user
  const e1 = await b.login(user, 'wrong password').catch((e) => e);
  const e2 = await b.login(uniq('nobody'), 'wrong password').catch((e) => e);
  assert.equal(e1.status, 401); assert.equal(e2.status, 401); assert.equal(e1.message, e2.message);
});

test('seats show the username for accounts, nothing for guests and AI; renames show at once', async () => {
  const a = new Browser(), guest = new Browser(), user = uniq('neo');
  await a.register(user);
  const g = await a.create({ playerName: 'The Boss' });
  await guest.join(g.gameId, 'Drifter');
  let seats = (await a.state(g.gameId)).meta.seats;
  assert.equal(seats[0].name, 'The Boss'); assert.equal(seats[0].username, user);
  assert.equal(seats[1].name, 'Drifter'); assert.equal(seats[1].username, null);
  assert.ok(seats.filter((s) => s.type === 'ai').every((s) => s.username === null));
  assert.equal((await a.call('GET', '/games')).games.find((x) => x.id === g.gameId).hostUsername, user);

  const renamed = uniq('trin');
  await assert.rejects(a.call('POST', '/account/username', { password: 'nope nope', username: renamed }), (e) => e.status === 401);
  assert.equal((await a.call('POST', '/account/username', { password: 'correct horse', username: renamed })).username, renamed);
  seats = (await guest.state(g.gameId)).meta.seats;
  assert.equal(seats[0].username, renamed);

  // the old name is free straight away, and its new holder gets none of the old games
  const b = new Browser();
  await b.register(user, 'correct horse', `${uniq('new')}@example.com`);
  assert.deepEqual(await b.mine(), []);
  assert.equal((await guest.state(g.gameId)).meta.seats[0].username, renamed);
});

test('renames: 3 a day, failures and capitalisation-only changes do not count', async () => {
  const a = new Browser(), user = uniq('ren');
  await a.register(user);
  const rename = (username, password = 'correct horse') => a.call('POST', '/account/username', { password, username });
  await assert.rejects(rename(uniq('r'), 'wrong pass'), (e) => e.status === 401);
  const up = user.toUpperCase();
  assert.equal((await rename(up)).username, up, 'capitalisation-only change is allowed');
  await rename(uniq('r')); await rename(uniq('r'));
  await assert.rejects(rename(uniq('r')), (e) => e.status === 429);
});

test('password change and device management sign other browsers out', async () => {
  const a = new Browser(), b = new Browser(), c = new Browser(), user = uniq('dev');
  await a.register(user); await b.login(user); await c.login(user);
  const devices = (await a.call('GET', '/account/devices')).devices;
  assert.equal(devices.length, 3);
  assert.equal(devices.filter((d) => d.current).length, 1);
  assert.equal(devices[0].label, 'Firefox on Linux');

  const cId = (await c.call('GET', '/account/devices')).devices.find((d) => d.current).id;
  await a.call('POST', `/account/devices/${cId}/remove`);
  assert.equal((await c.me()).signedIn, false);

  await a.call('POST', '/account/password', { current: 'correct horse', next: 'battery staple' });
  assert.equal((await b.me()).signedIn, false, 'other browsers signed out');
  assert.equal((await a.me()).signedIn, true, 'this one stays');
  await assert.rejects(b.login(user), (e) => e.status === 401);
  await b.login(user, 'battery staple');
  await a.call('POST', '/account/logout-others');
  assert.equal((await b.me()).signedIn, false);
  await a.call('POST', '/account/logout');
  assert.equal((await a.me()).signedIn, false);
  assert.deepEqual(await a.mine(), [], 'a signed-out browser no longer sees the account’s games');
});

test('signing a browser out revokes its seat tokens, not other browsers’', async () => {
  const a = new Browser(), b = new Browser(), c = new Browser(), user = uniq('tok');
  await a.register(user);
  const g = await a.create();
  await b.login(user); await b.join(g.gameId);
  await c.login(user); await c.join(g.gameId);
  await b.call('POST', '/account/logout');
  await assert.rejects(b.state(g.gameId), (e) => e.status === 401, 'signed-out browser lost the seat');
  await a.state(g.gameId); await c.state(g.gameId);
  await a.call('POST', '/account/logout-others');
  await assert.rejects(c.state(g.gameId), (e) => e.status === 401);
  await a.state(g.gameId);
  await a.call('POST', '/account/password', { current: 'correct horse', next: 'battery staple' });
  await a.state(g.gameId);
  await a.call('POST', '/account/logout');
  await assert.rejects(a.state(g.gameId), (e) => e.status === 401, 'the creator’s own token is tied to its browser too');
  // signing back in gets the seat back
  await a.login(user, 'battery staple');
  assert.equal((await a.join(g.gameId)).seat, 0);
  await a.state(g.gameId);
});

test('a kick revokes the seat on every browser', async () => {
  const host = new Browser(), a = new Browser(), b = new Browser(), user = uniq('kick');
  const g = await host.create();
  await a.register(user); await a.join(g.gameId);
  await b.login(user); await b.join(g.gameId);
  await host.host(g.gameId, 'kick', { seat: 1 });
  await assert.rejects(a.state(g.gameId), (e) => e.status === 401);
  await assert.rejects(b.state(g.gameId), (e) => e.status === 401);
});

test('deleting an account releases its seats', async () => {
  const del = new Browser(), other = new Browser(), friend = new Browser(), user = uniq('gone');
  await del.register(user);
  await other.login(user);

  const hostedLobby = await del.create({ name: 'hosted lobby' });
  await friend.join(hostedLobby.gameId);
  const friendsLobby = await friend.create({ name: 'friends lobby' });
  await del.join(friendsLobby.gameId, 'Doomed');
  const running = await del.create({ name: 'running' });
  await friend.join(running.gameId);
  await del.host(running.gameId, 'start');
  const solo = await del.create({ name: 'nobody else' });

  await assert.rejects(del.call('POST', '/account/delete', { password: 'wrong pass' }), (e) => e.status === 401);
  await del.call('POST', '/account/delete', { password: 'correct horse' });

  assert.equal((await del.me()).signedIn, false);
  assert.equal((await other.me()).signedIn, false, 'every browser is signed out');
  await assert.rejects(del.call('GET', `/games/${hostedLobby.gameId}`), (e) => e.status === 404, 'a lobby they hosted is deleted');
  await assert.rejects(del.call('GET', `/games/${solo.gameId}`), (e) => e.status === 404, 'a game with no other human is deleted');

  const fl = (await friend.state(friendsLobby.gameId)).meta.seats;
  assert.ok(!fl[1].claimed && fl[1].name === null, 'their seat in someone else’s lobby is emptied');

  const run = (await friend.state(running.gameId)).meta;
  assert.equal(run.hostSeat, 1, 'host passes to the remaining human');
  assert.ok(run.seats[0].caretaker && run.seats[0].username === null && run.seats[0].name === 'Boss', 'AI takes the seat; boss name stays');
  await friend.host(running.gameId, 'pause');   // friend can use host tools now

  // the username can be registered again at once, and gets none of the old games
  const again = new Browser();
  await again.register(user, 'correct horse', `${uniq('re')}@example.com`);
  assert.deepEqual(await again.mine(), []);
});

test('admin: ADMIN_USERS sees /api/admin, nobody else does; admins cannot rename away; public lists are open', async () => {
  const admin = new Browser(), other = new Browser(), guest = new Browser();
  await admin.register(ADMIN);
  await other.register(uniq('plain'));
  assert.equal((await admin.me()).admin, true, 'matched without regard to case');
  assert.equal((await other.me()).admin, undefined);
  const d = await admin.call('GET', '/admin');
  const row = d.admin.accounts.find((x) => x.username === ADMIN);
  assert.equal(row.email, `${ADMIN}@example.com`);
  assert.ok(d.players && d.days.length === 30, 'with the public numbers too');
  await assert.rejects(other.call('GET', '/admin'), (e) => e.status === 403);
  await assert.rejects(guest.call('GET', '/admin'), (e) => e.status === 401);
  await assert.rejects(admin.call('POST', '/account/username', { password: 'correct horse', username: uniq('newname') }), (e) => e.status === 409 && /ADMIN_USERS/.test(e.message));
  await admin.call('POST', '/account/username', { password: 'correct horse', username: ADMIN.toUpperCase() });   // case only: fine

  const board = await guest.call('GET', '/players?sort=rate&q=zz%25');
  assert.equal(board.total, 0); assert.equal(board.sort, 'rate');
  const st = await guest.call('GET', '/stats');
  assert.ok(!JSON.stringify(st).includes('@example.com'), 'no emails in public statistics');
  const play = { kind: 'start', mode: 'solo', seed: 42, scenario: 'wealth', timeLimit: 26, difficulty: 1 };
  assert.equal((await guest.call('POST', '/plays', play)).ok, true);
  assert.equal((await guest.call('POST', '/plays', play)).ok, false, 'the same game counts once');
  assert.equal((await guest.call('GET', '/stats')).browser.started, st.browser.started + 1);
  for (const page of ['/players', '/stats/', '/admin']) {
    const r = await fetch(BASE + page);
    assert.equal(r.status, 200);
    assert.match(await r.text(), new RegExp(`<base href="${page.endsWith('/') ? '\\.\\./' : '\\./'}">`));
  }
});
