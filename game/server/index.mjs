// Khaos, Inc. server: static files + multiplayer API. No dependencies.
//   node server/index.mjs
// Env: PORT (8731), HOST (0.0.0.0), DATA_DIR (./data), MUSIC_DIR (./music), BASE_PATH (''), TRUST_PROXY (0),
//      PUBLIC_URL (for emailed links), SMTP_HOST / SMTP_PORT / SMTP_SECURE / SMTP_USER / SMTP_PASS / MAIL_FROM,
//      ADMIN_USERS (comma-separated usernames who can see /admin)
import { createServer } from 'node:http';
import { createReadStream, statSync, existsSync, realpathSync, readFileSync } from 'node:fs';
import { join, resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';
import { Rooms, HttpError, sha256, send } from './rooms.mjs';
import { Accounts } from './accounts.mjs';
import { createMailer } from './mail.mjs';
import { Saves } from './saves.mjs';
import { Results } from './results.mjs';
import { buildProfile, achievementList } from './profile.mjs';
import { Stats } from './stats.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = +(process.env.PORT || 8731);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = resolve(process.env.DATA_DIR || join(ROOT, 'data'));
const MUSIC_DIR = resolve(process.env.MUSIC_DIR || join(ROOT, 'music'));
const BASE_PATH = (process.env.BASE_PATH || '').replace(/\/+$/, '');
const TRUST_PROXY = /^(1|true|yes)$/i.test(process.env.TRUST_PROXY || '');
const MAX_BODY = 512 * 1024;
// Saved games carry their order log (about 1 KB a week, more with big crew rosters).
const MAX_SAVE_BODY = 2 * 1024 * 1024;

const log = (...a) => console.log(new Date().toISOString(), ...a);
const store = openStore(DATA_DIR);
const rooms = new Rooms(store, log);
// Emailed links are built from PUBLIC_URL, never from the request's Host header (which a client can forge).
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://localhost:${PORT}${BASE_PATH}`).replace(/\/+$/, '');
const mailer = createMailer(process.env, log);
if (mailer.mode === 'smtp' && !process.env.PUBLIC_URL) log('warning: SMTP is set up but PUBLIC_URL is not; emailed links will point at', PUBLIC_URL);
if (mailer.mode === 'log') log('email not set up (SMTP_HOST and MAIL_FROM): account emails (verification, password reset) are written to this log instead of sent');
const ADMIN_USERS = new Set(String(process.env.ADMIN_USERS || '').split(',').map((u) => u.trim().toLowerCase()).filter(Boolean));
const accounts = new Accounts(store, rooms, log, { mailer, publicUrl: PUBLIC_URL, admins: ADMIN_USERS });
const saves = new Saves(store);
accounts.saves = saves;   // account deletion removes them
const results = new Results(store, log, { accountOf: accounts.accountIdOf });
rooms.results = results;
results.drain();          // replays left waiting by a restart
results.awardAll();       // achievements: the list or thresholds may have changed
const stats = new Stats(store);
setInterval(() => { accounts.pruneTokens(); saves.prune(); }, 86400e3).unref();

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
  '.wav': 'audio/wav', '.flac': 'audio/flac', '.md': 'text/plain; charset=utf-8',
};

// ---------- rate limiting (token buckets, in memory) ----------
const buckets = new Map();
// `peek` checks without spending, for limits that only count successes.
function allow(key, perMinute, burst = perMinute, peek = false) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b) { b = { tokens: burst, at: now }; buckets.set(key, b); }
  b.tokens = Math.min(burst, b.tokens + ((now - b.at) / 60000) * perMinute);
  b.at = now;
  if (b.tokens < 1) return false;
  if (!peek) b.tokens -= 1;
  return true;
}
setInterval(() => { const cut = Date.now() - 10 * 60000; for (const [k, b] of buckets) if (b.at < cut) buckets.delete(k); }, 60000).unref();

const clientIp = (req) => (TRUST_PROXY && (req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()))
  || req.socket.remoteAddress;

