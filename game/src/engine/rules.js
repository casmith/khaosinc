import {
  STATS, CREWS, CREW_BY_ID, UNHIREABLE, GEAR, GEAR_BY_ID, WEAPON_TYPES, SLOT_OF,
  VENUES, VENUE_BY_ID, HQ_VENUE, SWEEP_WEIGHTS, BOSS_NAMES, BOSS_COLORS, BOSS_FACES, AI_FACES,
} from './data.js';
import { roll, chance, pick, shuffle } from './rng.js';

// Bump whenever a change alters how turns resolve (rules, tuning, AI, random draws): the server
// replays finished solo games to check them, and a game recorded under another version can't be
// replayed. tests/replay.test.mjs fails until this is bumped after such a change.
export const ENGINE_VERSION = 3;

// Every balance knob in one place.
export const TUNING = {
  size: 8,
  startCash: 20,
  maxCrews: 80,
  maxCrewsPerDistrict: 6,
  maxForce: 10,
  hireForceMin: 5,
  hireForceMax: 9,
  districtTax: 1,
  payoffCost: 3,
  payoffAmount: 3,
  tipoffAmount: 3,
  raidsToLose: 3,     // the third raid within the window loses the district and brings patrols
  raidWindow: 5,      // raids count if they happened this turn or in the 5 before it (6 turns)
  tolMin: 1,          // base tolerance + payoffs/tip-offs is clamped to this range, as in the original
  tolMax: 40,
  aiTipoffCash: 50,   // AI bosses only tip off a rival district while they have more cash than this
  copsMinTurns: 3,
  copsMaxTurns: 5,
  copPower: 25,       // patrol damage pool is copPower - armor, hits on 5+
  noLabTechCap: 5,
  studyScale: 0.5,
  collegeTechCap: 8,
};

export const ORDERS = {
  hustle:  { label: 'Hustle', phase: 'chaos', continuous: true, help: 'Shake down the district for cash. Raises heat.' },
  claim:   { label: 'Claim', phase: 'control', continuous: true, help: 'Seize control of the district.' },
  leanon:  { label: 'Lean on', phase: 'instant', continuous: true, target: 'venue', help: 'Pressure a venue in a district you own until it works for you.' },
  rest:    { label: 'Rest', phase: 'instant', continuous: true, help: 'Recover force.' },
  laylow:  { label: 'Lay low', phase: 'instant', continuous: true, help: 'Try to dodge attacks. Does not defend the district.' },
  study:   { label: 'Study', phase: 'instant', continuous: true, target: 'gear', help: 'Research new gear.' },
  payoff:  { label: 'Pay off', phase: 'instant', continuous: true, help: `Spend ${TUNING.payoffCost} cash to raise district tolerance for a while.` },
  tipoff:  { label: 'Tip off', phase: 'instant', continuous: true, help: 'Feed the patrols a tip. Lowers district tolerance.' },
  strike:  { label: 'Strike', phase: 'combat', target: 'crew', help: 'Attack a visible enemy crew here.' },
  buy:     { label: 'Buy gear', phase: 'transaction', target: 'gear', help: 'Purchase researched gear.' },
  handoff: { label: 'Hand off', phase: 'transaction', target: 'handoff', help: 'Give gear to another of your crews here.' },
  fence:   { label: 'Fence', phase: 'transaction', target: 'slot', help: 'Sell a piece of gear for half price.' },
  move:    { label: 'Move', phase: 'movement', target: 'district', help: 'Move to an adjacent district.' },
  disband: { label: 'Disband', phase: 'movement', help: 'Remove this crew from play.' },
};

// ---------- geometry ----------
export const idx = (x, y) => y * TUNING.size + x;
export const coords = (i) => [i % TUNING.size, Math.floor(i / TUNING.size)];
export const districtClass = (d) => d.tier + 2;
export const districtName = (i) => { const [x, y] = coords(i); return String.fromCharCode(65 + x) + (y + 1); };

export function neighbors(i) {
  const [x, y] = coords(i);
  const out = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue;
    const nx = x + dx, ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < TUNING.size && ny < TUNING.size) out.push(idx(nx, ny));
  }
  return out;
}

const START_SPOTS = [idx(1, 1), idx(6, 1), idx(1, 6), idx(6, 6), idx(0, 3), idx(7, 4)];
const HEART = [idx(3, 3), idx(4, 3), idx(3, 4), idx(4, 4)];

