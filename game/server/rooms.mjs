// Game rooms: seats, drafts, turn resolution, timers, chat, host controls.
import { randomBytes, createHash, scryptSync, timingSafeEqual } from 'node:crypto';
import { newGame, resolveTurn } from '../src/engine/rules.js';
import { planAI } from '../src/engine/ai.js';
import { applyOrders, viewFor } from '../src/engine/view.js';
import { SCENARIOS, TIME_LIMITS, BOSS_NAMES, BOSS_FACES } from '../src/engine/data.js';
import { HISTORY_KEEP } from './store.mjs';

export const sha256 = (s) => createHash('sha256').update(String(s)).digest('hex');
const token = () => randomBytes(24).toString('base64url');
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SEATS = 6;
const TURN_TIMERS = [0, 30, 60, 120, 180, 300];
const TOKENS_PER_SEAT = 20;   // one per browser the seat is open on; the oldest go first

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (msg) => new HttpError(400, msg);
const forbid = (msg = 'Not allowed') => new HttpError(403, msg);

export function hashPassword(pw) {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(pw, salt, 32).toString('hex')}`;
}
export function checkPassword(pw, stored) {
  const [, salt, hex] = stored.split('$');
  const want = Buffer.from(hex, 'hex');
  const got = scryptSync(String(pw), salt, 32);
  return want.length === got.length && timingSafeEqual(want, got);
}

const cleanFace = (f) => (BOSS_FACES.includes(f) ? f : null);
const cleanName = (s, fallback) => (String(s ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 20) || fallback);

export class Rooms {
  constructor(store, log = () => {}) {
    this.store = store;
    this.log = log;
    this.rooms = new Map();
    this.usernameOf = () => null;   // owner hash -> username; set by the accounts module
    this.results = null;            // profile results (results.mjs), set by the server
  }

  newCode() {
    for (;;) {
      let c = 'TIDE-';
      for (let i = 0; i < 4; i++) c += CODE_CHARS[randomBytes(1)[0] % CODE_CHARS.length];
      if (!this.store.s.getByCode.get(c)) return c;
    }
  }

  create(opts, keyHash, device = keyHash) {
    const scenario = SCENARIOS[opts.scenario] ? opts.scenario : 'wealth';
    const settings = {
      scenario,
      timeLimit: TIME_LIMITS.includes(+opts.timeLimit) ? +opts.timeLimit : 52,
      difficulty: [0, 1, 2, 3].includes(+opts.difficulty) ? +opts.difficulty : 1,
      humanSeats: Math.min(SEATS, Math.max(2, +opts.humanSeats || 2)),
      turnTimer: TURN_TIMERS.includes(+opts.turnTimer) ? +opts.turnTimer : 0,
    };
    const id = randomBytes(9).toString('base64url');
    const now = Date.now();
    const pw = opts.password ? String(opts.password).slice(0, 100) : '';
    const name = cleanName(opts.name, `${cleanName(opts.playerName, 'Someone')}'s game`).slice(0, 40);
    const t = token();
    this.store.tx(() => {
      this.store.s.insertGame.run(id, name, this.newCode(), JSON.stringify(settings), 'lobby', 0, pw ? hashPassword(pw) : null, now, now);
      for (let i = 0; i < SEATS; i++) {
        const human = i < settings.humanSeats;
        this.store.s.upsertSeat.run(id, i, human ? 'human' : 'ai',
          i === 0 ? cleanName(opts.playerName, 'Host') : human ? null : BOSS_NAMES[i],
          i === 0 ? sha256(t) : null, i === 0 ? keyHash : null, 0, i === 0 ? cleanFace(opts.face) : null);
      }
      this.store.s.addSeatToken.run(sha256(t), id, 0, device, now);
    });
    this.log(`game ${id} created`);
    return { room: this.get(id), seat: 0, token: t };
  }

  get(id) {
    if (this.rooms.has(id)) return this.rooms.get(id);
    const row = this.store.s.getGame.get(String(id));
    if (!row) throw new HttpError(404, 'No such game');
    const room = new Room(this, row);
    this.rooms.set(id, room);
    room.resumeTimer();
    return room;
  }

  byCode(code) {
    const row = this.store.s.getByCode.get(String(code).toUpperCase().trim());
    if (!row) throw new HttpError(404, 'No game with that code');
    return this.get(row.id);
  }

  openGames() {
    return this.store.s.openGames.all().map((row) => this.get(row.id).summary());
  }

  myGames(keyHash) {
    return this.store.s.myGames.all(keyHash).map((row) => ({ ...this.get(row.id).summary(row.my_seat), mySeat: row.my_seat }));
  }

  // Recreate a game from an exported save. The importer takes `seat`; other human seats open up.
  import(file, opts, keyHash, device = keyHash) {
    // 'blacktide-save' is the format name from before the rename; those exports still import.
    if (!['khaos-save', 'blacktide-save'].includes(file?.format) || !file.game?.players?.length) throw bad('Not a Khaos, Inc. save file');
    const g = file.game;
    const seat = Number.isInteger(+opts.seat) ? +opts.seat : 0;
    const seats = file.seats || g.players.map((p, i) => ({ seat: i, type: p.human ? 'human' : 'ai', name: p.name }));
    if (!seats[seat] || seats[seat].type !== 'human') throw bad('Pick one of the human seats to play');
    const id = randomBytes(9).toString('base64url');
    const now = Date.now();
    const t = token();
    const pw = opts.password ? String(opts.password).slice(0, 100) : '';
    // imported: the state came from a file, so its results never reach profiles.
    const settings = { ...file.settings, imported: true, turnTimer: TURN_TIMERS.includes(+opts.turnTimer) ? +opts.turnTimer : (file.settings?.turnTimer ?? 0) };
    this.store.tx(() => {
      this.store.s.insertGame.run(id, cleanName(file.name, 'Imported game').slice(0, 40), this.newCode(), JSON.stringify(settings),
        g.over ? 'over' : 'paused', seat, pw ? hashPassword(pw) : null, now, now);
      for (const s of seats) {
        const mine = s.seat === seat;
        this.store.s.upsertSeat.run(id, s.seat, s.type, s.name, mine ? sha256(t) : null, mine ? keyHash : null, s.type === 'human' && !mine ? 1 : 0, g.players[s.seat]?.face ?? null);
      }
      this.store.s.addSeatToken.run(sha256(t), id, seat, device, now);
      const json = JSON.stringify(g);
      this.store.s.saveState.run(id, g.turn, json);
      this.store.s.pushHistory.run(id, g.turn, json);
    });
    this.log(`game ${id} imported`);
    return { room: this.get(id), seat, token: t };
  }

  // ---- accounts ----
  // Signing in moves a browser's seats to the account: re-point the owner everywhere, in memory too.
  // Returns the open rooms whose seats moved.
  repoint(from, to) {
    if (from === to) return [];
    this.store.s.repointSeats.run(to, from);
    const moved = [];
    for (const r of this.rooms.values()) {
      let hit = false;
      for (const st of r.seats) if (st.key_hash === from) { st.key_hash = to; hit = true; }
      if (hit) moved.push(r);
    }
    return moved;
  }

  // A rename shows up straight away at every table the account sits at.
  // A browser signed out: its seat tokens stop working everywhere, and its live streams close.
  revokeDevices(devices) {
    for (const d of devices) {
      this.store.s.deleteSeatTokensForKey.run(d);
      for (const r of this.rooms.values()) r.forgetDevice(d);
    }
  }

  ownerChanged(owner) {
    for (const r of this.rooms.values()) if (r.seats.some((st) => st.key_hash === owner)) r.broadcastMeta();
  }

  // Account deletion: release every seat the owner holds. A game with no other human owner left
  // (nobody could open it any more) is deleted.
  deleteOwner(owner) {
    for (const { game_id: id } of this.store.s.gamesOfOwner.all(owner)) {
      let room;
      try { room = this.get(id); } catch { continue; }
      const mine = room.seats.filter((st) => st.key_hash === owner);
      const others = room.seats.filter((st) => st.type === 'human' && st.key_hash && st.key_hash !== owner);
      if (!others.length || (room.status === 'lobby' && mine.some((st) => st.seat === room.hostSeat))) { this.remove(id); continue; }
      for (const st of mine) room.release(st.seat);
      if (mine.some((st) => st.seat === room.hostSeat)) room.setHost(others[0].seat);
      room.broadcastMeta();
      room.checkResolve();
    }
  }

  remove(id) {
    const r = this.rooms.get(id);
    if (r) { r.clearTimer(); r.broadcast('closed', { reason: 'deleted' }); r.closeAll(); }
    this.rooms.delete(id);
    this.store.s.deleteGame.run(id);
  }

  shutdown() {
    for (const r of this.rooms.values()) { r.clearTimer(); r.broadcast('restart', {}); r.closeAll(); }
  }
}