// ---------- helpers ----------
function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function readBody(req, max = MAX_BODY) {
  return new Promise((ok, fail) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > max) { fail(new HttpError(413, 'Request too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return ok({});
      try { ok(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { fail(new HttpError(400, 'Invalid JSON')); }
    });
    req.on('error', fail);
  });
}

function playerKeyHash(req) {
  const k = String(req.headers['x-player-key'] || '');
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(k)) throw new HttpError(400, 'Missing player key');
  return sha256(k);
}
// Who owns seats for this request: the account if this browser is signed in, else the browser.
const ownerOf = (req) => accounts.ownerOf(playerKeyHash(req));
const seatToken = (req, url) => String(req.headers['x-seat-token'] || url.searchParams.get('token') || '');

// ---------- static files (with Range support for audio seeking) ----------
function serveFile(req, res, file) {
  let st;
  try { st = statSync(file); } catch { return json(res, 404, { error: 'Not found' }); }
  if (st.isDirectory()) return json(res, 404, { error: 'Not found' });
  const type = MIME[extname(file).toLowerCase()] || 'application/octet-stream';
  // no-referrer: password reset and verification links carry their token in the page URL.
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Last-Modified': st.mtime.toUTCString(), 'Cache-Control': 'no-cache', 'Referrer-Policy': 'no-referrer' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range && (range[1] || range[2])) {
    let start = range[1] ? +range[1] : st.size - +range[2];
    let end = range[1] && range[2] ? +range[2] : st.size - 1;
    if (start < 0) start = 0;
    if (start >= st.size || end < start) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
    end = Math.min(end, st.size - 1);
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
    if (req.method === 'HEAD') return res.end();
    return createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'Content-Length': st.size });
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).pipe(res);
}

function serveProfilePage(req, res, base) {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8').replace('<head>', `<head>\n  <base href="${base}">`);
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'Referrer-Policy': 'no-referrer', 'Content-Length': Buffer.byteLength(html) });
  res.end(req.method === 'HEAD' ? undefined : html);
}

// Only these trees are public; server code, data and tests are not.
function staticPath(pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return null; }
  if (rel === '/' || rel === '') return join(ROOT, 'index.html');
  if (rel === '/music/playlist.json' || rel.startsWith('/music/')) {
    const f = resolve(MUSIC_DIR, '.' + rel.slice('/music'.length));
    return f.startsWith(MUSIC_DIR + sep) ? f : null;
  }
  if (rel === '/index.html' || rel.startsWith('/src/')) {
    const f = resolve(ROOT, '.' + rel);
    let real;
    try { real = realpathSync(f); } catch { return f; }
    return real.startsWith(join(ROOT, 'src') + sep) || real === join(ROOT, 'index.html') ? real : null;
  }
  return null;
}

