// The in-game manual: how to play, every stat and what it does, orders and places, and a guide for
// Chaos Overlords players. Numbers and formulas here mirror src/engine/rules.js; keep them in step.
import { TUNING } from '../engine/rules.js';

export const HELP_TABS = { play: 'How to play', stats: 'Stats', orders: 'Orders & places', co: 'Coming from Chaos Overlords' };

const T = TUNING;
const dice = '<i>Dice</i> means a pool of six-sided dice: each die that rolls 5 or 6 is a success unless noted.';

const PLAY = `
<p>You're one of six bosses carving up a drowned city: an 8×8 grid of districts. Hire crews, give each one an
order every week, and grow until you meet the scenario's goal. Everyone plans at the same time; nobody sees
anyone else's orders until the week resolves.</p>
<h3>A week</h3>
<p>When everyone ends their turn, orders resolve in phases, in this order:</p>
<ol>
  <li><b>Instant</b>: Rest, Lay low, Lean on, Study, Pay off, Tip off.</li>
  <li><b>Hustle rolls</b>: hustlers roll at their force before any fighting, and raids are decided.</li>
  <li><b>Strikes</b>: every Strike, plus patrol drones in locked-down districts. Damage is simultaneous: a crew
    knocked to zero still gets its hits in, and falls when the phase ends.</li>
  <li><b>Transactions</b>: Buy gear, Hand off, Fence.</li>
  <li><b>Hustle pay</b>: hustlers still standing get their take.</li>
  <li><b>Movement</b>: Move, Disband.</li>
  <li><b>Claims</b>: districts change hands.</li>
  <li><b>Hires</b>: a crew you hired arrives; a turned-away crew is replaced.</li>
</ol>
<p>Then upkeep is paid, district tax and venue cash come in, and the fights you were in play out one sector at
a time before the week's report.</p>
<h3>Money</h3>
<p><b>Hustle</b> is your main income. Each district you own pays $${T.districtTax} a week, and venues you control pay
their listed cash. Every crew costs its <b>upkeep</b> each week. You start with $${T.startCash}.</p>
<h3>Heat and raids</h3>
<p>Every success a hustler rolls adds 1 <b>heat</b> to its district that week, from every boss hustling there. Heat
doesn't carry over: each week starts from zero. If the week's heat beats the district's <b>tolerance</b>, there's a
raid and nobody hustling there gets paid. The ${T.raidsToLose === 3 ? 'third' : `${T.raidsToLose}th`} raid within ${T.raidWindow + 1} weeks
(this one and the ${T.raidWindow} before) costs the owner the district and its venues, and patrol drones lock it down for
${T.copsMinTurns}–${T.copsMaxTurns} weeks. Any raid in the ${T.raidWindow} weeks after that keeps them there another
${T.copsMinTurns}–${T.copsMaxTurns}. Drones attack every crew in the district and nobody can claim it. A district whose
venues drag its tolerance below zero gets raided even when nobody hustles there.</p>
<h3>Territory</h3>
<p><b>Claim</b> a district to own it. Owning it pays tax, lets your crews <b>Lean on</b> its venues, and gives your
crews there the bonuses of the venues you control. Venues also add <b>support</b>, which makes the district
harder for rivals to claim.</p>
<h3>Seeing rivals</h3>
<p>You only see rival crews that your crews in the same district can spot (see Perception and Stealth). You
can only Strike crews you can see.</p>
<h3>Hiring</h3>
<p>Three crews are for hire. Drag one from the <b>Hire</b> tab onto a district you own or have crews in; it
arrives next week with force ${T.hireForceMin}–${T.hireForceMax}. ✕ turns a crew away and a new one is offered next week.
You get one hire <i>or</i> one turn-away a week. At most ${T.maxCrewsPerDistrict} of your crews fit in a district, ${T.maxCrews} overall.</p>
<h3>Controls</h3>
<p>Click a district to see it. Drag a crew card, or the crew badge on a district (all your crews there),
onto a neighbouring district to order a move. Drop a crew card on one of the district's venue cards to have it <b>Lean on</b> that venue every week until it turns. On touch screens, press and hold a card briefly before dragging.</p>
<p>For more room, press <b>⤢ Expand</b> on a district (or click it twice on the map) to open the sector view: your crews, the
rivals spotted there, the eight neighbouring districts and the venues side by side. Drop one of your crews on a rival to order a
<b>Strike</b> on it; each rival lists who is striking it, with ✕ to call that off. Drop a crew on a neighbour to move there, or click
a neighbour to look at that district instead. Esc or a click outside closes it.</p>
<p>
Continuous orders (marked with ⟳) repeat every week until done or changed.
Each district shows its venues as symbols along the bottom of its square: lit when they work for the district's
owner, dim when they don't, and a flag in the boss's colour for a safehouse. The <b>Find</b> tab marks the venues you
pick on every district, each with its own colour and symbol.
The <b>Research</b> button in the top bar opens every piece of gear by category: what each item gives (and takes away),
what it costs to buy and to research, how far along your research is, and which of your crews can use it. From there
you can set a crew to Study an item, or Buy one you already know.</p>`;