// ---------- setup ----------
// record: keep an order log (game.orderLog) so the game can be replayed from game.setup.
export function newGame({ seed = Date.now() | 0, scenario = 'wealth', timeLimit = 52, difficulty = 1, humans = 1, playerCount = 6, names = [], faces = [], ai = null, record = false } = {}) {
  const game = {
    version: 1, rng: seed | 0, seed, turn: 1, scenario, timeLimit, difficulty,
    over: false, winner: null, players: [], districts: [], crews: [], nextCrewId: 1,
    events: [], combats: [],
    engine: ENGINE_VERSION,
    setup: { seed, scenario, timeLimit, difficulty, humans, playerCount, names: [...names], faces: [...faces], ai: ai ? [...ai] : null },
  };
  if (record) game.orderLog = [];
  const spots = shuffle(game, START_SPOTS).slice(0, playerCount);

  const tiers = districtTiers(game);
  for (let i = 0; i < TUNING.size * TUNING.size; i++) {
    const tier = tiers[i];
    const pool = VENUES.filter((v) => v.tiers.includes(Math.min(4, tier)));
    const venues = shuffle(game, pool).slice(0, 3).map((v) => ({ type: v.id, resist: v.resist, owned: false }));
    game.districts.push({
      id: i, tier, tolerance: 15 - tier, tolAdj: 0,
      owner: null, venues, raids: [], cops: 0, heat: 0, heart: HEART.includes(i), startSpot: false,
    });
  }

  // Portraits: humans keep the face they picked (if valid and not already taken), AI bosses draw robots.
  const isHuman = (p) => (ai ? !ai[p] : p < humans);
  const taken = new Set();
  const humanFace = (p) => {
    const f = BOSS_FACES.includes(faces[p]) && !taken.has(faces[p]) ? faces[p] : BOSS_FACES.find((x) => !taken.has(x));
    taken.add(f); return f;
  };
  const robots = shuffle(game, AI_FACES);
  const faceOf = Array.from({ length: playerCount }, (_, p) => (isHuman(p) ? humanFace(p) : null));
  for (let p = 0, r = 0; p < playerCount; p++) if (!faceOf[p]) faceOf[p] = robots[r++ % robots.length];

  for (let p = 0; p < playerCount; p++) {
    const d = game.districts[spots[p]];
    d.owner = p; d.startSpot = true;
    d.venues[0] = { type: 'hq', resist: 0, owned: true };
    game.players.push({
      id: p, name: names[p] || (isHuman(p) ? (p === 0 ? 'You' : `Player ${p + 1}`) : BOSS_NAMES[p]),
      color: BOSS_COLORS[p], face: faceOf[p], human: isHuman(p), alive: true, cash: TUNING.startCash,
      known: Object.fromEntries(GEAR.filter((g) => g.study === 0).map((g) => [g.id, true])),
      study: {}, hirePool: [], hires: [], fires: [], points: 0, home: spots[p],
      stats: { earned: 0, spent: 0, damage: 0, casualties: 0, takeovers: 0, hides: 0 },
    });
    spawnCrew(game, p, 'prime-runners', spots[p], 10);
    refillHirePool(game, game.players[p]);
  }
  if (scenario === 'decapitate') {/* prime runners flagged at spawn */}
  updateVisibility(game);
  trackPeaks(game);
  logRanks(game);
  return game;
}

// District wealth, generated the way the original does it: 40 blobs of wealth dropped on a grid
// four times finer than the map, each blob three nested squares (2×2, 4×4, 6×6) adding 1 per layer,
// cells capped at 4. A district's tier is the average of its 4×4 cells, rounded half up, plus 1
// (1..5, the original's LO..UP; class = tier + 2 is the original's income code 3..7).
function districtTiers(game) {
  const n = TUNING.size * 4, grid = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let b = 0; b < 40; b++) {
    const cx = roll(game, n) - 1, cy = roll(game, n) - 1;
    for (let r = 1; r <= 3; r++) for (let x = cx - r; x < cx + r; x++) for (let y = cy - r; y < cy + r; y++) {
      if (x >= 0 && x < n && y >= 0 && y < n) grid[x][y] = Math.min(4, grid[x][y] + 1);
    }
  }
  return Array.from({ length: TUNING.size * TUNING.size }, (_, i) => {
    const x0 = (i % TUNING.size) * 4, y0 = Math.floor(i / TUNING.size) * 4;
    let sum = 0;
    for (let x = x0; x < x0 + 4; x++) for (let y = y0; y < y0 + 4; y++) sum += grid[x][y];
    return Math.floor((Math.floor(sum * 10 / 16) + 5) / 10) + 1;
  });
}

// Replay log: every decision that feeds a turn, in the order it was made. Entries are
// { t, p, o } (applyOrders payload) or { t, p, ai: 1 } (planAI). See replay.js.
export function logAction(game, entry) {
  if (game.orderLog) game.orderLog.push({ t: game.turn, ...entry });
}

// Career counters per player (pl.stats), kept for profiles and achievements. Older saves lack
// the newer keys, so they start at zero on first use.
const bump = (pl, k, n = 1) => { pl.stats[k] = (pl.stats[k] || 0) + n; };
const peak = (pl, k, v) => { if (v > (pl.stats[k] || 0)) pl.stats[k] = v; };
function trackPeaks(game) {
  for (const pl of game.players) {
    if (!pl.alive) continue;
    const owned = game.districts.filter((d) => d.owner === pl.id);
    peak(pl, 'peakDistricts', owned.length);
    peak(pl, 'peakCash', pl.cash);
    peak(pl, 'peakSupport', owned.reduce((s, d) => s + districtSupport(game, d.id), 0));
    if (pl.stats.minCash === undefined || pl.cash < pl.stats.minCash) pl.stats.minCash = pl.cash;
    // Den of Vice: a casino, a fight barge and a dive bar working for you at once.
    if (!pl.stats.denOfVice) {
      const types = new Set(owned.flatMap((d) => d.venues.filter((v) => v.owned).map((v) => v.type)));
      if (['casino', 'arena', 'dive'].every((t) => types.has(t))) pl.stats.denOfVice = 1;
    }
  }
}

