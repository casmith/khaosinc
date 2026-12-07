// Server copies of signed-in players' single-player/hotseat saves. The browser runs the game and
// stays in charge of its own copy; the server keeps the newest one per save so it can be continued
// on any browser signed in to the account. Cheating in single-player only cheats yourself, so the
// state is stored as sent, after basic shape checks.
import { HttpError } from './rooms.mjs';

export const MAX_SAVES = 100;
export const TOMBSTONE_DAYS = 90;
const ID_RE = /^[A-Za-z0-9_-]{8,32}$/;
const bad = (msg) => new HttpError(400, msg);

export const checkId = (id) => { if (!ID_RE.test(String(id))) throw bad('Bad save id'); return String(id); };

const str = (v, max) => String(v ?? '').slice(0, max);
const int = (v) => (Number.isInteger(v) ? v : 0);
// Only the fields the Saved games list shows, with their types forced: the summary is rendered
// on other browsers.
export function cleanSummary(s, id) {
  if (!s || typeof s !== 'object') throw bad('Missing summary');
  return {
    id,
    scenario: str(s.scenario, 20),
    timeLimit: int(s.timeLimit),
    difficulty: int(s.difficulty),
    week: int(s.week),
    humans: (Array.isArray(s.humans) ? s.humans : []).slice(0, 6).map((h) => ({ name: str(h?.name, 20), face: h?.face ? str(h.face, 30) : null, alive: h?.alive !== false })),
    over: !!s.over,
    winner: s.winner && typeof s.winner === 'object' ? { name: str(s.winner.name, 20), human: !!s.winner.human } : null,
    createdAt: int(s.createdAt),
    updatedAt: int(s.updatedAt),
  };
}

export class Saves {
  constructor(store) { this.s = store.s; }

  list(owner) {
    const live = [], deleted = [];
    for (const r of this.s.listSaves.all(owner)) {
      if (r.deleted_at) deleted.push({ id: r.id, deletedAt: r.deleted_at });
      else live.push({ ...JSON.parse(r.summary), turn: r.turn, serverUpdatedAt: r.updated_at });
    }
    return { saves: live, deleted };
  }

  get(owner, id) {
    const r = this.s.getSave.get(owner, checkId(id));
    if (!r) throw new HttpError(404, 'No such saved game');
    if (r.deleted_at) throw new HttpError(410, 'That saved game was deleted');
    return { summary: JSON.parse(r.summary), turn: r.turn, state: JSON.parse(r.state) };
  }

  // Newer-or-equal turn wins. Refused with 409 (and the server's summary) when the server already
  // has a later turn, or the save was deleted on another browser.
  put(owner, id, { summary, state, turn } = {}) {
    id = checkId(id);
    if (!Number.isInteger(turn) || turn < 1) throw bad('Bad turn');
    if (!state || typeof state !== 'object' || !Array.isArray(state.players) || !state.players.length) throw bad('Not a game state');
    if (state.turn !== turn) throw bad('Turn does not match the state');
    const cur = this.s.getSave.get(owner, id);
    if (cur?.deleted_at) throw Object.assign(new HttpError(409, 'That saved game was deleted on another browser'), { extra: { deleted: true } });
    if (cur && cur.turn > turn) throw Object.assign(new HttpError(409, 'This game is further along on another browser'), { extra: { summary: JSON.parse(cur.summary), turn: cur.turn } });
    if (!cur && this.s.countLiveSaves.get(owner).n >= MAX_SAVES) {
      throw Object.assign(new HttpError(403, `Your account can hold ${MAX_SAVES} saved games. Delete some old ones first.`), { extra: { limit: true } });
    }
    const clean = cleanSummary(summary, id);
    const now = Date.now();
    this.s.upsertSave.run(owner, id, JSON.stringify(clean), JSON.stringify(state), turn, now);
    return { ok: true, turn, serverUpdatedAt: now };
  }

  remove(owner, id) {
    const now = Date.now();
    this.s.tombstoneSave.run(owner, checkId(id), now, now);
    return { ok: true };
  }

  removeOwner(owner) { this.s.deleteOwnerSaves.run(owner); }
  prune() { this.s.pruneTombstones.run(Date.now() - TOMBSTONE_DAYS * 86400e3); }
}
