// Accounts: username + password, attached to browser keys ("devices"). No dependencies.
//
// Everything the server keeps per player is keyed by an owner hash. An anonymous browser's owner
// is sha256(its key); a browser signed in to an account uses the account's owner_hash (random,
// never sent to a client). Signing in moves the browser's anonymous seats to the account.
import { randomBytes, createHash, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError } from './rooms.mjs';

const scrypt = promisify(scryptCb);
const bad = (msg) => new HttpError(400, msg);

// Async so a login never stalls the live game streams. Same format as game passwords.
async function hashPassword(pw) {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${(await scrypt(String(pw), salt, 32)).toString('hex')}`;
}
async function checkPassword(pw, stored) {
  const [, salt, hex] = String(stored).split('$');
  const want = Buffer.from(hex || '', 'hex');
  const got = await scrypt(String(pw), salt || '', 32);
  return want.length === got.length && timingSafeEqual(want, got);
}

export const USERNAME_RE = /^[A-Za-z0-9_-]{3,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function cleanUsername(u) {
  const name = String(u ?? '').trim();
  if (!USERNAME_RE.test(name)) throw bad('Usernames are 3–20 letters, digits, - or _');
  // Shown for players without an account and for deleted ones; nobody may look like either.
  if (['guest', 'deleted'].includes(name.toLowerCase())) throw bad('That username is reserved');
  return name;
}
export function cleanEmail(e) {
  const email = String(e ?? '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) throw bad('That email address doesn’t look right');
  return email;
}
function checkNewPassword(pw, username, email) {
  const p = String(pw ?? '');
  if (p.length < 8) throw bad('Passwords need at least 8 characters');
  if (p.length > 200) throw bad('Passwords can be at most 200 characters');
  const low = p.toLowerCase();
  if (low === String(username).toLowerCase() || low === String(email).toLowerCase()) throw bad('Your password can’t be your username or email');
  return p;
}

// "Firefox on Linux", from the User-Agent; only for the devices list.
export function deviceLabel(ua = '') {
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${b} on ${os}` : b;
}

const deviceId = (keyHash) => keyHash.slice(0, 16);
const sha256 = (s) => createHash('sha256').update(String(s)).digest('hex');
export const RESET_TTL = 3600e3;          // 1 hour
export const VERIFY_TTL = 7 * 86400e3;    // 7 days

export class Accounts {
  // mailer: { mode, send({ to, subject, text }) } from mail.mjs; publicUrl: base for emailed links.
  constructor(store, rooms, log = () => {}, { mailer = null, publicUrl = 'http://localhost:8731', admins = new Set() } = {}) {
    this.mailer = mailer;
    this.admins = admins;   // lower-cased usernames (ADMIN_USERS)
    this.publicUrl = publicUrl.replace(/\/+$/, '');
    this.store = store;
    this.s = store.s;
    this.rooms = rooms;
    this.log = log;
    this.seen = new Map();   // key hash -> last time devices.last_seen was written
    this.accountIdOf = (owner) => (owner.startsWith('acct:') ? this.s.accountByOwner.get(owner)?.id ?? null : null);
    rooms.usernameOf = (owner) => (owner.startsWith('acct:') ? this.s.accountByOwner.get(owner)?.username ?? null : null);
    // Compared against when the login name is unknown, so both cases take the same time.
    this.dummy = hashPassword(randomBytes(16).toString('hex'));
  }

  accountFor(keyHash) { return this.s.accountForDevice.get(keyHash) || null; }

  ownerOf(keyHash) {
    const a = this.accountFor(keyHash);
    if (!a) return keyHash;
    const now = Date.now();
    if (now - (this.seen.get(keyHash) || 0) > 3600e3) { this.seen.set(keyHash, now); this.s.touchDevice.run(now, keyHash); }
    return a.owner_hash;
  }

  requireAccount(keyHash) {
    const a = this.accountFor(keyHash);
    if (!a) throw new HttpError(401, 'You’re not signed in');
    return a;
  }

