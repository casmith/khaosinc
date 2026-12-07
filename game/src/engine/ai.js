import { CREW_BY_ID, GEAR_BY_ID, VENUE_BY_ID } from './data.js';
import {
  TUNING, crewsIn, effective, combatRating, availableOrders, studyOptions, buyOptions, setOrder, hire,
  neighbors, canSee, districtTolerance, canHireInto, projectedIncome, upkeepOf, gearPrice, coords, logAction,
} from './rules.js';
import { roll, chance } from './rng.js';

// Difficulty: 0 easy .. 3 brutal. Higher = more aggression and better spending discipline.
export function planAI(game, p) {
  logAction(game, { p, ai: 1 });
  const pl = game.players[p];
  if (!pl.alive) return;
  const diff = game.difficulty;
  const mine = game.crews.filter((c) => c.owner === p);
  const hustleSlots = {}; // district -> expected heat already planned

  // Strongest first so the best fighters pick targets first.
  mine.sort((a, b) => combatRating(game, b) - combatRating(game, a));
  for (const c of mine) {
    if (c.order?.continuous && stillSensible(game, c)) continue;
    decide(game, c, diff, hustleSlots);
  }
  planHires(game, pl, diff);
}

function stillSensible(game, c) {
  const k = c.order.kind;
  if (k === 'rest') return c.force < TUNING.maxForce;
  if (k === 'leanon' || k === 'study') return availableOrders(game, c).includes(k);
  return false; // re-evaluate everything else each turn
}

function decide(game, c, diff, hustleSlots) {
  const p = c.owner, pl = game.players[p];
  const d = game.districts[c.district];
  const s = effective(game, c);
  const opts = availableOrders(game, c);

  if (c.force <= 3 + (diff < 2 ? 1 : 0)) return setOrder(game, c, 'rest', null, true);

  // Fight visible enemies when we have the edge.
  if (opts.includes('strike')) {
    const foes = game.crews.filter((e) => e.district === c.district && e.owner !== p && canSee(game, p, e));
    const mineR = combatRating(game, c);
    const target = foes.sort((a, b) => a.force - b.force)[0];
    const aggression = 0.6 + diff * 0.25;
    if (target && mineR * aggression >= effective(game, target).armor * 0.8 + combatRating(game, target) * 0.4) {
      return setOrder(game, c, 'strike', target.id);
    }
    if (c.force < 7) return setOrder(game, c, 'laylow');
  }

  // Gear up when rich.
  const weaponless = !c.gear.weapon, armorless = !c.gear.armor;
  if ((weaponless || armorless) && opts.includes('buy') && pl.cash > 30 + 10 * mineCount(game, p) / 4) {
    const wanted = buyOptions(game, c)
      .filter((g) => (weaponless && ['melee', 'blade', 'ranged'].includes(g.type)) || (armorless && g.type === 'armor'))
      .filter((g) => gearPrice(game, g.id, c.district, p) <= pl.cash * 0.4)
      .sort((a, b) => gearValue(game, c, b) - gearValue(game, c, a))[0];
    if (wanted) return setOrder(game, c, 'buy', wanted.id);
  }

  // Take the ground we stand on.
  if (opts.includes('claim') && s.muscle >= -1) {
    const friends = crewsIn(game, c.district, p).length;
    if (d.owner === null || friends >= 2 || s.muscle >= 2) return setOrder(game, c, 'claim', null, true);
  }

  // Bring venues under control.
  if (opts.includes('leanon') && (s.sway >= 1 || chance(game, 30))) {
    const choices = d.venues.map((v, i) => ({ v, i })).filter(({ v }) => !v.owned);
    choices.sort((a, b) => venueValue(b.v) - venueValue(a.v));
    if (choices.length) return setOrder(game, c, 'leanon', choices[0].i, true);
  }

  // Scholars research.
  if (opts.includes('study') && s.tinker >= 2) {
    const target = Object.keys(pl.study)[0] && GEAR_BY_ID[Object.keys(pl.study)[0]];
    const choices = studyOptions(game, c);
    const pickG = (target && choices.includes(target)) ? target : choices.sort((a, b) => a.study - b.study)[0];
    if (pickG) return setOrder(game, c, 'study', pickG.id, true);
  }

  // Hustle if the district can take the heat.
  const expected = Math.max(0, (d.tier + 2 + s.hustle + c.force) / 3);
  const planned = hustleSlots[c.district] || 0;
  if (s.hustle >= 0 && planned + expected <= districtTolerance(game, c.district) - (diff >= 2 ? 1 : 3)) {
    hustleSlots[c.district] = planned + expected;
    return setOrder(game, c, 'hustle');
  }

  // Otherwise expand: move toward the most attractive neighbor.
  const near = neighbors(c.district)
    .filter((n) => crewsIn(game, n, p).length < TUNING.maxCrewsPerDistrict && game.districts[n].cops === 0)
    .map((n) => ({ n, v: districtValue(game, n, p) + roll(game, 3) }))
    .sort((a, b) => b.v - a.v);
  if (near.length && (d.owner === p || near[0].v > 4)) return setOrder(game, c, 'move', near[0].n);

  if (c.force < TUNING.maxForce) return setOrder(game, c, 'rest', null, true);
  return setOrder(game, c, 'hustle');
}