class Room {
  constructor(rooms, row) {
    this.rooms = rooms;
    this.store = rooms.store;
    this.id = row.id;
    this.row = row;
    this.settings = JSON.parse(row.settings);
    this.seats = this.store.s.getSeats.all(row.id).map((s) => ({ ...s, caretaker: !!s.caretaker }));
    const st = this.store.s.getState.get(row.id);
    this.game = st ? JSON.parse(st.state) : null;
    this.drafts = new Map();
    for (const d of this.store.s.getDrafts.all(row.id)) {
      if (this.game && d.turn === this.game.turn) this.drafts.set(d.seat, { orders: JSON.parse(d.orders), done: !!d.done });
    }
    // seat -> Set of token hashes (insertion order = oldest first). A token from before the
    // seat_tokens table existed is carried over from seats.token_hash.
    // Each token remembers the browser key hash it was issued to (null for older ones).
    this.tokens = new Map(this.seats.map((st) => [st.seat, new Map()]));
    for (const t of this.store.s.getSeatTokens.all(row.id)) this.tokens.get(t.seat)?.set(t.token_hash, t.key_hash);
    for (const st of this.seats) if (st.token_hash && !this.tokens.get(st.seat).size) this.addToken(st.seat, st.token_hash, null);
    this.listeners = new Set(); // { seat, res }
    this.timer = null;
    this.deadline = null;
  }