// [name, original name, what it does, where it matters]
const STATS = [
  ['Force', 'Force', `A crew's strength and health, from 1 to ${T.maxForce}. Damage takes force away; at 0 the crew is wiped out.
    Force is added to almost every roll: strikes, hustle, claims, Lean on and Study, so a hurt crew does everything worse.`,
    `Hired crews start at ${T.hireForceMin}–${T.hireForceMax}. <b>Rest</b> brings it back up.`],
  ['Attack', 'Combat', `Added to your strike pool. Strike pool = force + attack + weapon skill − the target's armor.
    Each success is 1 damage, and a strike always lands at least a quarter of its pool (rounded down).`, 'Strikes and return fire.'],
  ['Armor', 'Defense', `Subtracted from the pool of every crew that strikes you, and from patrol drones'
    attack (drones roll ${T.copPower} − armor dice).`, 'Being struck, patrol drones.'],
  ['Stealth', 'Stealth', `Rivals see your crew only if its stealth is no higher than their detection score in that
    district. While laying low, an attacker misses if a d20 rolls under stealth + 14 − the attacker's perception.
    Patrol drones hit a crew with a chance of 115 − 5 × stealth percent (20 less while laying low).`,
    'Hiding from rivals, dodging strikes, dodging drones.'],
  ['Perception', 'Detect', `Your detection score in a district is the best perception among your crews there, plus 1
    for each other crew of yours there, plus extra for sharp-eyed ones (perception 10+ adds (perception − 8) ÷ 2 more).
    Rival crews with stealth at or below the score are seen. Perception also cuts a laying-low target's chance to dodge you.`,
    'Spotting rivals so you can strike them.'],
  ['Hustle', 'Chaos', `Hustle rolls district class + hustle + force dice. Each success is $1 in a district you own, $0.50
    (rounded down for each boss) in anyone else's, and 1 heat. District class is its tier + 2, so richer districts pay more.`,
    'Hustle orders.'],
  ['Muscle', 'Control', `Claim power = force + muscle. Challengers add up their claim power and subtract the district's
    class + support; the owner adds up the claim power of its crews there that aren't laying low. The highest total
    above zero takes the district (ties are random). No dice: it's a straight comparison.`, 'Claims and defending districts.'],
  ['Recover', 'Heal', 'Rest rolls recover + 4 dice; each success restores 1 force, up to the maximum.', 'Rest orders.'],
  ['Sway', 'Influence', `Lean on rolls sway + force dice; each success takes 1 off the venue's resistance. At 0 the
    venue works for you.`, 'Lean on orders.'],
  ['Tinker', 'Research', `Study rolls tinker + force dice, and only 6s count; each 6 is a point toward the gear's research
    cost. Crews studying the same gear pool their points.`, 'Study orders.'],
  ['Brawn', 'Strength', 'Added to your strike pool when you fight unarmed, or with a melee or blade weapon.', 'Strikes.'],
  ['Blades', 'Blade', 'Added to your strike pool when you carry a blade weapon (on top of brawn).', 'Strikes.'],
  ['Firearms', 'Range', 'Added to your strike pool when you carry a ranged weapon (instead of brawn).', 'Strikes.'],
  ['Brawl', 'Fighting', 'Added to your strike pool when you fight unarmed (with brawn and discipline).', 'Strikes.'],
  ['Discipline', 'Martial arts', `Added to your strike pool when unarmed. A crew with discipline above 0 and no weapon
    takes no return fire from its strikes, unless the target is a disciplined, unarmed fighter too.`, 'Strikes.'],
  ['Tech', 'Tech level', `The highest-tech gear the crew can use, and how far it can research: up to tech ${T.noLabTechCap} normally,
    ${T.collegeTechCap} in a district where you control a Tech College, and its full tech with a Desal Lab.`, 'Buying gear, Study.'],
  ['Cost', 'Cost', 'Cash paid once when the crew is hired. With negative cash you can only hire crews that cost $0.', 'Hiring.'],
  ['Upkeep', 'Upkeep', 'Cash paid every week while you keep the crew (negative upkeep earns money).', 'Every week.'],
];