  me(keyHash) {
    const a = this.accountFor(keyHash);
    const mail = this.mailer?.mode || 'off';
    // id is not secret: browsers tag saves with it so they only sync to the account that made them.
    return a ? { signedIn: true, id: a.id, username: a.username, email: a.email, emailVerified: !!a.email_verified, mail, ...(this.isAdmin(a) ? { admin: true } : {}) } : { signedIn: false, mail };
  }
  isAdmin(a) { return !!a && this.admins.has(a.username.toLowerCase()); }

  // ---- email ----
  // Sent after the response, so a slow mail server never slows a request or hints whether an
  // account exists. The mailer logs failures itself.
  mail(to, subject, text) {
    if (!this.mailer) return;
    setImmediate(() => this.mailer.send({ to, subject, text }).catch(() => {}));
  }
  newAuthToken(accountId, purpose, email, ttl) {
    const t = randomBytes(32).toString('base64url');
    this.s.insertAuthToken.run(sha256(t), accountId, purpose, email, Date.now() + ttl);
    return t;
  }
  link(param, token) { return `${this.publicUrl}/?${param}=${encodeURIComponent(token)}`; }

  sendVerify(a, email = a.email) {
    this.s.dropUnusedTokens.run(a.id, 'verify');
    const t = this.newAuthToken(a.id, 'verify', email, VERIFY_TTL);
    const change = email !== a.email;
    this.mail(email, change ? 'Confirm your new email for Khaos, Inc.' : 'Confirm your email for Khaos, Inc.',
      `Hi ${a.username},\n\n${change ? 'Confirm this as the new email address for your Khaos, Inc. account' : 'Confirm your email address for your Khaos, Inc. account'}:\n\n${this.link('verify', t)}\n\n`
      + `The link works for 7 days.${change ? ` Until you confirm, your account keeps using ${a.email}.` : ''} If you didn't ask for this, ignore this email.\n`);
  }

  resendVerify(keyHash) {
    const a = this.requireAccount(keyHash);
    if (!a.email_verified) this.sendVerify(a);
  }

  // A pending change only takes effect once the new address is confirmed.
  async changeEmail(keyHash, { password, email } = {}) {
    const a = this.requireAccount(keyHash);
    await this.verifyPassword(a, password);
    const mail = cleanEmail(email);
    if (mail === a.email) throw bad('That’s already your email');
    const other = this.s.accountByEmail.get(mail);
    if (other && other.id !== a.id) throw new HttpError(409, 'Another account uses that email');
    this.sendVerify(a, mail);
  }

  verify({ token } = {}) {
    const row = this.s.getAuthToken.get(sha256(String(token ?? '')));
    if (!row || row.purpose !== 'verify' || row.used_at || row.expires_at < Date.now()) throw bad('That link has expired or was already used');
    const a = this.s.accountById.get(row.account_id);
    if (!a) throw bad('That link has expired or was already used');
    const email = row.email || a.email;
    if (email !== a.email) {
      const other = this.s.accountByEmail.get(email);
      if (other && other.id !== a.id) throw new HttpError(409, 'Another account uses that email now');
    }
    this.store.tx(() => {
      this.s.useAuthToken.run(Date.now(), row.token_hash);
      this.s.setEmail.run(email, a.id);
    });
    if (email !== a.email) {
      this.mail(a.email, 'Your Khaos, Inc. email was changed',
        `Hi ${a.username},\n\nThe email address for your Khaos, Inc. account was changed from this one to ${email}.\n\nIf that wasn't you, someone knows your password: sign in and change it, or ask whoever runs this server for help.\n`);
    }
    return { email };
  }

  // Always the same answer, whether or not an account uses the address.
  forgot({ email } = {}) {
    let mail;
    try { mail = cleanEmail(email); } catch { return; }
    const a = this.s.accountByEmail.get(mail);
    if (!a) return;
    this.s.dropUnusedTokens.run(a.id, 'reset');   // a new link replaces older ones
    const t = this.newAuthToken(a.id, 'reset', null, RESET_TTL);
    this.mail(a.email, 'Reset your Khaos, Inc. password',
      `Hi ${a.username},\n\nSomeone (hopefully you) asked to reset the password for your Khaos, Inc. account. Choose a new one here:\n\n${this.link('reset', t)}\n\n`
      + `The link works once, for one hour. If you didn't ask, ignore this email; your password stays the same.\n`);
  }