  get status() { return this.row.status; }
  get hostSeat() { return this.row.host_seat; }

  setStatus(status) {
    this.row.status = status;
    this.store.s.setStatus.run(status, Date.now(), this.id);
  }

  saveSeat(i) {
    const s = this.seats[i];
    this.store.s.upsertSeat.run(this.id, i, s.type, s.name, s.token_hash, s.key_hash, s.caretaker ? 1 : 0, s.face ?? null);
  }

  // ---- auth ----
  addToken(seat, hash, device) {
    const map = this.tokens.get(seat);
    map.set(hash, device ?? null);
    this.store.s.addSeatToken.run(hash, this.id, seat, device ?? null, Date.now());
    while (map.size > TOKENS_PER_SEAT) { const old = map.keys().next().value; map.delete(old); this.store.s.deleteSeatToken.run(old); }
  }
  // In memory only; the caller deletes the rows (one statement for every game).
  forgetDevice(device) {
    for (const [seat, map] of this.tokens) for (const [hash, d] of map) if (d === device) {
      map.delete(hash);
      for (const l of [...this.listeners]) if (l.seat === seat && l.token === hash) { send(l.res, 'closed', { reason: 'signed-out' }); l.res.end(); this.listeners.delete(l); }
    }
  }
  clearTokens(seat) {
    this.tokens.get(seat)?.clear();
    this.store.s.clearSeatTokens.run(this.id, seat);
  }
  seatForToken(t) {
    if (!t) return null;
    const h = sha256(t);
    for (const [seat, map] of this.tokens) if (map.has(h)) return seat;
    return null;
  }
  setHost(seat) {
    this.row.host_seat = seat;
    this.store.s.setHost.run(seat, Date.now(), this.id);
  }
  // Frees a seat whose owner is gone: emptied in the lobby, handed to the AI for good in a game.
  release(seat) {
    const st = this.seats[seat];
    this.closeSeat(seat, 'left');
    this.clearTokens(seat);
    Object.assign(st, { token_hash: null, key_hash: null });
    if (this.status === 'lobby') Object.assign(st, { name: null, face: null });
    else st.caretaker = true;
    this.saveSeat(seat);
  }
  usernameFor(st) { return st.type === 'human' && st.key_hash ? this.rooms.usernameOf(st.key_hash) : null; }
  requireSeat(t) {
    const s = this.seatForToken(t);
    if (s === null) throw new HttpError(401, 'Not seated in this game');
    return s;
  }
  requireHost(t) {
    const s = this.requireSeat(t);
    if (s !== this.hostSeat) throw forbid('Only the host can do that');
    return s;
  }