const STATS_HTML = `
<p>A crew's stats are its base stats, plus the gear it carries, plus the venues you control <b>in the district it's
standing in</b> (only in districts you own). The crew card's <b>stats</b> button shows the totals. ${dice}</p>
<table class="helptable"><tr><th>Stat</th><th>Chaos Overlords</th><th>What it does</th><th>Matters for</th></tr>
${STATS.map(([n, o, what, where]) => `<tr><td><b>${n}</b></td><td class="dim">${o}</td><td>${what}</td><td class="dim">${where}</td></tr>`).join('')}
</table>
<h3>Return fire</h3>
<p>A struck crew hits back at once with its own strike pool, but only half its successes count (rounded down) and the
quarter-of-the-pool minimum doesn't apply. Crews laying low don't hit back, and neither does anyone struck by a
disciplined unarmed fighter (unless they're one too).</p>
<h3>Weapons</h3>
<p>One weapon, one armor and one gadget per crew. A weapon's type decides which skill joins attack: <b>melee</b>
uses brawn, <b>blade</b> uses brawn + blades, <b>ranged</b> uses firearms, and no weapon uses brawn + brawl +
discipline.</p>`;

const ORDERS_HTML = `
<table class="helptable"><tr><th>Order</th><th>Chaos Overlords</th><th>What it does</th></tr>
<tr><td><b>Hustle</b> ⟳</td><td class="dim">Chaos</td><td>Earn cash and heat in the district (see Hustle). Works anywhere, pays double in your own districts.</td></tr>
<tr><td><b>Claim</b> ⟳</td><td class="dim">Control</td><td>Try to take the district (see Muscle). Can't claim during a drone lockdown.</td></tr>
<tr><td><b>Lean on</b> ⟳</td><td class="dim">Influence</td><td>Pressure a venue in a district you own until it works for you (see Sway).</td></tr>
<tr><td><b>Rest</b> ⟳</td><td class="dim">Heal</td><td>Recover force (see Recover). Stops by itself at full force.</td></tr>
<tr><td><b>Lay low</b> ⟳</td><td class="dim">Hide</td><td>Strikes against the crew may miss and drones hit it less, but it doesn't hit back and doesn't count when defending a claim.</td></tr>
<tr><td><b>Study</b> ⟳</td><td class="dim">Research</td><td>Research gear so you can buy it (see Tinker and Tech).</td></tr>
<tr><td><b>Pay off</b> ⟳</td><td class="dim">Bribe</td><td>Spend $${T.payoffCost} to raise the district's tolerance by ${T.payoffAmount}, from next week. The bonus fades by 1 a week.</td></tr>
<tr><td><b>Tip off</b> ⟳</td><td class="dim">Snitch</td><td>Lower the district's tolerance by ${T.tipoffAmount} from next week (fading by 1 a week), to get rivals raided.</td></tr>
<tr><td><b>Strike</b></td><td class="dim">Attack</td><td>Attack one rival crew you can see in the same district.</td></tr>
<tr><td><b>Buy gear</b></td><td class="dim">Equip</td><td>Buy researched gear the crew can use; it replaces whatever was in that slot.</td></tr>
<tr><td><b>Hand off</b></td><td class="dim">Give</td><td>Swap gear with another of your crews in the same district.</td></tr>
<tr><td><b>Fence</b></td><td class="dim">Sell</td><td>Sell a piece of gear for half its price.</td></tr>
<tr><td><b>Move</b></td><td class="dim">Move</td><td>Move to a neighbouring district (diagonals count).</td></tr>
<tr><td><b>Disband</b></td><td class="dim">Terminate</td><td>Let the crew go for good; no more upkeep.</td></tr>
</table>
<h3>Districts</h3>
<p><b>Tier</b> (◆ to ◆◆◆◆◆) is how rich a district is. Wealth is scattered across the city in clumps, so rich
and poor districts sit side by side. <b>Class</b> = tier + 2, and is added
to hustle dice and to what a challenger must overcome to claim it. <b>Tolerance</b> starts at ${15} − tier and moves
with Pay off, Tip off and venues (Pay off and Tip off can't take it past ${T.tolMin}–${T.tolMax} before venues). The tolerance
shown is the one this week's hustling is judged against; Pay off and Tip off change it from next week. <b>Support</b> is the total from venues the owner controls. <b>Raids</b> counts raids in
the last ${T.raidWindow + 1} weeks; the ${T.raidsToLose === 3 ? 'third' : `${T.raidsToLose}th`} costs the owner the district.</p>
<h3>Venues</h3>
<p>Each district has up to three venues; a boss's home district has a Safehouse in place of one. Lean on a venue to
control it, then it gives (as listed on its card): <b>$</b> cash a week, <b>support</b> for the district, <b>tol</b>
(added to tolerance), stat bonuses for your crews in that district, and sometimes a special:
<b>lab</b> (research up to the crew's full tech), <b>college</b> (research up to tech ${T.collegeTechCap}) or
<b>workshop</b> (gear a third off). If you lose the district, its venues reset.</p>`;