export function spawnCrew(game, owner, type, district, force) {
  const c = {
    id: game.nextCrewId++, owner, type, district, force,
    gear: { weapon: null, armor: null, gadget: null },
    order: null, hiding: false,
  };
  game.crews.push(c);
  return c;
}

function refillHirePool(game, pl) {
  const turnCap = 5 + Math.floor(game.turn / 3);
  while (pl.hirePool.length < 3) {
    const options = CREWS.filter((c) => !UNHIREABLE.has(c.id) && !pl.hirePool.includes(c.id) && c.cost <= turnCap);
    pl.hirePool.push(pick(game, options).id);
  }
}

// ---------- derived values ----------
export const venueDef = (v) => (v.type === 'hq' ? HQ_VENUE : VENUE_BY_ID[v.type]);
export const crewsIn = (game, d, owner = null) => game.crews.filter((c) => c.district === d && (owner === null || c.owner === owner));

export function ownedVenues(game, d) {
  const dist = game.districts[d];
  if (dist.owner === null) return [];
  return dist.venues.filter((v) => v.owned).map(venueDef);
}

export function districtSupport(game, d) {
  return ownedVenues(game, d).reduce((s, v) => s + v.support, 0);
}

export function districtTolerance(game, d) {
  const dist = game.districts[d];
  return dist.tolerance + dist.tolAdj + ownedVenues(game, d).reduce((s, v) => s + v.heat, 0);
}

export function techCap(game, crew) {
  const def = CREW_BY_ID[crew.type];
  const venues = game.districts[crew.district].owner === crew.owner ? ownedVenues(game, crew.district) : [];
  const cap = venues.some((v) => v.special === 'lab') ? def.tech
    : venues.some((v) => v.special === 'college') ? TUNING.collegeTechCap : TUNING.noLabTechCap;
  return Math.min(def.tech, cap);
}

export function effective(game, crew) {
  const def = CREW_BY_ID[crew.type];
  const s = { ...def.base };
  for (const slot of ['weapon', 'armor', 'gadget']) {
    const g = crew.gear[slot] && GEAR_BY_ID[crew.gear[slot]];
    if (g) for (const [k, v] of Object.entries(g.mods)) s[k] += v;
  }
  if (game.districts[crew.district].owner === crew.owner) {
    for (const v of ownedVenues(game, crew.district)) for (const [k, val] of Object.entries(v.mods)) s[k] += val;
  }
  return s;
}

// Force scales performance: full at 10, ~55% at 1.

export function combatRating(game, crew) {
  const s = effective(game, crew);
  const w = crew.gear.weapon && GEAR_BY_ID[crew.gear.weapon];
  let bonus;
  if (!w) bonus = s.brawn + s.brawl + s.discipline;
  else if (w.type === 'melee') bonus = s.brawn;
  else if (w.type === 'blade') bonus = s.brawn + s.blades;
  else bonus = s.firearms;
  return s.attack + bonus;
}

export function upkeepOf(crew) { return CREW_BY_ID[crew.type].upkeep; }

export function gearPrice(game, gearId, district, owner) {
  const g = GEAR_BY_ID[gearId];
  const discount = game.districts[district].owner === owner && ownedVenues(game, district).some((v) => v.special === 'workshop');
  return discount ? Math.max(1, Math.ceil(g.price * 2 / 3)) : g.price;
}

export function canUseGear(game, crew, gearId) {
  return GEAR_BY_ID[gearId].tech <= CREW_BY_ID[crew.type].tech;
}

export function projectedIncome(game, p) {
  let tax = 0, venues = 0;
  for (const d of game.districts) if (d.owner === p) {
    tax += TUNING.districtTax;
    venues += ownedVenues(game, d.id).reduce((s, v) => s + v.cash, 0);
  }
  const upkeep = game.crews.filter((c) => c.owner === p).reduce((s, c) => s + upkeepOf(c), 0);
  return { tax, venues, upkeep, net: tax + venues - upkeep };
}

// ---------- visibility ----------
// Each turn, every player rolls once per enemy crew sharing a district.
// Detection is pooled per player per district: best perception, +1 per extra crew,
// plus a bonus for each extra crew with sharp eyes. Enemies with stealth <= score are seen.
export function detectionScore(game, p, d) {
  const per = crewsIn(game, d, p).map((c) => effective(game, c).perception).sort((a, b) => b - a);
  if (!per.length) return -Infinity;
  return per[0] + per.slice(1).reduce((s, v) => s + 1 + (v >= 10 ? Math.floor((v - 8) / 2) : 0), 0);
}

export function updateVisibility(game) {
  game.seen = game.players.map(() => ({}));
  for (const pl of game.players) {
    const scores = {};
    for (const t of game.crews) {
      if (t.owner === pl.id) continue;
      scores[t.district] ??= detectionScore(game, pl.id, t.district);
      if (effective(game, t).stealth <= scores[t.district]) game.seen[pl.id][t.id] = true;
    }
  }
}

export const canSee = (game, p, crew) => crew.owner === p || !!game.seen?.[p]?.[crew.id];