  // ---- lobby ----
  summary(forSeat = null) {
    const humans = this.seats.filter((s) => s.type === 'human');
    const out = {
      id: this.id, name: this.row.name, status: this.status, locked: !!this.row.password_hash,
      host: this.seats[this.hostSeat]?.name || '?', hostUsername: this.seats[this.hostSeat] ? this.usernameFor(this.seats[this.hostSeat]) : null, settings: this.settings,
      seatsTaken: humans.filter((s) => s.token_hash).length, seatsTotal: humans.length,
      turn: this.game?.turn ?? null, updatedAt: this.row.updated_at,
    };
    if (forSeat !== null && forSeat !== undefined) {
      const pl = this.game?.players[forSeat];
      out.yourMove = this.status === 'playing' && !!pl?.alive && !this.drafts.get(forSeat)?.done;
      out.code = this.row.code;
      out.isHost = forSeat === this.hostSeat;
    }
    return out;
  }

  // keyHash: the seat owner (account or browser); device: this browser's key hash.
  join({ password, playerName, face }, keyHash, device = keyHash) {
    // Already seated (same browser identity)? Re-issue a token for that seat; no password needed.
    const mine = this.seats.find((s) => s.key_hash && s.key_hash === keyHash);
    if (mine) {
      // A token for this browser; other browsers of the same account keep theirs.
      const t = token();
      mine.token_hash = sha256(t);
      this.addToken(mine.seat, mine.token_hash, device);
      this.saveSeat(mine.seat);
      return { seat: mine.seat, token: t };
    }
    if (this.status === 'over') throw forbid('This game is finished');
    if (this.row.password_hash && !checkPassword(password ?? '', this.row.password_hash)) throw new HttpError(401, 'Wrong password');
    // In a running game, only open human seats (e.g. from an imported save) can be taken.
    const seat = this.seats.find((s) => s.type === 'human' && !s.token_hash && (this.status === 'lobby' || this.game?.players[s.seat]?.alive));
    if (!seat) throw forbid(this.status === 'lobby' ? 'Game is full' : 'No open seats in this game');
    const t = token();
    const keepName = this.status !== 'lobby' && seat.name;
    // Portraits are unique: a face another seat already has falls back to the first free one.
    const used = new Set(this.seats.filter((s) => s !== seat && s.type === 'human' && s.token_hash).map((s) => s.face));
    const want = cleanFace(face);
    const pickFace = want && !used.has(want) ? want : BOSS_FACES.find((f) => !used.has(f));
    Object.assign(seat, { name: keepName || cleanName(playerName, `Player ${seat.seat + 1}`), face: this.status !== 'lobby' && seat.face ? seat.face : pickFace,
      token_hash: sha256(t), key_hash: keyHash, caretaker: false });
    this.clearTokens(seat.seat);
    this.addToken(seat.seat, seat.token_hash, device);
    this.saveSeat(seat.seat);
    this.touch();
    this.broadcastMeta();
    return { seat: seat.seat, token: t };
  }

  leave(seat) {
    if (this.status !== 'lobby') throw forbid('Use Save & close or hand your seat to the AI instead');
    if (seat === this.hostSeat) { this.rooms.remove(this.id); return; }
    Object.assign(this.seats[seat], { name: null, face: null, token_hash: null, key_hash: null });
    this.clearTokens(seat);
    this.saveSeat(seat);
    this.closeSeat(seat, 'left');
    this.broadcastMeta();
  }

  setSeatType(seat, type) {
    if (this.status !== 'lobby') throw forbid('Seats are fixed once the game starts');
    if (!Number.isInteger(seat) || seat < 0 || seat >= SEATS || seat === this.hostSeat) throw bad('Bad seat');
    if (!['human', 'ai'].includes(type)) throw bad('Bad seat type');
    const s = this.seats[seat];
    this.clearTokens(seat);
    if (type === 'ai') { this.closeSeat(seat, 'kicked'); Object.assign(s, { type, name: BOSS_NAMES[seat], face: null, token_hash: null, key_hash: null }); }
    else Object.assign(s, { type, name: null, face: null, token_hash: null, key_hash: null });
    this.saveSeat(seat);
    this.broadcastMeta();
  }

  kick(seat) {
    if (!Number.isInteger(seat) || seat === this.hostSeat || !this.seats[seat]) throw bad('Bad seat');
    const s = this.seats[seat];
    this.closeSeat(seat, 'kicked');
    this.clearTokens(seat);
    s.token_hash = null; s.key_hash = null;
    if (this.status === 'lobby') { s.name = null; s.face = null; }
    else s.caretaker = true; // in-game seats go to the AI caretaker
    this.saveSeat(seat);
    this.broadcastMeta();
    this.checkResolve();
  }

