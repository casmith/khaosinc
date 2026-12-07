// Accounts: username + password, attached to browser keys ("devices"). No dependencies.
//
// Everything the server keeps per player is keyed by an owner hash. An anonymous browser's owner
// is sha256(its key); a browser signed in to an account uses the account's owner_hash (random,
// never sent to a client). Signing in moves the browser's anonymous seats to the account.
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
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

export class Accounts {
  constructor(store, rooms, log = () => {}) {
    this.store = store;
    this.s = store.s;
    this.rooms = rooms;
    this.log = log;
    this.seen = new Map();   // key hash -> last time devices.last_seen was written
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
    return a ? { signedIn: true, username: a.username, email: a.email, emailVerified: !!a.email_verified } : { signedIn: false };
  }

  // Attach this browser to the account and move its anonymous seats over.
  attach(keyHash, account, ua) {
    const now = Date.now();
    this.store.tx(() => {
      this.s.upsertDevice.run(keyHash, account.id, deviceLabel(ua), now, now);
      this.rooms.repoint(keyHash, account.owner_hash);
    });
    this.seen.set(keyHash, now);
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
    this.rooms.deleteOwner(a.owner_hash);
    this.log(`account ${a.id} deleted`);
    return { email: a.email, username: a.username };
  }
}