// ---------- order validation ----------
export function availableOrders(game, crew) {
  const d = game.districts[crew.district];
  const mine = d.owner === crew.owner;
  const out = ['hustle', 'rest', 'laylow', 'move', 'payoff', 'tipoff', 'disband'];
  if (!mine && d.cops === 0) out.push('claim');
  if (mine && d.venues.some((v) => !v.owned)) out.push('leanon');
  if (studyOptions(game, crew).length) out.push('study');
  if (buyOptions(game, crew).length) out.push('buy');
  if (Object.values(crew.gear).some(Boolean)) {
    out.push('fence');
    if (crewsIn(game, crew.district, crew.owner).length > 1) out.push('handoff');
  }
  if (game.crews.some((c) => c.district === crew.district && c.owner !== crew.owner && canSee(game, crew.owner, c))) out.push('strike');
  return out;
}

export const studyCost = (g) => Math.max(1, Math.round(g.study * TUNING.studyScale));

export function studyOptions(game, crew) {
  const pl = game.players[crew.owner];
  const cap = techCap(game, crew);
  return GEAR.filter((g) => !pl.known[g.id] && g.tech <= cap);
}

export function buyOptions(game, crew) {
  const pl = game.players[crew.owner];
  return GEAR.filter((g) => pl.known[g.id] && canUseGear(game, crew, g.id));
}

export function setOrder(game, crew, kind, target = null, continuous = false) {
  crew.order = kind ? { kind, target, continuous: continuous && !!ORDERS[kind].continuous } : null;
}

// One hire-pool decision a turn (as in the original): hiring replaces any other hire or turn-away.
export function hire(game, p, slot, district) {
  const pl = game.players[p];
  pl.hires = [{ slot, district }];
  pl.fires = [];
}

export function turnAway(game, p, slot) {
  const pl = game.players[p];
  pl.fires = pl.fires.includes(slot) ? [] : [slot];
  pl.hires = [];
}

export function cancelHire(game, p, slot) {
  const pl = game.players[p];
  pl.hires = pl.hires.filter((h) => h.slot !== slot);
}

export function canHireInto(game, p, d) {
  return game.districts[d].owner === p || crewsIn(game, d, p).length > 0;
}

// ---------- turn resolution ----------
function ev(game, p, text, d = null, kind = 'info') {
  game.events.push({ p, text, d, kind, turn: game.turn });
}

function addCash(game, p, amt) {
  const pl = game.players[p];
  pl.cash += amt;
  if (amt > 0) pl.stats.earned += amt; else pl.stats.spent -= amt;
}

const alive = (game, c) => c.force > 0 && game.crews.includes(c);

export function resolveTurn(game) {
  game.events = [];
  game.combats = [];
  game.blame = {}; // this turn's last rival to take a district or crew from each player
  const crews = game.crews.slice();
  for (const c of crews) c.hiding = false;
  const byPhase = (phase) => crews.filter((c) => alive(game, c) && c.order && ORDERS[c.order.kind].phase === phase);

  // Tolerance lags a turn, as in the original: this turn's raids are judged on the tolerance shown
  // when orders were given. The drift back toward normal, payoffs and tip-offs count from next turn.
  const tolerance = game.districts.map((d) => districtTolerance(game, d.id));
  for (const d of game.districts) { if (d.tolAdj > 0) d.tolAdj--; else if (d.tolAdj < 0) d.tolAdj++; }

  // --- Instant phase ---
  for (const c of byPhase('instant')) if (c.order) runInstant(game, c);
  for (const d of game.districts) d.tolAdj = Math.max(TUNING.tolMin - d.tolerance, Math.min(TUNING.tolMax - d.tolerance, d.tolAdj));
  // --- Chaos --- As in the original, hustle dice are rolled before the fighting, at pre-fight force,
  // and a third raid's patrols attack this same turn; the take is paid after transactions to crews still standing.
  const hustle = rollHustle(game, byPhase('chaos'), tolerance);
  // --- Combat phase ---
  runCombat(game, byPhase('combat'));
  // --- Transactions ---
  for (const c of byPhase('transaction')) if (alive(game, c) && c.order) runTransaction(game, c);
  payHustle(game, hustle);
  // --- Movement ---
  for (const c of byPhase('movement')) if (alive(game, c) && c.order) runMovement(game, c);
  // --- Control ---
  runClaims(game, byPhase('control'));

  // clear one-shot orders
  for (const c of game.crews) if (c.order && !c.order.continuous) c.order = null;

  // --- Hire phase ---
  for (const pl of game.players) runHires(game, pl);

  // --- Elimination ---
  for (const pl of game.players) {
    if (!pl.alive) continue;
    const hasCrew = game.crews.some((c) => c.owner === pl.id);
    const hasLand = game.districts.some((d) => d.owner === pl.id);
    const lostLt = game.scenario === 'decapitate' && !game.crews.some((c) => c.owner === pl.id && c.type === 'prime-runners');
    if ((!hasCrew && !hasLand) || lostLt) eliminate(game, pl);
  }
  delete game.blame;

  // --- Advance clock & upkeep for next turn ---
  game.turn += 1;
  for (const d of game.districts) {
    if (d.cops > 0) { d.cops--; if (d.cops === 0) ev(game, null, `Patrols withdraw from ${districtName(d.id)}.`, d.id); }
    d.raids = d.raids.filter((t) => t >= game.turn - TUNING.raidWindow);
  }
  for (const pl of game.players) {
    if (!pl.alive) continue;
    const inc = projectedIncome(game, pl.id);
    addCash(game, pl.id, inc.tax + inc.venues);
    addCash(game, pl.id, -inc.upkeep);
    if (game.scenario === 'heart') pl.points += HEART.filter((h) => game.districts[h].owner === pl.id).length;
    if (HEART.every((h) => game.districts[h].owner === pl.id)) bump(pl, 'heartWeeks');
  }
  trackPeaks(game);
  updateVisibility(game);
  checkVictory(game);
  logRanks(game);
  return game;
}