  start() {
    if (this.status !== 'lobby') throw forbid('Already started');
    // Unfilled human seats become AI.
    this.seats.forEach((s, i) => {
      if (s.type === 'human' && !s.token_hash) { Object.assign(s, { type: 'ai', name: BOSS_NAMES[i] }); this.saveSeat(i); }
    });
    const g = newGame({
      seed: randomBytes(4).readInt32LE(0), scenario: this.settings.scenario, timeLimit: this.settings.timeLimit,
      difficulty: this.settings.difficulty, names: this.seats.map((s) => s.name),
      faces: this.seats.map((s) => s.face), ai: this.seats.map((s) => s.type !== 'human'),
    });
    g.players.forEach((p, i) => { this.seats[i].face = p.face; this.saveSeat(i); });
    this.game = g;
    this.saveState(true);
    this.setStatus('playing');
    this.startTimer();
    this.rooms.log(`game ${this.id} started`);
    this.broadcast('turn', { turn: g.turn });
  }

  // ---- play ----
  humansNeeded() {
    return this.seats.filter((s) => s.type === 'human' && !s.caretaker && this.game?.players[s.seat]?.alive).map((s) => s.seat);
  }

  draft(seat, orders, done = false) {
    if (this.status !== 'playing') throw forbid('Game is not running');
    if (!this.game.players[seat]?.alive) throw forbid('You have been eliminated');
    if (this.drafts.get(seat)?.done) throw new HttpError(409, 'Orders are locked for this turn');
    if (!orders || typeof orders !== 'object') throw bad('Missing orders');
    this.drafts.set(seat, { orders, done });
    this.store.s.upsertDraft.run(this.id, seat, this.game.turn, JSON.stringify(orders), done ? 1 : 0);
    if (done) { this.broadcastMeta(); this.checkResolve(); }
  }

  checkResolve() {
    if (this.status !== 'playing') return;
    const needed = this.humansNeeded();
    if (needed.length && needed.every((s) => this.drafts.get(s)?.done)) this.resolve('all done');
  }

  resolve(reason) {
    const g = this.game;
    this.clearTimer();
    for (const p of g.players) {
      if (!p.alive) continue;
      const seat = this.seats[p.id];
      if (seat.type === 'ai' || seat.caretaker) { planAI(g, p.id); continue; }
      const d = this.drafts.get(p.id);
      if (d) applyOrders(g, p.id, d.orders); // no draft at all: continuous orders carry over
    }
    resolveTurn(g);
    this.drafts.clear();
    this.store.s.clearDrafts.run(this.id);
    this.saveState(true);
    try { this.rooms.results?.recordRoom(this); } catch (e) { this.rooms.log(`game ${this.id}: recording results failed: ${e.message}`); }
    if (g.over) { this.setStatus('over'); this.rooms.log(`game ${this.id} over`); }
    else this.startTimer();
    this.rooms.log(`game ${this.id} turn ${g.turn - 1} resolved (${reason})`);
    this.broadcast('turn', { turn: g.turn });
  }

  setCaretaker(seat, on) {
    const s = this.seats[seat];
    if (!s || s.type !== 'human') throw bad('Bad seat');
    s.caretaker = !!on;
    this.saveSeat(seat);
    this.broadcastMeta();
    this.checkResolve();
  }

  pause() {
    if (this.status !== 'playing') throw forbid('Game is not running');
    this.clearTimer();
    this.setStatus('paused');
    this.broadcast('closed', { reason: 'paused' });
    this.closeAll();
  }

  resume() {
    if (this.status !== 'paused') throw forbid('Game is not paused');
    this.setStatus('playing');
    this.startTimer();
    this.broadcastMeta();
  }

  history() { return this.store.s.listHistory.all(this.id).map((r) => r.turn); }

  rollback(turn) {
    if (!['playing', 'paused', 'over'].includes(this.status)) throw forbid('Nothing to roll back');
    const row = this.store.s.getHistory.get(this.id, turn);
    if (!row) throw bad('No snapshot for that turn');
    this.game = JSON.parse(row.state);
    this.store.s.dropHistoryAfter.run(this.id, turn);
    this.drafts.clear();
    this.store.s.clearDrafts.run(this.id);
    this.saveState(false);
    try { this.rooms.results?.redoRoom(this); } catch (e) { this.rooms.log(`game ${this.id}: re-recording results failed: ${e.message}`); }
    if (this.status === 'over') this.setStatus('playing');
    if (this.status === 'playing') this.startTimer();
    this.rooms.log(`game ${this.id} rolled back to turn ${turn}`);
    this.broadcast('turn', { turn: this.game.turn, rollback: true });
  }

