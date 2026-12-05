// BLACKTIDE — original content. Stat ranges are balanced against the reference
// analysis in /research, but every crew, item, venue and line of text here is new.

// Stat keys shared by crews, gear mods and venue mods.
export const STATS = [
  'attack', 'armor', 'stealth', 'perception',
  'hustle', 'muscle', 'recover', 'sway', 'tinker',
  'brawn', 'blades', 'firearms', 'brawl', 'discipline',
];

export const STAT_LABELS = {
  attack: 'Attack', armor: 'Armor', stealth: 'Stealth', perception: 'Perception',
  hustle: 'Hustle', muscle: 'Muscle', recover: 'Recover', sway: 'Sway', tinker: 'Tinker',
  brawn: 'Brawn', blades: 'Blades', firearms: 'Firearms', brawl: 'Brawl', discipline: 'Discipline',
};

const S = (o) => Object.fromEntries(STATS.map((k) => [k, o[k] ?? 0]));

// cost: hire price, upkeep: per turn (negative = earns), tech: max gear tech.
function crew(id, name, blurb, cost, upkeep, tech, stats) {
  return { id, name, blurb, cost, upkeep, tech, base: S(stats) };
}

export const CREWS = [
  crew('lieutenants', 'The Lieutenants', 'Your oldest, most loyal hands. They know where the bodies are.', 0, 0, 7,
    { attack: 1, armor: 1, stealth: 10, perception: 10, hustle: 1, muscle: 1 }),
  crew('driftwood', 'Driftwood Kids', 'Dockside runaways who work for a hot meal.', 0, 0, 1,
    { stealth: 5, perception: 5, muscle: -1, sway: -1 }),
  crew('lanterns', 'Lantern Choir', 'Candle-carrying pacifists. The crowds love them.', 1, 0, 0,
    { attack: -3, stealth: 10, perception: 7, muscle: 1, sway: 1 }),
  crew('bilge', 'Bilge Rats', 'They live under the flood gates and smell like it.', 1, 1, 2,
    { attack: 2, armor: 2, stealth: 9, perception: 7, brawn: 1 }),
  crew('couriers', 'Skiff Couriers', 'Canal runners who know every shortcut and every cop.', 1, 1, 2,
    { attack: 1, armor: 1, stealth: 7, perception: 10, hustle: 1 }),
  crew('rubber', 'Rubber Men', 'Circus leftovers. Almost impossible to put down, almost useless otherwise.', 1, 1, 1,
    { attack: -2, armor: 1, stealth: 8, perception: 8, recover: 9 }),
  crew('loudmouths', 'Loudmouths', 'Start a fight in an empty room. Great for business.', 3, 1, 4,
    { armor: 1, stealth: 9, perception: 7, hustle: 3 }),
  crew('anglers', 'Harbor Anglers', 'Fishermen with rifles and nothing left to lose.', 2, 1, 4,
    { attack: 2, armor: 2, stealth: 8, perception: 9, firearms: 2 }),
  crew('rivets', 'Rivet Gang', 'Shipyard welders who settle disputes with wrenches.', 2, 2, 2,
    { attack: 1, armor: 3, stealth: 5, perception: 7, sway: 2, brawn: 2 }),
  crew('saltwives', 'Salt Wives', 'Herbalists of the tide flats. Patch anyone up, for a price.', 2, 2, 5,
    { armor: 4, stealth: 7, perception: 10, recover: 4, sway: -1, tinker: 1 }),
  crew('paper', 'Paper Saints', 'Clerks who forge permits and file your enemies away.', 3, 2, 5,
    { attack: 2, armor: 2, stealth: 8, perception: 8, muscle: 2, sway: 2 }),
  crew('hullbreakers', 'Hullbreakers', 'Demolition divers. Strong as anchors, half as smart.', 3, 2, 3,
    { attack: 2, armor: 3, stealth: 6, perception: 6, sway: 3, brawn: 3, blades: -2 }),
  crew('greyhounds', 'Greyhounds', 'Pack hunters who move by night through the tunnels.', 4, 2, 3,
    { attack: 4, armor: 3, stealth: 10, perception: 7, hustle: 1, recover: 2, brawn: 3, firearms: -3 }),
  crew('cutters', 'Net Cutters', 'Old fishing-net gangs. Knife work is a family trade.', 4, 2, 6,
    { attack: 3, armor: 3, stealth: 9, perception: 9, muscle: 1, blades: 4, firearms: -4 }),
  crew('pinwheels', 'Pinwheel Boys', 'Firework-mad arsonists. Every job ends in sparks.', 4, 3, 7,
    { attack: 5, armor: 1, stealth: 5, perception: 7, hustle: 3, recover: 1, tinker: 1 }),
  crew('stillwater', 'Stillwater School', 'Quiet monks of the lower canals. Fists like hammers.', 6, 3, 0,
    { armor: 8, stealth: 9, perception: 9, hustle: -2, muscle: 1, recover: 2, brawn: 3, discipline: 6 }),
  crew('whisper', 'Whisper Market', 'Information brokers. They know your next move before you do.', 5, 3, 6,
    { attack: 1, armor: 1, stealth: 10, perception: 12, hustle: 3, muscle: 2, recover: 2, sway: 3 }),
  crew('deckhands', 'Iron Deckhands', 'Ex-navy boarding crews. Disciplined and expensive.', 6, 4, 10,
    { attack: 2, armor: 5, stealth: 5, perception: 8, muscle: 3, firearms: 3 }),
  crew('longshots', 'Longshots', 'Rooftop marksmen. You never see them, only the result.', 6, 4, 8,
    { attack: 1, armor: 5, stealth: 11, perception: 11, hustle: -2, muscle: -3, sway: -2, firearms: 8 }),
  crew('mirrors', 'Mirror Folk', 'Masters of disguise. Doors open for them.', 5, 3, 6,
    { attack: 1, armor: 1, stealth: 10, perception: 9, hustle: 2, muscle: 5, sway: 3 }),
  crew('scrappers', 'Scrapyard Sharks', 'Cybernetic junk-hunters bolted together from salvage.', 5, 3, 6,
    { attack: 3, armor: 5, stealth: 5, perception: 8, hustle: 3, recover: 1, brawn: 3 }),
  crew('tidecallers', 'Tidecallers', 'A flood cult. The faithful pay them tithes.', 5, 3, 3,
    { attack: -1, armor: 1, stealth: 10, perception: 12, hustle: 4, muscle: 2, recover: 2, sway: 4 }),
  crew('glasswork', 'Glassworks Lab', 'Chemists and tinkerers. Leave them alone and they build miracles.', 6, 2, 10,
    { attack: -3, armor: 1, stealth: 7, perception: 10, hustle: 1, tinker: 4, firearms: 3 }),
  crew('redlines', 'Redline Bikers', 'Hovercycle maniacs who own the causeways.', 4, 3, 6,
    { attack: 2, armor: 4, stealth: 6, perception: 8, hustle: 1, sway: 2, brawn: 1, firearms: 3, brawl: 1 }),
  crew('vultures', 'Ledger Vultures', 'Corporate raiders gone feral. Pure appetite.', 7, 5, 9,
    { armor: 1, stealth: 8, perception: 8, hustle: 5, muscle: 5, sway: 6 }),
  crew('thornknives', 'Thorn Knives', 'Sword society. Their oaths are carved into their arms.', 7, 3, 8,
    { attack: 1, armor: 5, stealth: 8, perception: 8, sway: 1, blades: 7, firearms: -3 }),
  crew('stormwall', 'Stormwall', 'Heavy assault mercenaries in salvaged power rigs.', 8, 5, 9,
    { attack: 6, armor: 4, stealth: 6, perception: 9, hustle: 4, muscle: 2, firearms: 2 }),
  crew('nightglass', 'Nightglass', 'Gene-edited assassins with no heat signature.', 7, 4, 7,
    { attack: 4, armor: 5, stealth: 12, perception: 8, hustle: 1, muscle: 3, recover: 2, brawn: 1, blades: 5, brawl: 1 }),
  crew('blackwater', 'Blackwater Order', 'High monks of the drowned temple. Do not provoke them.', 11, 6, 0,
    { armor: 13, stealth: 9, perception: 11, hustle: 3, recover: 3, brawn: 1, discipline: 12 }),
  crew('bankers', 'Moneylenders', 'Legitimate predators. Pay them nothing; they pay you.', 11, -1, 4,
    { attack: -2, armor: 1, stealth: 10, perception: 10, hustle: 3, sway: 3, brawn: -1 }),
  crew('phantoms', 'Phantom Feed', 'Hackers who rewrite bank ledgers from a flooded basement.', 15, -2, 8,
    { attack: -1, stealth: 9, perception: 14, hustle: 4, muscle: 1, sway: 2, tinker: 3, brawn: -2 }),
  crew('zeroline', 'Zeroline', 'Para-human shock troops. They thrive where everything burns.', 12, 7, 10,
    { attack: 7, armor: 8, stealth: 6, perception: 8, hustle: 5, muscle: 2, recover: 4, sway: 3, firearms: 5, brawl: 2 }),
];