function eliminate(game, pl) {
  pl.alive = false;
  pl.outTurn = game.turn;
  const by = game.blame?.[pl.id];
  if (by !== undefined && by !== pl.id && game.players[by].alive) { pl.outBy = by; bump(game.players[by], 'eliminated'); }
  game.crews = game.crews.filter((c) => c.owner !== pl.id);
  for (const d of game.districts) if (d.owner === pl.id) loseDistrict(game, d);
  ev(game, null, `${pl.name} has been wiped off the map.`, null, 'big');
}

function loseDistrict(game, d) {
  d.owner = null;
  d.venues.forEach((v) => {
    if (v.type === 'hq') return;
    v.owned = false; v.resist = VENUE_BY_ID[v.type].resist;
  });
}

function runInstant(game, c) {
  const o = c.order, pl = game.players[c.owner], d = game.districts[c.district], s = effective(game, c);
  switch (o.kind) {
    case 'rest': {
      const gain = successes(game, Math.max(0, s.recover + 4), 5);
      const before = c.force;
      c.force = Math.min(TUNING.maxForce, c.force + gain);
      if (c.force >= TUNING.maxForce && o.continuous) c.order = null;
      if (c.force > before) ev(game, c.owner, `${crewLabel(c)} recover to force ${c.force}.`, c.district, 'minor');
      break;
    }
    case 'laylow': c.hiding = true; pl.stats.hides++; break;
    case 'payoff':
      if (pl.cash < TUNING.payoffCost) { ev(game, c.owner, `${crewLabel(c)} couldn't afford the payoff.`, c.district); break; }
      addCash(game, c.owner, -TUNING.payoffCost);
      bump(pl, 'payoffs');
      d.tolAdj += TUNING.payoffAmount;
      break;
    case 'tipoff': d.tolAdj -= TUNING.tipoffAmount; bump(pl, 'tipoffs'); break;
    case 'leanon': {
      const v = d.venues[o.target];
      if (d.owner !== c.owner || !v || v.owned) { c.order = null; break; }
      const push = successes(game, Math.max(0, s.sway + c.force), 5);
      v.resist = Math.max(0, v.resist - push);
      if (v.resist === 0) {
        v.owned = true;
        bump(pl, 'venuesTurned');
        if (o.continuous) c.order = null;
        ev(game, c.owner, `${VENUE_BY_ID[v.type].name} in ${districtName(d.id)} now works for you.`, d.id, 'good');
      }
      break;
    }
    case 'study': {
      const g = GEAR_BY_ID[o.target];
      if (!g || pl.known[g.id] || g.tech > techCap(game, c)) { c.order = null; break; }
      const pts = successes(game, Math.max(0, s.tinker + c.force), 6);
      pl.study[g.id] = (pl.study[g.id] ?? studyCost(g)) - pts;
      if (pl.study[g.id] <= 0) {
        pl.known[g.id] = true; delete pl.study[g.id];
        bump(pl, 'studied');
        for (const other of game.crews) if (other.owner === c.owner && other.order?.kind === 'study' && other.order.target === g.id) other.order = null;
        ev(game, c.owner, `Research complete: ${g.name}.`, null, 'good');
      }
      break;
    }
  }
}

function crewLabel(c) { return CREW_BY_ID[c.type].name; }

// Dice pool: roll n d6, count those >= t. Core of combat, healing and patrol damage.
export function successes(game, n, t = 5) {
  let hits = 0;
  for (let i = 0; i < n; i++) if (roll(game, 6) >= t) hits++;
  return hits;
}

// Pool = attacker force + combat rating - target armor; at least a quarter of the pool lands.
function strike(game, attacker, target, half = false) {
  const n = attacker.force + combatRating(game, attacker) - Math.max(0, effective(game, target).armor);
  if (n <= 0) return 0;
  const hits = successes(game, n, hitThreshold(game, attacker.owner));
  return half ? Math.floor(hits / 2) : Math.max(hits, Math.floor(n / 4));
}

// AI difficulty shifts how easily its crews land hits; humans always need 5+.
function hitThreshold(game, p) {
  if (game.players[p].human) return 5;
  return [6, 5, 4, 4][game.difficulty] ?? 5;
}

function isDisciplinedUnarmed(game, c) {
  return !c.gear.weapon && effective(game, c).discipline > 0;
}