// ---------- API ----------
async function api(req, res, url) {
  const ip = clientIp(req);
  const path = url.pathname.slice('/api'.length);
  const method = req.method;
  // Generous per-IP cap (several players may share one home IP); finer limits per action below.
  if (method !== 'GET' && !allow(`post:${ip}`, 1200, 300)) throw new HttpError(429, 'Slow down');
  const body = method === 'POST' || method === 'PUT' ? await readBody(req, path.startsWith('/saves/') ? MAX_SAVE_BODY : MAX_BODY) : {};

  // Lobby
  if (method === 'GET' && path === '/games') return json(res, 200, { games: rooms.openGames() });
  if (method === 'GET' && path === '/my-games') return json(res, 200, { games: rooms.myGames(ownerOf(req)) });
  if (method === 'POST' && path === '/games') {
    if (!allow(`create:${ip}`, 10, 5)) throw new HttpError(429, 'Too many new games');
    const { room, seat, token } = rooms.create(body, ownerOf(req), playerKeyHash(req));
    return json(res, 200, { gameId: room.id, code: room.row.code, seat, token });
  }
  if (method === 'POST' && path === '/import') {
    if (!allow(`create:${ip}`, 10, 5)) throw new HttpError(429, 'Too many new games');
    const { room, seat, token } = rooms.import(body.file, body, ownerOf(req), playerKeyHash(req));
    return json(res, 200, { gameId: room.id, code: room.row.code, seat, token });
  }
  if (path.startsWith('/account')) return account(req, res, path, method, body, ip);
  if (path === '/saves' || path.startsWith('/saves/')) return savesApi(req, res, path, method, body);
  let m0;
  if (method === 'GET' && (m0 = /^\/profile\/([^/]{1,40})$/.exec(path))) {
    if (!allow(`profile:${ip}`, 120, 60)) throw new HttpError(429, 'Slow down');
    let name; try { name = decodeURIComponent(m0[1]); } catch { throw new HttpError(400, 'Bad username'); }
    const acct = store.s.accountByUsername.get(name);
    if (!acct) throw new HttpError(404, 'No player with that name');
    const offset = Math.max(0, Math.min(10000, parseInt(url.searchParams.get('offset'), 10) || 0));
    const usernameOf = (id) => store.s.accountById.get(id)?.username ?? null;
    const rows = results.forAccount(acct.id);
    // the achievement list only comes with the first page
    const achievements = offset ? null
      : achievementList(rows, store.s.accountAchievements.all(acct.id), store.s.achievementCounts.all(), store.s.countPlayers.get().n);
    return json(res, 200, buildProfile(acct, rows, usernameOf, { offset, achievements }));
  }
  // Player list, leaderboard and statistics (public); the admin view (ADMIN_USERS only).
  if (method === 'GET' && path === '/players') {
    if (!allow(`board:${ip}`, 120, 60)) throw new HttpError(429, 'Slow down');
    const offset = Math.max(0, Math.min(100000, parseInt(url.searchParams.get('offset'), 10) || 0));
    return json(res, 200, stats.leaderboard({ sort: url.searchParams.get('sort') || 'wins', q: url.searchParams.get('q') || '', offset }));
  }
  if (method === 'GET' && path === '/stats') {
    if (!allow(`board:${ip}`, 120, 60)) throw new HttpError(429, 'Slow down');
    return json(res, 200, stats.publicStats());
  }
  if (method === 'POST' && path === '/plays') {
    if (!allow(`plays:${ip}`, 30, 30)) return json(res, 200, { ok: false });   // counting is best-effort
    return json(res, 200, { ok: stats.recordPlay(body) });
  }
  if (method === 'GET' && path === '/admin') {
    const a = accounts.requireAccount(playerKeyHash(req));
    if (!accounts.isAdmin(a)) throw new HttpError(403, 'Admins only');
    return json(res, 200, { ...stats.publicStats(), admin: stats.adminStats({ rooms, mail: mailer.mode }) });
  }
  if (method === 'GET' && (m0 = /^\/results\/mp\/([A-Za-z0-9_-]{6,20})$/.exec(path))) {
    const a = accounts.requireAccount(playerKeyHash(req));
    return json(res, 200, results.multiStatus(a.id, m0[1]));
  }
  if (method === 'GET' && (m0 = /^\/results\/solo\/([A-Za-z0-9_-]{8,32})$/.exec(path))) {
    const a = accounts.requireAccount(playerKeyHash(req));
    return json(res, 200, results.soloStatus(a.id, m0[1]));
  }
  let m;
  if (method === 'GET' && (m = /^\/code\/([A-Za-z0-9-]{4,16})$/.exec(path))) {
    const room = rooms.byCode(m[1]);
    return json(res, 200, { gameId: room.id, summary: room.summary() });
  }

  m = /^\/games\/([A-Za-z0-9_-]{6,20})(\/[a-z-]+)?$/.exec(path);
  if (!m) throw new HttpError(404, 'Unknown endpoint');
  const room = rooms.get(m[1]);
  const action = m[2] || '';
  const tok = seatToken(req, url);

  if (method === 'GET' && action === '') return json(res, 200, { summary: room.summary() });
  if (method === 'POST' && action === '/join') {
    if (!allow(`join:${ip}:${room.id}`, 6, 6)) throw new HttpError(429, 'Too many attempts; wait a minute');
    return json(res, 200, room.join(body, ownerOf(req), playerKeyHash(req)));
  }
  if (method === 'GET' && action === '/state') return json(res, 200, room.stateFor(room.requireSeat(tok)));
  if (method === 'GET' && action === '/events') {
    const seat = room.requireSeat(tok);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    room.addListener(seat, res, sha256(tok));
    send(res, 'meta', room.meta(seat));
    return;
  }
  if (method === 'GET' && action === '/export') {
    room.requireHost(tok);
    const body = JSON.stringify(room.exportGame());
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Content-Disposition': `attachment; filename="khaos-inc-${room.row.code}-t${room.game?.turn ?? 0}.json"` });
    return res.end(body);
  }

  const seat = room.requireSeat(tok);
  const ok = (extra = {}) => json(res, 200, { ok: true, ...extra });
  switch (`${method} ${action}`) {
    case 'POST /draft':
      if (!allow(`draft:${room.id}:${seat}`, 120, 30)) throw new HttpError(429, 'Slow down');
      room.draft(seat, body.orders, false); return ok();
    case 'POST /done': room.draft(seat, body.orders, true); return ok();
    case 'POST /chat':
      if (!allow(`chat:${ip}`, 30, 10)) throw new HttpError(429, 'Slow down');
      room.chat(seat, body.to, body.text); return ok();
    case 'POST /leave': room.leave(seat); return ok();
    case 'POST /caretaker':
      // Players may take their own seat back; the host may hand any seat to the AI.
      if (body.seat !== seat && seat !== room.hostSeat) throw new HttpError(403, 'Only the host can do that');
      room.setCaretaker(+body.seat, !!body.on); return ok();
  }
  room.requireHost(tok);
  switch (`${method} ${action}`) {
    case 'POST /start': room.start(); return ok();
    case 'POST /seat': room.setSeatType(+body.seat, body.type); return ok();
    case 'POST /kick': room.kick(+body.seat); return ok();
    case 'POST /pause': room.pause(); return ok();
    case 'POST /resume': room.resume(); return ok();
    case 'POST /rollback': room.rollback(+body.turn); return ok();
    case 'POST /delete':
      if (room.status === 'playing') throw new HttpError(403, 'Pause the game first');
      rooms.remove(room.id); return ok();
  }
  throw new HttpError(404, 'Unknown endpoint');
}