export const CREW_BY_ID = Object.fromEntries(CREWS.map((c) => [c.id, c]));
// Crews that never show up in the hire pool.
export const UNHIREABLE = new Set(['lieutenants']);

// type: melee | blade | ranged | armor | gadget. study: research points needed (0 = known).
function gear(id, name, type, price, tech, study, mods, blurb) {
  return { id, name, type, price, tech, study, mods, blurb };
}

export const GEAR = [
  // melee
  gear('rebar', 'Rebar Club', 'melee', 1, 1, 0, { attack: 1, stealth: -2, hustle: 1 }, 'A length of iron with intentions.'),
  gear('chain', 'Anchor Chain', 'melee', 4, 3, 4, { attack: 3, stealth: -5, sway: 1 }, 'Heavy, loud, persuasive.'),
  gear('sonic', 'Sonic Maul', 'melee', 12, 6, 14, { attack: 8, stealth: -6, sway: 1 }, 'Rings like a bell. So does your skull.'),
  gear('arcpike', 'Arc Pike', 'melee', 22, 9, 26, { attack: 14, stealth: -9, recover: -1, muscle: 2 }, 'Electrified harpoon on a pole.'),
  // blade
  gear('knife', 'Gutting Knife', 'blade', 1, 1, 0, { attack: 1, perception: 1, hustle: 1 }, 'Every sailor carries one.'),
  gear('machete', 'Cane Machete', 'blade', 5, 3, 6, { attack: 3 }, 'Clears brush and arguments.'),
  gear('monoblade', 'Mono Blade', 'blade', 14, 6, 16, { attack: 8, stealth: -2, recover: 1 }, 'Molecule-thin edge.'),
  gear('plasmasaber', 'Plasma Saber', 'blade', 24, 9, 28, { attack: 14, muscle: 1 }, 'A blade of trapped lightning.'),
  // ranged
  gear('revolver', 'Rust Revolver', 'ranged', 2, 2, 0, { attack: 2 }, 'Six shots, most of them work.'),
  gear('scattergun', 'Scattergun', 'ranged', 5, 3, 5, { attack: 4, stealth: -5 }, 'Point it roughly that way.'),
  gear('carbine', 'Flood Carbine', 'ranged', 9, 5, 10, { attack: 6, stealth: -4 }, 'Waterproof, mudproof, regretproof.'),
  gear('railgun', 'Rail Rifle', 'ranged', 18, 7, 20, { attack: 11, stealth: -2, perception: 1 }, 'Magnetic slugs through three walls.'),
  gear('flamer', 'Brine Flamer', 'ranged', 20, 8, 24, { attack: 12, stealth: -9, hustle: 2 }, 'Burns even on water.'),
  gear('fusioncannon', 'Fusion Lance', 'ranged', 32, 10, 34, { attack: 18, stealth: -12, muscle: 3, sway: -2 }, 'Hand-held sunrise.'),
  // armor
  gear('oilskin', 'Oilskin Coat', 'armor', 1, 1, 0, { armor: 1, muscle: 1 }, 'Keeps the rain and a little lead out.'),
  gear('padding', 'Dock Padding', 'armor', 3, 2, 3, { armor: 3, stealth: -4 }, 'Cargo foam strapped on tight.'),
  gear('kevlar', 'Kevlar Weave', 'armor', 7, 4, 6, { armor: 4, stealth: -1 }, 'Light, quiet, dependable.'),
  gear('ghostcloak', 'Ghost Cloak', 'armor', 10, 5, 12, { armor: 1, stealth: 5, hustle: 1 }, 'Bends light around the wearer.'),
  gear('platearmor', 'Hull Plate', 'armor', 14, 6, 14, { armor: 7, stealth: -8, muscle: 1 }, 'Cut from a scuttled warship.'),
  gear('servorig', 'Servo Rig', 'armor', 20, 8, 22, { armor: 9, stealth: -10, hustle: 1, muscle: 2 }, 'Powered exoskeleton. Walks through walls.'),
  gear('ionfield', 'Ion Field', 'armor', 28, 9, 30, { armor: 10, stealth: -3, firearms: -1 }, 'A shimmer that turns bullets to vapor.'),
  // gadgets
  gear('softsoles', 'Soft Soles', 'gadget', 1, 1, 0, { stealth: 1 }, 'Silent shoes.'),
  gear('flash', 'Flash Badge', 'gadget', 3, 1, 0, { sway: 1 }, 'Looks official from a distance.'),
  gear('medkit', 'Field Medkit', 'gadget', 6, 3, 4, { recover: 3 }, 'Stitches, stims and saltwater.'),
  gear('smoke', 'Smoke Pellets', 'gadget', 8, 3, 6, { stealth: 2, perception: -1 }, 'Now you see me.'),
  gear('nightlens', 'Night Lenses', 'gadget', 8, 5, 8, { perception: 2, hustle: 1 }, 'See through fog and darkness.'),
  gear('toolkit', 'Tinker Kit', 'gadget', 7, 6, 10, { tinker: 5, recover: 1 }, 'Everything a genius needs.'),
  gear('sonar', 'Pocket Sonar', 'gadget', 10, 7, 12, { perception: 4 }, 'Pings every heartbeat in the block.'),
  gear('dreadhorn', 'Dread Horn', 'gadget', 10, 7, 12, { hustle: 2, muscle: 2, sway: 2, brawn: 1 }, 'Infrasound that makes people obey.'),
  gear('stabilizer', 'Bio Stabilizer', 'gadget', 18, 8, 18, { recover: 5, brawn: 1 }, 'Keeps your heart beating, mostly.'),
];