function runCombat(game, attackers) {
  const pending = new Map(); // simultaneous: damage applied after all strikes and patrols
  const hurt = (c, dmg) => pending.set(c, (pending.get(c) || 0) + dmg);
  const dealt = new Map(); // crew -> { owner: damage } from rival crews, to credit kills
  const credit = (c, from, dmg) => { if (dmg > 0 && from.owner !== c.owner) { const m = dealt.get(c) || {}; m[from.owner] = (m[from.owner] || 0) + dmg; dealt.set(c, m); } };
  const record = (d) => { let r = game.combats.find((x) => x.d === d); if (!r) game.combats.push(r = { d, hits: [] }); return r; };
  for (const a of attackers) {
    const t = game.crews.find((c) => c.id === a.order.target);
    if (!t || t.district !== a.district || !canSee(game, a.owner, t)) continue;
    const rec = record(a.district);
    if (t.hiding && roll(game, 20) < effective(game, t).stealth + 14 - effective(game, a).perception) {
      rec.hits.push({ from: a.id, to: t.id, dmg: 0, evaded: true });
      bump(game.players[t.owner], 'dodges');
      continue;
    }
    const dmg = strike(game, a, t);
    hurt(t, dmg);
    credit(t, a, dmg);
    game.players[a.owner].stats.damage += dmg;
    rec.hits.push({ from: a.id, to: t.id, dmg });
    const freeHit = isDisciplinedUnarmed(game, a) && !isDisciplinedUnarmed(game, t);
    if (!t.hiding && !freeHit) {
      const back = strike(game, t, a, true);
      hurt(a, back);
      credit(a, t, back);
      rec.hits.push({ from: t.id, to: a.id, dmg: back, retaliation: true });
    }
  }
  runCops(game, hurt);
  // Stamp crew identity on each hit so reports survive deaths and fog of war, plus the target's
  // force before and after the hit so the battle view can draw health and deaths (fight damage
  // only; patrol drones hit separately).
  const byId = new Map(game.crews.map((c) => [c.id, c]));
  const left = new Map();
  for (const rec of game.combats) for (const hit of rec.hits) {
    const f = byId.get(hit.from), t = byId.get(hit.to);
    if (f) Object.assign(hit, { fromType: f.type, fromOwner: f.owner, fromForce: f.force });
    if (t) {
      const before = left.get(t.id) ?? t.force, after = Math.max(0, before - hit.dmg);
      left.set(t.id, after);
      Object.assign(hit, { toType: t.type, toOwner: t.owner, toForce: before, left: after });
    }
  }
  for (const [c, dmg] of pending) c.force -= Math.min(TUNING.maxForce, dmg);
  killDead(game, dealt);
}

function killDead(game, dealt) {
  for (const c of game.crews.filter((c) => c.force <= 0)) {
    game.players[c.owner].stats.casualties++;
    // The kill goes to whoever dealt it the most damage this turn (ties: lowest seat).
    const by = Object.entries(dealt.get(c) || {}).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    if (by) { bump(game.players[+by[0]], 'kills'); if (game.blame) game.blame[c.owner] = +by[0]; }
    ev(game, c.owner, `${crewLabel(c)} were wiped out in ${districtName(c.district)}.`, c.district, 'bad');
  }
  game.crews = game.crews.filter((c) => c.force > 0);
}

function runCops(game, hurt) {
  for (const d of game.districts) {
    if (d.cops <= 0) continue;
    for (const c of crewsIn(game, d.id)) {
      const hitChance = 115 - 5 * effective(game, c).stealth - (c.hiding ? 20 : 0);
      if (!chance(game, hitChance)) continue;
      const dmg = successes(game, Math.max(0, TUNING.copPower - effective(game, c).armor), 5);
      hurt(c, dmg);
      if (dmg) ev(game, c.owner, `Patrol drones hit ${crewLabel(c)} for ${dmg} in ${districtName(d.id)}.`, d.id, 'bad');
    }
  }
}

function runTransaction(game, c) {
  const o = c.order, pl = game.players[c.owner];
  if (o.kind === 'buy') {
    const g = GEAR_BY_ID[o.target];
    if (!g || !pl.known[g.id] || !canUseGear(game, c, g.id)) return;
    const price = gearPrice(game, g.id, c.district, c.owner);
    if (pl.cash < price) { ev(game, c.owner, `Not enough cash for ${g.name}.`, c.district); return; }
    addCash(game, c.owner, -price);
    bump(pl, 'gearBought');
    c.gear[SLOT_OF[g.type]] = g.id;
  } else if (o.kind === 'fence') {
    const id = c.gear[o.target];
    if (!id) return;
    c.gear[o.target] = null;
    addCash(game, c.owner, Math.floor(GEAR_BY_ID[id].price / 2));
    bump(pl, 'fenced');
  } else if (o.kind === 'handoff') {
    const { to, slots } = o.target || {};
    const r = game.crews.find((x) => x.id === to);
    if (!r || r.owner !== c.owner || r.district !== c.district) return;
    for (const slot of slots || []) {
      const id = c.gear[slot];
      if (!id) continue;
      if (!canUseGear(game, r, id)) { ev(game, c.owner, `${crewLabel(r)} can't handle ${GEAR_BY_ID[id].name}.`, c.district); continue; }
      [r.gear[slot], c.gear[slot]] = [id, r.gear[slot]];
    }
  }
}