// ---------- accounts ----------
async function account(req, res, path, method, body, ip) {
  const key = playerKeyHash(req);
  const ua = String(req.headers['user-agent'] || '');
  const ok = (extra = {}) => json(res, 200, { ok: true, ...extra });
  const limit = (k, perMinute, burst, msg = 'Too many attempts; wait a little') => { if (!allow(k, perMinute, burst)) throw new HttpError(429, msg); };
  let m;
  if (method === 'GET' && path === '/account') return json(res, 200, accounts.me(key));
  if (method === 'GET' && path === '/account/devices') return json(res, 200, { devices: accounts.devices(key) });
  if (method !== 'POST') throw new HttpError(404, 'Unknown endpoint');
  switch (path) {
    case '/account/register':
    { // Only accounts actually created count towards the 5 an hour per address.
      if (!allow(`register:${ip}`, 5 / 60, 5, true)) throw new HttpError(429, 'Too many new accounts from here; try again later');
      const out = await accounts.register(key, body, ua);
      allow(`register:${ip}`, 5 / 60, 5);
      return json(res, 200, out);
    }
    case '/account/login':
      limit(`login:${ip}`, 10, 10);
      limit(`login-name:${String(body.login ?? '').trim().toLowerCase()}`, 5, 5);
      return json(res, 200, await accounts.login(key, body, ua));
    case '/account/logout': accounts.logout(key); return ok();
    case '/account/logout-others': accounts.logoutOthers(key); return ok();
    case '/account/password':
      limit(`pw:${ip}`, 10, 10);
      await accounts.changePassword(key, body); return ok();
    case '/account/username': {
      limit(`pw:${ip}`, 10, 10);
      const a = accounts.requireAccount(key);
      // Only renames that go through count towards the 3 a day.
      if (!allow(`rename:${a.id}`, 3 / 1440, 3, true)) throw new HttpError(429, 'You can rename at most 3 times a day');
      const before = a.username, out = await accounts.rename(key, body);
      if (out.username !== before) allow(`rename:${a.id}`, 3 / 1440, 3);
      return json(res, 200, out);
    }
    case '/account/resend-verify': {
      const a = accounts.requireAccount(key);
      limit(`verify-mail:${a.id}`, 3 / 60, 3, 'We just sent one; check your inbox (and spam) first');
      accounts.resendVerify(key); return ok();
    }
    case '/account/email': {
      limit(`pw:${ip}`, 10, 10);
      const a = accounts.requireAccount(key);
      limit(`verify-mail:${a.id}`, 3 / 60, 3, 'Too many emails sent; try again later');
      await accounts.changeEmail(key, body); return ok();
    }
    case '/account/verify':
      limit(`token:${ip}`, 10, 10);
      return json(res, 200, { ok: true, ...accounts.verify(body) });
    case '/account/forgot':
      // The same answer either way; limits per address and per email stop it being used to spam.
      limit(`forgot:${ip}`, 5 / 60, 5, 'Too many reset requests; try again later');
      limit(`forgot-mail:${String(body.email ?? '').trim().toLowerCase()}`, 3 / 60, 3, 'Too many reset requests; try again later');
      accounts.forgot(body); return ok();
    case '/account/reset':
      limit(`token:${ip}`, 10, 10);
      return json(res, 200, await accounts.reset(key, body, ua));
    case '/account/delete':
      limit(`pw:${ip}`, 10, 10);
      await accounts.deleteAccount(key, body); return ok();
  }
  if ((m = /^\/account\/devices\/([0-9a-f]{16})\/remove$/.exec(path))) { accounts.removeDevice(key, m[1]); return ok(); }
  throw new HttpError(404, 'Unknown endpoint');
}