const CO_HTML = `
<p>Khaos, Inc. is built on the same bones as <i>Chaos Overlords</i>: simultaneous orders, crews with the same base
numbers, the same 8×8 city. Most things are renamed, and several rules work differently. If you know the original,
this is what to relearn.</p>
<h3>Renamed</h3>
<table class="helptable"><tr><th>Chaos Overlords</th><th>Khaos, Inc.</th></tr>
<tr><td>Gangs</td><td>Crews</td></tr><tr><td>Sectors</td><td>Districts</td></tr><tr><td>Sites</td><td>Venues</td></tr>
<tr><td>Right Hands</td><td>Prime Runners</td></tr><tr><td>Cops / crackdown</td><td>Patrol drones / lockdown</td></tr>
<tr><td>Chaos, Control, Influence, Heal, Hide, Research, Bribe, Snitch, Attack, Equip, Give, Sell, Terminate</td>
  <td>Hustle, Claim, Lean on, Rest, Lay low, Study, Pay off, Tip off, Strike, Buy gear, Hand off, Fence, Disband</td></tr>
<tr><td>Combat, Defense, Detect, Chaos, Control, Heal, Influence, Research, Strength, Blade, Range, Fighting, Martial arts</td>
  <td>Attack, Armor, Perception, Hustle, Muscle, Recover, Sway, Tinker, Brawn, Blades, Firearms, Brawl, Discipline</td></tr>
</table>
<p>Every crew's cost, upkeep, tech and stats are the original gang's numbers, one for one, under the new names.</p>
<h3>The same</h3>
<ul>
<li>Three crews for hire; one hire <i>or</i> one turn-away a week. Hires arrive next week with force ${T.hireForceMin}–${T.hireForceMax}.</li>
<li>Up to ${T.maxCrewsPerDistrict} crews per district and ${T.maxCrews} overall; $${T.startCash} to start; $${T.districtTax} a week per district owned.</li>
<li>Hustle, heat and raids: each crew rolls class + hustle + force, tolerance is 15 − tier, the third raid in
  ${T.raidWindow + 1} weeks costs the district, and AI bosses get the original's hustle edge on harder settings.</li>
<li>Simultaneous damage, and the order phases as the game actually runs them: instant, hustle rolls and raids, combat
  (patrols included), transactions, hustle pay, movement, control (claims), hire. (The original manual puts chaos after
  transactions, but its code rolls it first.)</li>
</ul>
<h3>Different</h3>
<ul>
<li><b>Combat</b> is a dice pool: force + attack + weapon skill − target armor, successes on 5–6, with the target
  hitting back for half. Which skill counts depends on the weapon type (see Stats → Weapons).</li>
<li><b>Claims</b> are a straight comparison of force + muscle against class + support, with no dice.</li>
<li><b>Seeing rivals</b> pools your crews: the best perception plus a bonus for each extra crew.</li>
<li><b>Research</b> only counts 6s, crews pool points on the same item, and labs and colleges set how high you can research.</li>
<li><b>Venue bonuses</b> apply only to your crews standing in that district.</li>
<li>Gear, venues, scenarios, names and all art and text are new.</li>
</ul>`;

export function helpHtml(tab = 'play') {
  const body = { play: PLAY, stats: STATS_HTML, orders: ORDERS_HTML, co: CO_HTML }[tab] || PLAY;
  return `<div class="helphead"><h2>Help</h2><div class="tabs helptabs">${Object.entries(HELP_TABS).map(([k, l]) =>
    `<button data-helptab="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="help">${body}</div>
    <div class="row" style="margin-top:14px;justify-content:flex-end"><button class="primary" data-close>Got it</button></div>`;
}