function mineCount(game, p) { return game.crews.filter((c) => c.owner === p).length; }

function gearValue(game, c, g) {
  const m = g.mods;
  return (m.attack || 0) * 2 + (m.armor || 0) * 2 + (m.hustle || 0) + (m.muscle || 0) + (m.sway || 0) - g.price * 0.2;
}

function venueValue(v) {
  const def = VENUE_BY_ID[v.type];
  return def.cash * 3 + def.support + (def.special ? 3 : 0) - def.resist * 0.2;
}

function districtValue(game, n, p) {
  const d = game.districts[n];
  let v = 0;
  if (d.owner === null) v += 6 + d.tier;
  else if (d.owner !== p) v += 4;
  if (d.heart && game.scenario === 'heart') v += 8;
  const enemies = game.crews.filter((e) => e.district === n && e.owner !== p && canSee(game, p, e)).length;
  return v - enemies * 2;
}

function planHires(game, pl, diff) {
  const p = pl.id;
  const count = mineCount(game, p);
  if (count >= TUNING.maxCrews) return;
  const inc = projectedIncome(game, p);
  const reserve = 10 + Math.max(0, -inc.net) * 4;
  const spots = game.districts.filter((d) => canHireInto(game, p, d.id) && crewsIn(game, d.id, p).length < TUNING.maxCrewsPerDistrict);
  if (!spots.length) return;
  // Prefer frontier districts: ones next to unowned ground.
  spots.sort((a, b) => frontier(game, b.id, p) - frontier(game, a.id, p));
  let budget = pl.cash - reserve;
  const ranked = pl.hirePool.map((id, slot) => ({ slot, def: CREW_BY_ID[id] }))
    .sort((a, b) => crewValue(b.def) / (b.def.cost + 3) - crewValue(a.def) / (a.def.cost + 3));
  let hires = 0;
  for (const { slot, def } of ranked) {
    if (hires >= 1) break;   // one hire-pool decision a turn
    if (def.cost > budget || (def.upkeep > 0 && inc.net - def.upkeep < -2 && pl.cash < 60)) continue;
    hire(game, p, slot, spots[hires % spots.length].id);
    budget -= def.cost;
    hires++;
  }
  if (!hires && chance(game, 30)) {
    const worst = ranked[ranked.length - 1];
    if (worst) pl.fires = [worst.slot];
  }
}

function frontier(game, d, p) {
  return neighbors(d).filter((n) => game.districts[n].owner !== p).length;
}

function crewValue(def) {
  const b = def.base;
  return b.attack + b.armor + b.hustle * 2 + b.muscle * 1.5 + b.sway + Math.max(b.firearms, b.blades, b.brawl, b.discipline) * 0.6 + 3 - def.upkeep * 2;
}