export const GEAR_BY_ID = Object.fromEntries(GEAR.map((g) => [g.id, g]));
export const WEAPON_TYPES = new Set(['melee', 'blade', 'ranged']);
export const SLOT_OF = { melee: 'weapon', blade: 'weapon', ranged: 'weapon', armor: 'armor', gadget: 'gadget' };

// tier: which district tiers the venue appears in (higher = richer districts).
// resist: Lean-on points needed. support/heat/cash: district effects once owned.
// special: 'lab' (research up to crew tech), 'college' (research up to tech 8), 'workshop' (gear 1/3 off).
function venue(id, name, tiers, resist, support, heat, cash, mods = {}, special = null) {
  return { id, name, tiers, resist, support, heat, cash, mods, special };
}

export const VENUES = [
  venue('boxing', 'Boxing Hall', [3, 4], 7, 1, 0, 1, { brawn: 1 }),
  venue('gardens', 'Rooftop Gardens', [3, 4], 5, 1, -1, 1),
  venue('aquarium', 'Old Aquarium', [3, 4], 4, 1, -1, 0, { tinker: 1 }),
  venue('exchange', 'Tide Exchange', [3, 4], 13, 2, -2, 5, { armor: 1, perception: 2 }),
  venue('lab', 'Desal Lab', [3, 4], 12, 1, 0, -2, { recover: 1, tinker: 5 }, 'lab'),
  venue('infirmary', 'Floating Infirmary', [3, 4], 15, 4, 0, 1, { armor: 1, recover: 6 }),
  venue('towers', 'Stilt Towers', [2, 3], 9, 2, 1, 1, { sway: 1 }),
  venue('offices', 'Customs House', [2, 3], 8, 1, -1, 2, { perception: 1 }),
  venue('college', 'Tech College', [2, 3], 8, 0, 0, -1, { tinker: 2 }, 'college'),
  venue('broadcast', 'Pirate Broadcast', [2, 3], 13, 2, 1, 2, { perception: 3, sway: 1 }),
  venue('shrine', 'Drowned Shrine', [2, 3], 16, 3, -2, 2, { stealth: 1, recover: 2, sway: 2, brawl: 2 }),
  venue('tenements', 'Tenements', [1, 2], 5, 1, 0, 0, { stealth: 1, hustle: 1 }),
  venue('clinic', 'Back Clinic', [1, 2], 9, 2, 0, 0, { recover: 3 }),
  venue('arena', 'Fight Barge', [1, 2], 11, 1, 2, 3),
  venue('casino', 'Riverboat Casino', [1, 2], 14, -1, 0, 6, { stealth: 1, hustle: 1 }),
  venue('workshop', 'Salvage Works', [1], 10, 0, 0, 1, {}, 'workshop'),
  venue('dive', 'Dive Bar', [1], 10, -2, 0, 2, { stealth: 1, hustle: 3, firearms: 1 }),
  venue('smuggler', 'Smuggler Tunnels', [1], 9, 0, 0, 1, { stealth: 3, hustle: 2 }),
  venue('lot', 'Flooded Lot', [1], 4, 0, 1, 0, { hustle: 1 }),
  venue('pier', 'Rotting Pier', [1], 4, 0, 0, 1),
  venue('incinerator', 'Burn Barge', [1], 6, 1, 0, 1, { recover: 1 }),
];

