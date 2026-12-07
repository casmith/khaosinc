// Email flows end to end: the real server sends through a fake SMTP server, and the tests follow
// the links in the emails like a player would.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fakeSmtp } from './fake-smtp.mjs';

const PORT = 20000 + Math.floor(Math.random() * 20000);
const BASE = `http://127.0.0.1:${PORT}`;
const PUBLIC_URL = 'https://khaos.example.test/play';
let proc, dataDir, smtp;

before(async () => {
  smtp = await fakeSmtp();
  dataDir = mkdtempSync(join(tmpdir(), 'kh-mail-'));
  proc = spawn(process.execPath, ['server/index.mjs'], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: dataDir, TRUST_PROXY: '1', PUBLIC_URL,
      SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.port), SMTP_SECURE: 'none', SMTP_USER: 'mailer', SMTP_PASS: 'secret', MAIL_FROM: 'Khaos, Inc. <noreply@khaos.example.test>' },
    stdio: ['ignore', 'pipe', 'pipe'],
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
  await smtp.close();
  rmSync(dataDir, { recursive: true, force: true });
});

let n = 0;
const uniq = (p) => `${p}${Date.now().toString(36).slice(-4)}${n++}`;
class Browser {
  constructor() { this.key = randomBytes(16).toString('hex'); this.ip = `10.9.${n++ % 250}.${Math.floor(Math.random() * 250)}`; this.tokens = {}; }
  async call(method, path, body, token) {
    const r = await fetch(BASE + '/api' + path, {
      method, headers: { 'Content-Type': 'application/json', 'X-Player-Key': this.key, 'X-Forwarded-For': this.ip, ...(token ? { 'X-Seat-Token': token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(data.error || r.status); e.status = r.status; throw e; }
    return data;
  }
  me() { return this.call('GET', '/account'); }
}

// Every email sent to `to` from now on.
const inbox = (to) => smtp.messages.filter((m) => m.to === to);
async function nextMail(to, before) {
  const end = Date.now() + 3000;
  while (inbox(to).length <= before) { if (Date.now() > end) throw new Error(`no email for ${to}`); await new Promise((r) => setTimeout(r, 20)); }
  return inbox(to)[before];
}
const linkToken = (m, param) => {
  const match = new RegExp(`${PUBLIC_URL.replace(/[.?]/g, '\\$&')}/\\?${param}=([A-Za-z0-9_-]+)`).exec(m.text);
  assert.ok(match, `email has a ${param} link built from PUBLIC_URL:\n${m.text}`);
  return match[1];
};
async function register(b, user, email = `${user}@example.test`) {
  const before = inbox(email).length;
  await b.call('POST', '/account/register', { username: user, email, password: 'correct horse' });
  return nextMail(email, before);
}

test('registering sends a verification email; the link confirms once', async () => {
  const b = new Browser(), user = uniq('ver');
  const m = await register(b, user);
  assert.equal(m.subject, 'Confirm your email for Khaos, Inc.');
  assert.equal(m.from, 'noreply@khaos.example.test');
  assert.deepEqual(m.auth, { user: 'mailer', pass: 'secret', mech: 'PLAIN' });
  assert.match(m.text, new RegExp(`Hi ${user}`));
  assert.equal((await b.me()).mail, 'smtp');
  assert.equal((await b.me()).emailVerified, false);
  const t = linkToken(m, 'verify');
  // the link works from any browser, signed in or not
  await new Browser().call('POST', '/account/verify', { token: t });
  assert.equal((await b.me()).emailVerified, true);
  await assert.rejects(b.call('POST', '/account/verify', { token: t }), (e) => e.status === 400);
  await assert.rejects(b.call('POST', '/account/verify', { token: 'made-up' }), (e) => e.status === 400);
});

test('resending verification replaces the old link', async () => {
  const b = new Browser(), user = uniq('res'), email = `${user}@example.test`;
  const first = await register(b, user);
  const before = inbox(email).length;
  await b.call('POST', '/account/resend-verify');
  const second = await nextMail(email, before);
  await assert.rejects(b.call('POST', '/account/verify', { token: linkToken(first, 'verify') }), (e) => e.status === 400);
  await b.call('POST', '/account/verify', { token: linkToken(second, 'verify') });
  assert.equal((await b.me()).emailVerified, true);
});

test('changing email waits for the new address to confirm, then tells the old one', async () => {
  const b = new Browser(), user = uniq('chg'), oldMail = `${user}@example.test`, newMail = `${user}-new@example.test`;
  await register(b, user);
  await assert.rejects(b.call('POST', '/account/email', { password: 'wrong pass', email: newMail }), (e) => e.status === 401);
  const before = inbox(newMail).length;
  await b.call('POST', '/account/email', { password: 'correct horse', email: newMail });
  const m = await nextMail(newMail, before);
  assert.equal(m.subject, 'Confirm your new email for Khaos, Inc.');
  assert.equal((await b.me()).email, oldMail, 'unchanged until confirmed');
  const oldBefore = inbox(oldMail).length;
  await b.call('POST', '/account/verify', { token: linkToken(m, 'verify') });
  const me = await b.me();
  assert.equal(me.email, newMail); assert.equal(me.emailVerified, true);
  const notice = await nextMail(oldMail, oldBefore);
  assert.equal(notice.subject, 'Your Khaos, Inc. email was changed');
  assert.match(notice.text, new RegExp(newMail));
  // an address another account uses can't be taken
  const other = new Browser(), otherUser = uniq('oth');
  await register(other, otherUser);
  await assert.rejects(b.call('POST', '/account/email', { password: 'correct horse', email: `${otherUser}@example.test` }), (e) => e.status === 409);
});

test('forgot password: same answer for unknown addresses; the newest link resets once and signs everyone out', async () => {
  const a = new Browser(), b = new Browser(), user = uniq('fgt'), email = `${user}@example.test`;
  await register(a, user);
  const game = await a.call('POST', '/games', { playerName: 'Vex', humanSeats: 2 });
  await b.call('POST', '/account/login', { login: user, password: 'correct horse' });
  const bSeat = await b.call('POST', `/games/${game.gameId}/join`, {});

  const stranger = new Browser();
  const before = smtp.messages.length;
  assert.deepEqual(await stranger.call('POST', '/account/forgot', { email: `${uniq('nobody')}@example.test` }), { ok: true });
  assert.deepEqual(await stranger.call('POST', '/account/forgot', { email: 'not an email' }), { ok: true });

  const n0 = inbox(email).length;
  assert.deepEqual(await stranger.call('POST', '/account/forgot', { email: email.toUpperCase() }), { ok: true });
  const first = await nextMail(email, n0);
  await stranger.call('POST', '/account/forgot', { email });
  const second = await nextMail(email, n0 + 1);
  assert.equal(second.subject, 'Reset your Khaos, Inc. password');
  assert.equal(smtp.messages.length - before, 2, 'nothing was sent for the unknown addresses');

  await assert.rejects(stranger.call('POST', '/account/reset', { token: linkToken(first, 'reset'), password: 'battery staple' }), (e) => e.status === 400, 'a newer link replaces older ones');
  await assert.rejects(stranger.call('POST', '/account/reset', { token: linkToken(second, 'reset'), password: 'short' }), (e) => e.status === 400);
  const me = await stranger.call('POST', '/account/reset', { token: linkToken(second, 'reset'), password: 'battery staple' });
  assert.equal(me.signedIn, true); assert.equal(me.username, user, 'the browser that reset is signed in');
  await assert.rejects(stranger.call('POST', '/account/reset', { token: linkToken(second, 'reset'), password: 'another one' }), (e) => e.status === 400, 'links work once');

  assert.equal((await a.me()).signedIn, false, 'every other browser is signed out');
  assert.equal((await b.me()).signedIn, false);
  await assert.rejects(b.call('GET', `/games/${game.gameId}/state`, undefined, bSeat.token), (e) => e.status === 401, 'and loses its seat tokens');
  await assert.rejects(a.call('POST', '/account/login', { login: user, password: 'correct horse' }), (e) => e.status === 401);
  await a.call('POST', '/account/login', { login: user, password: 'battery staple' });
  assert.equal((await stranger.call('GET', '/my-games')).games[0].id, game.gameId, 'the account’s games are there');
});

test('expired links are refused', async () => {
  const b = new Browser(), user = uniq('exp'), email = `${user}@example.test`;
  const verifyMail = await register(b, user);
  const n0 = inbox(email).length;
  await new Browser().call('POST', '/account/forgot', { email });
  const resetMail = await nextMail(email, n0);
  // Age every token past its expiry, straight in the database (the server only reads it per request).
  const db = new DatabaseSync(join(dataDir, 'khaos.db'));
  db.prepare('UPDATE auth_tokens SET expires_at = ?').run(Date.now() - 1000);
  db.close();
  await assert.rejects(b.call('POST', '/account/reset', { token: linkToken(resetMail, 'reset'), password: 'battery staple' }), (e) => e.status === 400 && /expired/.test(e.message));
  await assert.rejects(b.call('POST', '/account/verify', { token: linkToken(verifyMail, 'verify') }), (e) => e.status === 400 && /expired/.test(e.message));
});

test('forgot password is rate limited per address', async () => {
  const b = new Browser(), user = uniq('lim'), email = `${user}@example.test`;
  await register(b, user);
  for (let i = 0; i < 3; i++) await new Browser().call('POST', '/account/forgot', { email });
  await assert.rejects(new Browser().call('POST', '/account/forgot', { email }), (e) => e.status === 429);
});

test('deleting an account sends a notice', async () => {
  const b = new Browser(), user = uniq('del'), email = `${user}@example.test`;
  await register(b, user);
  const before = inbox(email).length;
  await b.call('POST', '/account/delete', { password: 'correct horse' });
  const m = await nextMail(email, before);
  assert.equal(m.subject, 'Your Khaos, Inc. account was deleted');
});

test('pages are served with no referrer, so tokens in the address bar never leak', async () => {
  assert.equal((await fetch(`${BASE}/?reset=abc`)).headers.get('referrer-policy'), 'no-referrer');
});