  exportGame() {
    return { format: 'khaos-save', version: this.game?.version ?? 1, name: this.row.name, settings: this.settings,
      seats: this.seats.map((s) => ({ seat: s.seat, type: s.type, name: s.name })), game: this.game };
  }

  chat(seat, to, text) {
    const msg = String(text ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, 500);
    if (!msg) throw bad('Empty message');
    const targets = Array.isArray(to) ? [...new Set(to.filter((x) => Number.isInteger(x) && x >= 0 && x < SEATS && x !== seat))] : [];
    const at = Date.now();
    this.store.s.addChat.run(this.id, seat, JSON.stringify(targets), msg, this.game?.turn ?? 0, at);
    const out = { from: seat, to: targets, text: msg, turn: this.game?.turn ?? 0, at };
    for (const l of this.listeners) if (l.seat === seat || !targets.length || targets.includes(l.seat)) send(l.res, 'chat', out);
  }

  chatFor(seat) {
    return this.store.s.getChat.all(this.id).map((r) => ({ from: r.from_seat, to: JSON.parse(r.to_seats), text: r.text, turn: r.turn, at: r.at }))
      .filter((m) => m.from === seat || !m.to.length || m.to.includes(seat)).slice(0, 50).reverse();
  }

  // ---- state for a client ----
  meta(forSeat) {
    const online = new Set([...this.listeners].map((l) => l.seat));
    return {
      id: this.id, name: this.row.name, code: this.row.code, status: this.status, hostSeat: this.hostSeat,
      settings: this.settings, locked: !!this.row.password_hash, turn: this.game?.turn ?? null,
      deadline: this.deadline, me: forSeat,
      seats: this.seats.map((s) => ({
        seat: s.seat, type: s.type, name: s.name, username: this.usernameFor(s), face: s.face ?? null, claimed: !!s.token_hash, caretaker: s.caretaker,
        online: online.has(s.seat), done: !!this.drafts.get(s.seat)?.done,
        alive: this.game ? !!this.game.players[s.seat]?.alive : true,
      })),
      history: forSeat === this.hostSeat && this.game ? this.history() : undefined,
    };
  }

  stateFor(seat) {
    return {
      meta: this.meta(seat),
      view: this.game ? viewFor(this.game, seat) : null,
      draft: this.drafts.get(seat) || null,
      chat: this.chatFor(seat),
    };
  }

  // ---- persistence & timers ----
  saveState(snapshot) {
    const json = JSON.stringify(this.game);
    this.store.tx(() => {
      this.store.s.saveState.run(this.id, this.game.turn, json);
      if (snapshot) {
        this.store.s.pushHistory.run(this.id, this.game.turn, json);
        this.store.s.pruneHistory.run(this.id, this.game.turn - HISTORY_KEEP);
      }
    });
    this.touch();
  }
  touch() { this.row.updated_at = Date.now(); this.store.s.touch.run(this.row.updated_at, this.id); }

  startTimer() {
    this.clearTimer();
    if (!this.settings.turnTimer || this.status !== 'playing') return;
    this.deadline = Date.now() + this.settings.turnTimer * 1000;
    this.armTimer();
  }
  // After a server restart, a running game simply gets a fresh full timer.
  resumeTimer() { if (this.status === 'playing') this.startTimer(); }
  armTimer() {
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.status === 'playing') this.resolve('timer');
    }, Math.max(0, this.deadline - Date.now()));
    this.timer.unref?.();
  }
  clearTimer() { if (this.timer) clearTimeout(this.timer); this.timer = null; this.deadline = null; }

  // ---- SSE ----
  addListener(seat, res, token = null) {
    const l = { seat, res, token };
    this.listeners.add(l);
    res.on('close', () => { this.listeners.delete(l); this.broadcastMeta(); });
    this.broadcastMeta();
  }
  broadcast(event, data) { for (const l of this.listeners) send(l.res, event, data); }
  broadcastMeta() { for (const l of this.listeners) send(l.res, 'meta', this.meta(l.seat)); }
  closeSeat(seat, reason) {
    for (const l of [...this.listeners]) if (l.seat === seat) { send(l.res, 'closed', { reason }); l.res.end(); this.listeners.delete(l); }
  }
  closeAll() { for (const l of this.listeners) l.res.end(); this.listeners.clear(); }
}

export function send(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