export const VENUE_BY_ID = Object.fromEntries(VENUES.map((v) => [v.id, v]));
export const HQ_VENUE = venue('hq', 'Safehouse', [], 0, 0, 2, 0);

export const SCENARIOS = {
  wealth:    { name: 'Fortune',  timed: true,  blurb: 'Most cash when time runs out.' },
  territory: { name: 'Empire',   timed: true,  blurb: 'Most districts held when time runs out.' },
  favor:     { name: 'Favor',    timed: true,  blurb: 'Most public support from owned venues when time runs out.' },
  sweep:     { name: 'Sweep',    timed: true,  blurb: 'Cash + support + districts, weighted by game length.' },
  lastboss:  { name: 'Last Boss Standing', timed: false, blurb: 'Eliminate every rival boss.' },
  forty:     { name: 'Forty',    timed: false, blurb: 'First to hold 40 districts.' },
  heart:     { name: 'Heart of the Tide', timed: false, blurb: 'Hold the four central districts; 1 point each per turn. First to 40.' },
  decapitate:{ name: 'Decapitate', timed: false, blurb: 'Only your Lieutenants matter. Lose them and you are out.' },
};

export const TIME_LIMITS = [26, 52, 104, 208];

export const SWEEP_WEIGHTS = {
  26: { support: 10, district: 30 },
  52: { support: 30, district: 100 },
  104: { support: 75, district: 250 },
  208: { support: 300, district: 1000 },
};

export const BOSS_NAMES = ['You', 'Madame Kreel', 'The Ferryman', 'Iso Varga', 'Old Coin', 'Sister Hush'];
export const BOSS_COLORS = ['#3ee6c1', '#ff5d73', '#ffb547', '#8f7bff', '#5db4ff', '#e070ff'];