// ---------- saved games (signed-in players only) ----------
function savesApi(req, res, path, method, body) {
  const key = playerKeyHash(req);
  const a = accounts.requireAccount(key);
  const owner = a.owner_hash;
  if (method === 'GET' && path === '/saves') return json(res, 200, saves.list(owner));
  const m = /^\/saves\/([^/]+)$/.exec(path);
  if (!m) throw new HttpError(404, 'Unknown endpoint');
  // The burst covers moving a whole browser's saves (up to the 100-save limit) in one go.
  if (method !== 'GET' && !allow(`saves:${a.id}`, 240, 150)) throw new HttpError(429, 'Slow down');
  if (method === 'GET') return json(res, 200, saves.get(owner, m[1]));
  if (method === 'PUT') {
    const out = saves.put(owner, m[1], body);
    results.submitSolo(a.id, m[1], body.state);   // finished games go to the profile once replayed
    return json(res, 200, out);
  }
  if (method === 'DELETE') return json(res, 200, saves.remove(owner, m[1]));
  throw new HttpError(404, 'Unknown endpoint');
}

// ---------- server ----------
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (BASE_PATH) {
    if (url.pathname === BASE_PATH) { res.writeHead(301, { Location: BASE_PATH + '/' }); return res.end(); }
    if (!url.pathname.startsWith(BASE_PATH + '/')) return json(res, 404, { error: 'Not found' });
    url.pathname = url.pathname.slice(BASE_PATH.length);
  }
  try {
    if (url.pathname === '/healthz') return json(res, 200, { ok: true });
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' });
    // Profile pages are the app's own page, with a <base> so its relative links still reach the root.
    if (/^\/u\/[^/]+\/?$/.test(url.pathname)) return serveProfilePage(req, res, url.pathname.endsWith('/') ? '../../' : '../');
    if (/^\/(players|stats|admin)\/?$/.test(url.pathname)) return serveProfilePage(req, res, url.pathname.endsWith('/') ? '../' : './');
    const file = staticPath(url.pathname);
    if (!file) return json(res, 404, { error: 'Not found' });
    return serveFile(req, res, file);
  } catch (e) {
    if (e instanceof HttpError) return json(res, e.status, { error: e.message, ...(e.extra || {}) });
    log('error', req.method, url.pathname, e);
    if (!res.headersSent) json(res, 500, { error: 'Server error' });
    else res.end();
  }
});

// SSE heartbeat: keeps proxies (Cloudflare drops idle streams at ~100s) from closing connections.
setInterval(() => {
  for (const room of rooms.rooms.values()) for (const l of room.listeners) l.res.write(': ping\n\n');
}, 20000).unref();

server.listen(PORT, HOST, () => log(`Khaos, Inc. listening on http://${HOST}:${PORT}${BASE_PATH}/  data=${DATA_DIR}  music=${existsSync(MUSIC_DIR) ? MUSIC_DIR : '(none)'}`));

function shutdown(sig) {
  log(`${sig}: shutting down`);
  rooms.shutdown();
  server.close(() => { store.close(); process.exit(0); });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