// Hustle and raids, as in the original. Every hustling crew rolls class + hustle + force dice; a
// raid hits when the district's total from all bosses beats its tolerance (strictly), checked every
// turn for every district, so venues that push tolerance below zero bring raids on their own.
// Raids only cancel the take, until the third within the window: then the district goes neutral,
// its venues are lost and patrols move in. Raids while that window is still open extend the patrols.
function rollHustle(game, hustlers, tolerance) {
  const byD = {}, paid = [];
  for (const c of hustlers) (byD[c.district] ||= []).push(c);
  for (const d of game.districts) {
    d.heat = 0;
    d.raids = d.raids.filter((t) => t >= game.turn - TUNING.raidWindow);
    const rolls = (byD[d.id] || []).map((c) => [c, hustleRoll(game, c.owner, Math.max(0, districtClass(d) + effective(game, c).hustle + c.force))]);
    const take = {};
    for (const [c, pts] of rolls) take[c.owner] = (take[c.owner] || 0) + pts;
    for (const [p, pts] of Object.entries(take)) d.heat += heatOf(game, +p, d, pts);
    if (d.heat <= tolerance[d.id]) { paid.push([d, rolls]); continue; }
    const present = [...new Set(crewsIn(game, d.id).map((c) => c.owner))];
    for (const p of Object.keys(take)) bump(game.players[+p], 'raided');
    for (const p of present) ev(game, p, `Raid in ${districtName(d.id)}! Heat ${d.heat} beat tolerance ${tolerance[d.id]}. No take.`, d.id, 'bad');
    if (d.raids.length < TUNING.raidsToLose - 1) { d.raids.push(game.turn); continue; }
    const prev = d.owner;
    // A rival's district locked down by your crews' heat.
    if (prev !== null) for (const p of Object.keys(take)) if (+p !== prev) bump(game.players[+p], 'lockdowns');
    if (prev !== null) { loseDistrict(game, d); bump(game.players[prev], 'districtsLost'); ev(game, prev, `Too many raids: you lost ${districtName(d.id)}.`, d.id, 'bad'); }
    d.raids = Array(TUNING.raidsToLose - 1).fill(game.turn);
    d.cops += TUNING.copsMinTurns + roll(game, TUNING.copsMaxTurns - TUNING.copsMinTurns + 1) - 1;
    ev(game, null, `Patrol drones lock down ${districtName(d.id)}.`, d.id, 'big');
  }
  return paid;
}

// Each boss's take in a district is the successes of its hustlers still alive, halved (rounded
// down) where it doesn't own the district.
function payHustle(game, paid) {
  for (const [d, rolls] of paid) {
    const take = {};
    for (const [c, pts] of rolls) if (alive(game, c)) take[c.owner] = (take[c.owner] || 0) + pts;
    for (const [p, pts] of Object.entries(take)) addCash(game, +p, d.owner === +p ? pts : Math.floor(pts / 2));
  }
}

// AI difficulty changes the hustle roll as in the original: Pushover bosses roll a fifth fewer
// dice, Kingpin and Psychopath bosses hit on 4+ instead of 5+.
function hustleRoll(game, p, n) {
  if (game.players[p].human) return successes(game, n, 5);
  if (game.difficulty === 0) return successes(game, n - Math.floor(n / 5), 5);
  return successes(game, n, game.difficulty >= 2 ? 4 : 5);
}

// On Kingpin and Psychopath, only three quarters of an AI boss's take counts as heat in its own districts.
export function heatOf(game, p, d, pts) {
  if (!game.players[p].human && game.difficulty >= 2 && d.owner === p) return pts - Math.floor(pts / 4);
  return pts;
}

function runMovement(game, c) {
  if (c.order.kind === 'disband') { game.crews = game.crews.filter((x) => x !== c); return; }
  const to = c.order.target;
  if (!neighbors(c.district).includes(to)) return;
  if (crewsIn(game, to, c.owner).length >= TUNING.maxCrewsPerDistrict) {
    ev(game, c.owner, `${crewLabel(c)} couldn't fit into ${districtName(to)}.`, to); return;
  }
  c.district = to;
}

// Claims are deterministic: each side totals force + muscle. The owner defends with its
// non-hiding crews; challengers must also overcome the district's class + support.
const claimPower = (game, c) => c.force + effective(game, c).muscle;

function runClaims(game, claimers) {
  const byD = {};
  for (const c of claimers) {
    const d = game.districts[c.district];
    if (d.owner === c.owner || d.cops > 0) continue;
    ((byD[c.district] ||= {})[c.owner] ||= []).push(c);
  }
  for (const [di, sides] of Object.entries(byD)) {
    const d = game.districts[di];
    const bar = districtClass(d) + districtSupport(game, d.id);
    const results = Object.entries(sides).map(([p, list]) => ({ p: +p, net: list.reduce((s, c) => s + claimPower(game, c), 0) - bar }));
    if (d.owner !== null) {
      results.push({ p: d.owner, net: crewsIn(game, d.id, d.owner).filter((c) => !c.hiding).reduce((s, c) => s + claimPower(game, c), 0) });
    }
    const top = Math.max(...results.map((r) => r.net));
    const leaders = results.filter((r) => r.net === top);
    const win = leaders[roll(game, leaders.length) - 1];
    if (top > 0 && win.p !== d.owner) {
      const prev = d.owner;
      bump(game.players[win.p], 'claims');
      if (prev !== null) {
        loseDistrict(game, d);
        bump(game.players[prev], 'districtsLost');
        if (game.blame) game.blame[prev] = win.p;
        game.players[win.p].stats.takeovers++;
        ev(game, prev, `${game.players[win.p].name} took ${districtName(d.id)} from you!`, d.id, 'bad');
      }
      d.owner = win.p;
      for (const c of sides[win.p]) if (c.order?.kind === 'claim') c.order = null;
      ev(game, win.p, `You now control ${districtName(d.id)}.`, d.id, 'good');
    } else {
      for (const r of results) if (r.p !== d.owner || prevOwnerIsClaimer(sides, r.p)) ev(game, r.p, `Claim on ${districtName(d.id)} failed (${r.net + bar} vs ${bar + Math.max(0, top - r.net)}).`, d.id, 'minor');
    }
  }
}