  // Sets the password, signs out every browser, then signs this one in.
  async reset(keyHash, { token, password } = {}, ua) {
    const row = this.s.getAuthToken.get(sha256(String(token ?? '')));
    if (!row || row.purpose !== 'reset' || row.used_at || row.expires_at < Date.now()) throw bad('That reset link has expired or was already used. Ask for a new one.');
    const a = this.s.accountById.get(row.account_id);
    if (!a) throw bad('That reset link has expired or was already used. Ask for a new one.');
    const hash = await hashPassword(checkNewPassword(password, a.username, a.email));
    if (this.s.getAuthToken.get(row.token_hash).used_at) throw bad('That reset link was already used');
    const devices = this.s.deviceKeys.all(a.id).map((d) => d.key_hash);
    this.store.tx(() => {
      this.s.useAuthToken.run(Date.now(), row.token_hash);
      this.s.dropUnusedTokens.run(a.id, 'reset');
      this.s.setPassword.run(hash, Date.now(), a.id);
      this.s.deleteOtherDevices.run(a.id, '');
    });
    this.rooms.revokeDevices(devices);
    // The link may be opened on a browser signed in to some other account.
    if (this.accountFor(keyHash)) this.logout(keyHash);
    this.attach(keyHash, a, ua);
    this.log(`account ${a.id} password reset`);
    return this.me(keyHash);
  }

  pruneTokens() {
    const day = Date.now() - 86400e3;
    this.s.pruneAuthTokens.run(day, day);
  }

  // Attach this browser to the account and move its anonymous seats over.
  attach(keyHash, account, ua) {
    const now = Date.now();
    let moved = [];
    this.store.tx(() => {
      this.s.upsertDevice.run(keyHash, account.id, deviceLabel(ua), now, now);
      moved = this.rooms.repoint(keyHash, account.owner_hash);
    });
    this.seen.set(keyHash, now);
    // A guest who signs up after an online game: the finished game (or their elimination) goes on
    // the new profile. Only rooms still in memory, which a game that just ended always is.
    for (const r of moved) {
      try { this.rooms.results?.recordRoom(r); } catch (e) { this.rooms.log?.(`game ${r.id}: recording results failed: ${e.message}`); }
    }
  }

  async register(keyHash, { username, email, password } = {}, ua) {
    if (this.accountFor(keyHash)) throw new HttpError(409, 'Sign out first');
    const name = cleanUsername(username);
    const mail = cleanEmail(email);
    const pw = checkNewPassword(password, name, mail);
    const hash = await hashPassword(pw);
    // Checked after the slow hash, so two racing registrations can't both pass.
    if (this.s.accountByUsername.get(name)) throw new HttpError(409, 'That username is taken');
    if (this.s.accountByEmail.get(mail)) throw new HttpError(409, 'There’s already an account with that email. Sign in instead, or reset your password.');
    const id = randomBytes(12).toString('base64url');
    const now = Date.now();
    const account = { id, owner_hash: `acct:${randomBytes(32).toString('hex')}` };
    this.store.tx(() => this.s.insertAccount.run(id, name, mail, hash, account.owner_hash, now, now));
    this.attach(keyHash, account, ua);
    this.sendVerify({ id, username: name, email: mail });
    this.log(`account ${id} registered`);
    return this.me(keyHash);
  }

  async login(keyHash, { login, password } = {}, ua) {
    if (this.accountFor(keyHash)) throw new HttpError(409, 'Sign out first');
    const who = String(login ?? '').trim();
    const a = who.includes('@') ? this.s.accountByEmail.get(who.toLowerCase()) : this.s.accountByUsername.get(who);
    const ok = await checkPassword(password ?? '', a ? a.password_hash : await this.dummy);
    if (!a || !ok) throw new HttpError(401, 'Wrong username or password');
    this.attach(keyHash, a, ua);
    return this.me(keyHash);
  }

