// Orders-as-data and per-seat views. Shared by local hotseat play and the multiplayer server.
import { GEAR_BY_ID, VENUE_BY_ID } from './data.js';
import {
  ranks, logAction,
  ORDERS, availableOrders, studyOptions, buyOptions, neighbors, crewsIn, canSee, canHireInto, score, TUNING,
} from './rules.js';

const SLOTS = ['weapon', 'armor', 'gadget'];
const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));

// ---------- orders ----------

// Everything a seat decided this command phase, as plain JSON.
export function collectOrders(game, p) {
  const pl = game.players[p];
  const crews = {};
  for (const c of game.crews) if (c.owner === p) crews[c.id] = c.order ? clone(c.order) : null;
  return { crews, hires: clone(pl.hires || []), fires: clone(pl.fires || []) };
}

// For the replay log: the payload as applyOrders reads it, minus empty crew orders (a missing
// order and a null one are treated the same).
function compactOrders(payload) {
  if (!payload || typeof payload !== 'object') return payload ?? null;
  const out = clone(payload);
  if (out.crews && typeof out.crews === 'object') {
    for (const k of Object.keys(out.crews)) {
      const o = out.crews[k];
      if (o == null) delete out.crews[k];
      else if (o && typeof o === 'object' && o.continuous === false) delete o.continuous;
    }
  }
  for (const k of ['hires', 'fires']) if (Array.isArray(out[k]) && !out[k].length) delete out[k];
  return out;
}

// Validate one order against the authoritative game. Returns a clean order or null.
export function validateOrder(game, crew, order) {
  if (!order || typeof order !== 'object') return null;
  const kind = order.kind;
  const def = ORDERS[kind];
  if (!def || !availableOrders(game, crew).includes(kind)) return null;
  const continuous = !!order.continuous && !!def.continuous;
  const t = order.target;
  let target = null;
  switch (def.target) {
    case undefined: break;
    case 'venue': {
      const v = game.districts[crew.district].venues[t];
      if (!Number.isInteger(t) || !v || v.owned) return null;
      target = t; break;
    }
    case 'gear': {
      const list = kind === 'study' ? studyOptions(game, crew) : buyOptions(game, crew);
      if (!list.some((g) => g.id === t)) return null;
      target = t; break;
    }
    case 'crew': {
      const e = game.crews.find((c) => c.id === t);
      if (!e || e.owner === crew.owner || e.district !== crew.district || !canSee(game, crew.owner, e)) return null;
      target = t; break;
    }
    case 'district':
      if (!neighbors(crew.district).includes(t)) return null;
      target = t; break;
    case 'slot':
      if (!SLOTS.includes(t) || !crew.gear[t]) return null;
      target = t; break;
    case 'handoff': {
      const to = game.crews.find((c) => c.id === t?.to);
      if (!to || to === crew || to.owner !== crew.owner || to.district !== crew.district) return null;
      const slots = Array.isArray(t.slots) ? [...new Set(t.slots.filter((s) => SLOTS.includes(s)))] : [];
      if (!slots.length) return null;
      target = { to: to.id, slots }; break;
    }
    default: return null;
  }
  return { kind, target, continuous };
}

// Apply a seat's orders to the authoritative game. Anything illegal is dropped.
// Returns the number of rejected entries (useful for logging and tests).
export function applyOrders(game, p, payload) {
  logAction(game, { p, o: compactOrders(payload) });
  let rejected = 0;
  const pl = game.players[p];
  if (!pl?.alive || !payload || typeof payload !== 'object') return 0;
  const orders = payload.crews && typeof payload.crews === 'object' ? payload.crews : {};
  for (const c of game.crews) {
    if (c.owner !== p) continue;
    const raw = orders[c.id];
    const clean = validateOrder(game, c, raw);
    if (raw && !clean) rejected++;
    c.order = clean;
  }
  for (const id of Object.keys(orders)) {
    if (!game.crews.some((c) => c.owner === p && String(c.id) === String(id))) rejected++;
  }
  const slotOk = (s) => Number.isInteger(s) && s >= 0 && s < pl.hirePool.length;
  // One hire-pool decision a turn, as in the original: hire one crew or turn one away, not both.
  const fires = (payload.fires || []).filter(slotOk);
  pl.fires = fires.slice(0, 1);
  rejected += Math.max(0, (payload.fires || []).length - pl.fires.length);
  const hires = [];
  for (const h of payload.hires || []) {
    const ok = h && slotOk(h.slot) && !pl.fires.length && !hires.length &&
      Number.isInteger(h.district) && game.districts[h.district] && canHireInto(game, p, h.district);
    if (ok) hires.push({ slot: h.slot, district: h.district }); else rejected++;
  }
  pl.hires = hires;
  return rejected;
}

// ---------- rankings ----------


// ---------- per-seat view ----------

// A copy of the game containing only what seat p is allowed to know.
// p === null gives a spectator view (public information only).
export function viewFor(game, p) {
  const r = ranks(game);
  const over = !!game.over;
  const v = {
    version: game.version, turn: game.turn, scenario: game.scenario, timeLimit: game.timeLimit,
    difficulty: game.difficulty, over, winner: game.winner, me: p,
    rankLog: clone(game.rankLog || []),
    players: game.players.map((pl) => {
      if (pl.id === p || over) return { ...clone(pl), rank: r[pl.id] };
      return { id: pl.id, name: pl.name, color: pl.color, face: pl.face, human: pl.human, alive: pl.alive, home: pl.home, rank: r[pl.id] };
    }),
    districts: game.districts.map((d) => {
      const copy = clone(d);
      if (!over && d.owner !== p) {
        // Venue control in districts you don't hold is hidden (types are public).
        copy.venues = d.venues.map((ven) => (ven.type === 'hq'
          ? { type: 'hq', resist: 0, owned: true }
          : { type: ven.type, resist: VENUE_BY_ID[ven.type].resist, owned: false }));
      }
      return copy;
    }),
    crews: game.crews
      .filter((c) => over || c.owner === p || (p !== null && canSee(game, p, c)))
      .map((c) => (c.owner === p || over ? clone(c) : { ...clone(c), order: null, hiding: false })),
    seen: game.players.map((_, i) => (i === p ? clone(game.seen?.[i] || {}) : {})),
    events: (game.events || []).filter((e) => e.p === null || e.p === p).map(clone),
    combats: (game.combats || [])
      .map((rec) => ({ d: rec.d, hits: rec.hits.filter((h) => h.fromOwner === p || h.toOwner === p).map(clone) }))
      .filter((rec) => rec.hits.length),
  };
  // Seen markers must only reference crews actually present in the view.
  if (p !== null && v.seen[p]) {
    const ids = new Set(v.crews.map((c) => String(c.id)));
    for (const id of Object.keys(v.seen[p])) if (!ids.has(id)) delete v.seen[p][id];
  }
  return v;
}

export { TUNING, crewsIn, GEAR_BY_ID };

export { ranks };