const prevOwnerIsClaimer = (sides, p) => sides[p] !== undefined;

function runHires(game, pl) {
  if (!pl.alive) { pl.hires = []; return; }
  if (pl.fires.length) pl.hires = [];
  for (const slot of pl.fires.slice(0, 1)) pl.hirePool[slot] = null;
  const hired = [];
  for (const h of pl.hires.slice(0, 1)) {
    const def = CREW_BY_ID[pl.hirePool[h.slot]];
    if (!def) continue;
    const count = game.crews.filter((c) => c.owner === pl.id).length;
    if (count >= TUNING.maxCrews) { ev(game, pl.id, 'You cannot command any more crews.'); break; }
    if (def.cost > 0 && pl.cash < def.cost) { ev(game, pl.id, `Couldn't afford ${def.name}.`); continue; }
    if (!canHireInto(game, pl.id, h.district) || crewsIn(game, h.district, pl.id).length >= TUNING.maxCrewsPerDistrict) {
      ev(game, pl.id, `${def.name} had nowhere to report in ${districtName(h.district)}.`); continue;
    }
    addCash(game, pl.id, -def.cost);
    bump(pl, 'hired');
    if (!(pl.stats.crewTypes ||= []).includes(def.id)) pl.stats.crewTypes.push(def.id);
    spawnCrew(game, pl.id, def.id, h.district, TUNING.hireForceMin + roll(game, TUNING.hireForceMax - TUNING.hireForceMin + 1) - 1);
    ev(game, pl.id, `${def.name} joined you in ${districtName(h.district)}.`, h.district, 'good');
    hired.push(h.slot);
  }
  for (const s of hired) pl.hirePool[s] = null;
  pl.hirePool = pl.hirePool.filter(Boolean);
  pl.hires = []; pl.fires = [];
  refillHirePool(game, pl);
}

// ---------- scoring ----------
// Rank 1..n by scenario score; ties share a rank; eliminated players rank last.
export function ranks(game) {
  const entries = game.players.map((pl) => ({ id: pl.id, alive: pl.alive, s: pl.alive ? score(game, pl.id) : -Infinity }));
  const sorted = entries.slice().sort((a, b) => b.s - a.s);
  const out = {};
  for (const e of entries) out[e.id] = 1 + sorted.filter((x) => x.s > e.s).length;
  return out;
}

// Rankings history for the rankings chart: one entry per week, ranks only (scores can reveal cash).
function logRanks(game) {
  const r = ranks(game);
  (game.rankLog ||= []).push({ t: game.turn, r: game.players.map((p) => r[p.id]) });
}

export function score(game, p) {
  const pl = game.players[p];
  const districts = game.districts.filter((d) => d.owner === p).length;
  const support = game.districts.filter((d) => d.owner === p).reduce((s, d) => s + districtSupport(game, d.id), 0);
  switch (game.scenario) {
    case 'wealth': return pl.cash;
    case 'territory': case 'forty': return districts;
    case 'favor': return support;
    case 'sweep': { const w = SWEEP_WEIGHTS[game.timeLimit] || SWEEP_WEIGHTS[52]; return pl.cash + support * w.support + districts * w.district; }
    case 'heart': return pl.points;
    default: return districts;
  }
}

function checkVictory(game) {
  const living = game.players.filter((p) => p.alive);
  const finish = (winner) => { game.over = true; game.winner = winner; ev(game, null, winner === null ? 'Game over.' : `${game.players[winner].name} rules the tide.`, null, 'big'); };
  if (living.length <= 1) return finish(living[0]?.id ?? null);
  if (!game.players.some((p) => p.alive && p.human) && game.players.some((p) => p.human)) return finish(null);
  if (game.scenario === 'forty') { const w = living.find((p) => score(game, p.id) >= 40); if (w) return finish(w.id); }
  if (game.scenario === 'heart') { const w = living.find((p) => p.points >= 40); if (w) return finish(w.id); }
  if (SCENARIO_TIMED[game.scenario] && game.turn > game.timeLimit) {
    const best = living.reduce((a, b) => (score(game, b.id) > score(game, a.id) ? b : a));
    return finish(best.id);
  }
}

const SCENARIO_TIMED = { wealth: true, territory: true, favor: true, sweep: true };
export const turnDate = (t) => `${2071 + Math.floor((t - 1) / 52)}.${((t - 1) % 52) + 1}`;