  // Signing a browser out also revokes the seat tokens it was given.
  logout(keyHash) {
    if (!this.accountFor(keyHash)) return;
    this.s.deleteDevice.run(keyHash);
    this.seen.delete(keyHash);
    this.rooms.revokeDevices([keyHash]);
  }

  otherDevices(a, keyHash) { return this.s.deviceKeys.all(a.id).map((d) => d.key_hash).filter((k) => k !== keyHash); }

  logoutOthers(keyHash) {
    const a = this.requireAccount(keyHash);
    const others = this.otherDevices(a, keyHash);
    this.s.deleteOtherDevices.run(a.id, keyHash);
    this.rooms.revokeDevices(others);
  }

  devices(keyHash) {
    const a = this.requireAccount(keyHash);
    return this.s.listDevices.all(a.id).map((d) => ({
      id: deviceId(d.key_hash), label: d.label, createdAt: d.created_at, lastSeen: d.last_seen, current: d.key_hash === keyHash,
    }));
  }

  removeDevice(keyHash, id) {
    const a = this.requireAccount(keyHash);
    const d = this.s.listDevices.all(a.id).find((x) => deviceId(x.key_hash) === String(id));
    if (!d) throw new HttpError(404, 'No such device');
    this.s.deleteDevice.run(d.key_hash);
    this.rooms.revokeDevices([d.key_hash]);
  }

  async verifyPassword(a, pw) {
    if (!(await checkPassword(pw ?? '', a.password_hash))) throw new HttpError(401, 'Wrong password');
  }

  // Changing the password signs out every other browser.
  async changePassword(keyHash, { current, next } = {}) {
    const a = this.requireAccount(keyHash);
    await this.verifyPassword(a, current);
    const hash = await hashPassword(checkNewPassword(next, a.username, a.email));
    const others = this.otherDevices(a, keyHash);
    this.store.tx(() => {
      this.s.setPassword.run(hash, Date.now(), a.id);
      this.s.deleteOtherDevices.run(a.id, keyHash);
    });
    this.rooms.revokeDevices(others);
  }

  // The old name is free for anyone straight away; seats point at the owner, not the name.
  async rename(keyHash, { password, username } = {}) {
    const a = this.requireAccount(keyHash);
    await this.verifyPassword(a, password);
    const name = cleanUsername(username);
    if (name === a.username) return this.me(keyHash);
    // Admin rights follow the username (ADMIN_USERS): renaming away would leave the name, and the
    // rights, for anyone to take. Case-only changes are fine.
    if (this.isAdmin(a) && name.toLowerCase() !== a.username.toLowerCase()) throw new HttpError(409, 'Admin usernames are set by ADMIN_USERS on the server; change it there before renaming');
    const clash = this.s.accountByUsername.get(name);
    if (clash && clash.id !== a.id) throw new HttpError(409, 'That username is taken');
    this.s.setUsername.run(name, a.id);
    this.rooms.ownerChanged(a.owner_hash);
    this.log(`account ${a.id} renamed`);
    return this.me(keyHash);
  }

  // Deletes the account and everything stored under it; seats are released (see Rooms.deleteOwner).
  async deleteAccount(keyHash, { password } = {}) {
    const a = this.requireAccount(keyHash);
    await this.verifyPassword(a, password);
    // Account row first: this browser and every other one is signed out at once. Releasing seats
    // can resolve a turn (which runs its own transaction), so it isn't wrapped in one here.
    this.s.deleteAccount.run(a.id);   // devices and auth tokens go with it
    this.saves?.removeOwner(a.owner_hash);
    this.rooms.deleteOwner(a.owner_hash);
    this.log(`account ${a.id} deleted`);
    this.mail(a.email, 'Your Khaos, Inc. account was deleted',
      `Hi ${a.username},\n\nYour Khaos, Inc. account was deleted, along with everything the server kept for it. Your username is free for anyone to take now.\n\nIf that wasn't you, someone knew your password; the account can't be restored, but you can create a new one.\n`);
    return { email: a.email, username: a.username };
  }
}
