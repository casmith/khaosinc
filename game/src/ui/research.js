// Research screen: every gear category, the items in it, and for the picked item its picture, every stat it
// changes, what it costs to buy and to research, and which of your crews can use it, study it or buy it.
// Opened from the Research button in the top bar; main.js owns the modal and calls researchHtml/bindResearch.
import { GEAR, GEAR_BY_ID, CREW_BY_ID, STAT_LABELS, VENUES, SLOT_OF } from '../engine/data.js';
import { TUNING, techCap, studyCost, studyOptions, buyOptions, canUseGear, gearPrice, ownedVenues, setOrder, districtName } from '../engine/rules.js';
import { gearIcon, sfx } from './art.js';

export const CATEGORIES = { melee: 'Melee', blade: 'Blades', ranged: 'Firearms', armor: 'Armor', gadget: 'Gadgets' };

// Which skill a weapon adds to its wielder's strike pool (combatRating in rules.js).
const WEAPON_SKILL = { melee: ['brawn'], blade: ['brawn', 'blades'], ranged: ['firearms'] };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const signed = (n) => (n > 0 ? `+${n}` : `−${-n}`);
const venueName = (special) => VENUES.find((v) => v.special === special)?.name || special;
const byTech = (a, b) => a.tech - b.tech || a.price - b.price || a.name.localeCompare(b.name);
const itemsOf = (cat) => GEAR.filter((g) => g.type === cat).sort(byTech);

const myCrews = (game, me) => game.crews.filter((c) => c.owner === me);
const studying = (game, me, id) => myCrews(game, me).filter((c) => c.order?.kind === 'study' && c.order.target === id);
const crewName = (c) => CREW_BY_ID[c.type].name;

// Where the player stands on one item: known, part-researched, researchable now, or what is missing.
function status(game, me, g) {
  const pl = game.players[me];
  if (pl.known?.[g.id]) return { cls: 'good', text: 'Known' };
  const total = studyCost(g);
  if (pl.study?.[g.id] !== undefined) return { cls: 'warn', text: `Researching ${total - pl.study[g.id]}/${total} pts` };
  const crews = myCrews(game, me);
  if (crews.some((c) => g.tech <= techCap(game, c))) return { cls: 'accent', text: 'Can research' };
  if (!crews.some((c) => canUseGear(game, c, g.id))) return { cls: 'bad', text: `Needs a tech ${g.tech} crew` };
  if (g.tech > TUNING.collegeTechCap) return { cls: 'bad', text: `Needs a ${venueName('lab')}` };
  return { cls: 'bad', text: `Needs a ${venueName('college')} or ${venueName('lab')}` };
}

export function researchHtml(game, me, st) {
  st.cat = CATEGORIES[st.cat] ? st.cat : 'melee';
  const items = itemsOf(st.cat);
  if (!items.some((g) => g.id === st.id)) st.id = items[0]?.id;
  const pl = game.players[me];
  const crews = myCrews(game, me);
  const best = crews.reduce((m, c) => Math.max(m, techCap(game, c)), 0);
  const tabs = Object.entries(CATEGORIES).map(([k, label]) => {
    const all = GEAR.filter((g) => g.type === k), known = all.filter((g) => pl.known?.[g.id]).length;
    return `<button data-rcat="${k}" class="${k === st.cat ? 'on' : ''}">${gearIcon(k)} ${label} <span class="rcount">${known}/${all.length}</span></button>`;
  }).join('');
  const list = items.map((g) => {
    const s = status(game, me, g), who = studying(game, me, g.id);
    return `<button class="ritem ${g.id === st.id ? 'on' : ''}" data-ritem="${g.id}">
      ${gearIcon(g.type)}<b>${esc(g.name)}</b><span class="dim">tech ${g.tech}</span>
      <span class="rst ${s.cls}">${s.text}${who.length ? ` <span class="dim">· ${who.map((c) => esc(crewName(c))).join(', ')} studying</span>` : ''}</span>
    </button>`;
  }).join('');
  return `<div class="rhead"><h2>Research</h2>
      <div class="dim rsub">$${pl.cash} cash · ${crews.length ? `your crews can research up to tech ${best} right now` : 'you have no crews'} ·
        tech ${TUNING.noLabTechCap} anywhere, ${TUNING.collegeTechCap} at a ${esc(venueName('college'))}, a crew's full tech at a ${esc(venueName('lab'))}</div>
      <div class="tabs rtabs">${tabs}</div></div>
    <div class="rbody">
      <div class="rlist">${list}</div>
      <div class="rdetail">${st.id ? detail(game, me, GEAR_BY_ID[st.id]) : ''}</div>
    </div>
    <div class="row rfoot"><button class="primary" data-close>Close</button></div>`;
}

function detail(game, me, g) {
  const pl = game.players[me];
  const s = status(game, me, g);
  const total = studyCost(g);
  const mods = Object.entries(g.mods).filter(([, v]) => v).sort((a, b) => b[1] - a[1]);
  // Cheapest price at any district where the player controls a Salvage Works.
  const shop = game.districts.find((d) => d.owner === me && ownedVenues(game, d.id).some((v) => v.special === 'workshop'));
  const shopPrice = shop ? gearPrice(game, g.id, shop.id, me) : null;
  const skill = WEAPON_SKILL[g.type];
  const slot = SLOT_OF[g.type];
  const users = myCrews(game, me).filter((c) => canUseGear(game, c, g.id));
  const tooLow = myCrews(game, me).length - users.length;
  const rows = [
    ['Price', `$${g.price}${shopPrice !== null && shopPrice < g.price ? ` <span class="good">($${shopPrice} at your ${esc(venueName('workshop'))} in ${districtName(shop.id)})</span>`
      : ` <span class="dim">(a third off where you control a ${esc(venueName('workshop'))})</span>`}`],
    ['Tech to use', `${g.tech} <span class="dim">(a crew can carry it if its own tech is ${g.tech} or more)</span>`],
    ['Research', g.study === 0 ? 'Known from the start' : `${total} pts${pl.study?.[g.id] !== undefined ? ` <span class="warn">(${total - pl.study[g.id]} done, ${pl.study[g.id]} to go)</span>` : ''}
      <span class="dim">(each 6 on a Study roll of tinker + force dice is a point)</span>`],
    ['Slot', `${slot[0].toUpperCase()}${slot.slice(1)} <span class="dim">(buying replaces what a crew has there)</span>`],
  ];
  if (skill) rows.push(['In combat', `adds ${skill.map((k) => STAT_LABELS[k]).join(' + ')} to the strike pool <span class="dim">(no weapon: Brawn + Brawl + Discipline)</span>`]);
  const crewRow = (c) => {
    const o = c.order, cur = c.gear[slot] && GEAR_BY_ID[c.gear[slot]];
    const isStudy = o?.kind === 'study' && o.target === g.id, isBuy = o?.kind === 'buy' && o.target === g.id;
    const canStudy = studyOptions(game, c).some((x) => x.id === g.id), canBuy = buyOptions(game, c).some((x) => x.id === g.id);
    const action = isStudy ? '<span class="warn">studying</span>' : isBuy ? `<span class="good">buying ($${gearPrice(game, g.id, c.district, me)})</span>`
      : canBuy ? `<button class="small" data-rbuy="${c.id}">Buy $${gearPrice(game, g.id, c.district, me)}</button>`
      : canStudy ? `<button class="small" data-rstudy="${c.id}">Study</button>`
      : pl.known?.[g.id] ? '' : `<span class="dim">research cap ${techCap(game, c)}</span>`;
    return `<div class="rcrew"><span>${esc(crewName(c))} <span class="dim">${districtName(c.district)} · tech ${CREW_BY_ID[c.type].tech} · has ${cur ? esc(cur.name) : 'nothing'}</span></span>${action}</div>`;
  };
  return `<div class="rtop">
      <div class="rgfx"><img src="src/ui/gear/${g.id}.png" alt="" onerror="this.nextElementSibling.style.display='';this.remove()"><span style="display:none">${gearArt(g)}</span></div>
      <div class="rinfo">
        <h2>${esc(g.name)}</h2>
        <div class="dim">${CATEGORIES[g.type]} · tech ${g.tech}</div>
        <p class="rblurb">${esc(g.blurb)}</p>
        <div class="rst ${s.cls}">${s.text}</div>
        <h3>Gives</h3>
        <div class="rmods">${mods.map(([k, v]) => `<span class="${v > 0 ? 'good' : 'bad'}"><b>${signed(v)}</b> ${esc(STAT_LABELS[k] || k)}</span>`).join('') || '<span class="dim">nothing</span>'}</div>
      </div>
    </div>
    <table class="helptable rfacts">${rows.map(([k, v]) => `<tr><td class="dim">${k}</td><td>${v}</td></tr>`).join('')}</table>
    <h3>Your crews that can use it</h3>
    ${users.map(crewRow).join('') || '<div class="dim">None of your crews has the tech for it.</div>'}
    ${users.length && tooLow ? `<div class="dim rnote">${tooLow} more of your crews ${tooLow === 1 ? 'has' : 'have'} too little tech.</div>` : ''}`;
}

// st holds the open category and item; refresh() re-renders the game (and this modal) after an order change.
export function bindResearch(wrap, { game, me, st, locked, refresh }) {
  wrap.querySelector('.modal')?.classList.add('researchmodal');
  const list = wrap.querySelector('.rlist');
  if (list && st.scroll?.cat === st.cat) list.scrollTop = st.scroll.top;
  const keepScroll = () => { st.scroll = { cat: st.cat, top: list?.scrollTop || 0 }; };
  wrap.querySelectorAll('[data-rcat]').forEach((b) => (b.onclick = () => { st.cat = b.dataset.rcat; st.id = null; refresh(); }));
  wrap.querySelectorAll('[data-ritem]').forEach((b) => (b.onclick = () => { keepScroll(); st.id = b.dataset.ritem; refresh(); }));
  const order = (attr, kind, continuous) => wrap.querySelectorAll(`[data-${attr}]`).forEach((b) => {
    if (locked) { b.disabled = true; return; }
    b.onclick = () => {
      const c = game.crews.find((x) => x.id === +b.dataset[attr]);
      if (!c) return;
      keepScroll(); sfx.click();
      setOrder(game, c, kind, st.id, continuous);
      refresh();
    };
  });
  order('rstudy', 'study', true);
  order('rbuy', 'buy', false);
}

// ---------------- big fallback illustrations, one per gear type ----------------
// Tinted by tech: rusty salvage at low tech, steel in the middle, chrome and energy at the top.
function tier(t) {
  if (t <= 3) return { lite: '#d8a878', metal: '#9a6b45', dark: '#3a2516', glow: '#ffb547', hi: false };
  if (t <= 6) return { lite: '#dbe6f0', metal: '#7f93a8', dark: '#28323e', glow: '#5db4ff', hi: t >= 6 };
  return { lite: '#f4f8fc', metal: '#a9b9ca', dark: '#2a3140', glow: '#e070ff', hi: true };
}

const ART = {
  melee: (p) => `<g transform="rotate(-38 100 104)">
      <rect x="93" y="64" width="14" height="118" fill="url(#rg-dark)"/>
      ${[132, 142, 152, 162, 172].map((y) => `<path d="M92 ${y}l16 -6" stroke="#0b0f14" stroke-width="3"/>`).join('')}
      <rect x="89" y="176" width="22" height="10" fill="${p.metal}"/>
      <rect x="54" y="26" width="92" height="46" fill="url(#rg-metal)" stroke="#0b0f14" stroke-width="3"/>
      <rect x="58" y="30" width="84" height="8" fill="${p.lite}" opacity=".55"/>
      <rect x="46" y="32" width="10" height="34" fill="${p.metal}" stroke="#0b0f14" stroke-width="3"/>
      <rect x="144" y="32" width="10" height="34" fill="${p.metal}" stroke="#0b0f14" stroke-width="3"/>
      ${[66, 134].map((x) => `<circle cx="${x}" cy="60" r="3" fill="${p.dark}"/>`).join('')}
      ${p.hi ? `<g filter="url(#rg-blur)" stroke="${p.glow}" fill="none" stroke-width="3">
        <ellipse cx="100" cy="49" rx="62" ry="12"/><ellipse cx="100" cy="49" rx="76" ry="18" opacity=".5"/>
        <path d="M150 20l-10 14 8 2-12 16" stroke-width="2.5"/><path d="M48 80l10-10-6-3 9-12" stroke-width="2.5"/></g>
        <rect x="70" y="44" width="60" height="10" fill="${p.glow}" opacity=".9"/>` : ''}
    </g>`,
  blade: (p) => `<g transform="rotate(40 100 104)">
      ${p.hi ? `<path d="M100 8L114 40 112 128H88L86 40Z" fill="${p.glow}" filter="url(#rg-blur)" opacity=".8"/>` : ''}
      <path d="M100 10L113 40 111 128H89L87 40Z" fill="url(#rg-metal)" stroke="${p.hi ? p.glow : '#0b0f14'}" stroke-width="3"/>
      <path d="M100 14L103 128" stroke="${p.lite}" stroke-width="3" opacity=".8"/>
      <path d="M95 48V120" stroke="${p.dark}" stroke-width="2" opacity=".6"/>
      ${p.hi ? `<path d="M100 18L104 126" stroke="#fff" stroke-width="2"/>` : ''}
      <rect x="66" y="126" width="68" height="11" fill="${p.metal}" stroke="#0b0f14" stroke-width="3"/>
      <rect x="92" y="137" width="16" height="42" fill="url(#rg-dark)" stroke="#0b0f14" stroke-width="2"/>
      ${[145, 153, 161, 169].map((y) => `<path d="M92 ${y}l16 -5" stroke="#0b0f14" stroke-width="2.5"/>`).join('')}
      <circle cx="100" cy="186" r="8" fill="${p.metal}" stroke="#0b0f14" stroke-width="3"/>
    </g>`,
  ranged: (p) => `<g transform="rotate(-8 100 100)">
      <rect x="22" y="80" width="112" height="12" fill="url(#rg-metal)" stroke="#0b0f14" stroke-width="3"/>
      <rect x="22" y="80" width="112" height="3" fill="${p.lite}" opacity=".6"/>
      <path d="M100 72H168L176 82V104H140L130 112H100Z" fill="url(#rg-metal)" stroke="#0b0f14" stroke-width="3"/>
      <path d="M134 104L152 104 158 150 138 154Z" fill="url(#rg-dark)" stroke="#0b0f14" stroke-width="3"/>
      <path d="M108 104L120 104 118 140 104 140Z" fill="${p.dark}" stroke="#0b0f14" stroke-width="3"/>
      <path d="M118 104Q124 118 136 112" stroke="#0b0f14" stroke-width="3" fill="none"/>
      <path d="M176 84L196 88 196 114 176 108Z" fill="url(#rg-dark)" stroke="#0b0f14" stroke-width="3"/>
      ${[110, 120, 130, 140, 150].map((x) => `<path d="M${x} 76v8" stroke="${p.dark}" stroke-width="2"/>`).join('')}
      ${p.hi ? `<rect x="108" y="56" width="50" height="12" fill="${p.dark}" stroke="#0b0f14" stroke-width="3"/>
        <circle cx="108" cy="62" r="7" fill="${p.glow}" stroke="#0b0f14" stroke-width="2"/>
        <g filter="url(#rg-blur)"><rect x="30" y="94" width="96" height="4" fill="${p.glow}"/><circle cx="18" cy="86" r="12" fill="${p.glow}" opacity=".8"/></g>
        <rect x="30" y="94" width="96" height="3" fill="${p.glow}"/>` : `<rect x="16" y="78" width="8" height="16" fill="${p.metal}" stroke="#0b0f14" stroke-width="3"/>`}
    </g>`,
  armor: (p) => `<g>
      ${p.hi ? `<g filter="url(#rg-blur)" fill="none" stroke="${p.glow}" stroke-width="3" opacity=".8">
        <path d="M100 14L168 52V128L100 186 32 128V52Z"/></g>
        <path d="M100 14L168 52V128L100 186 32 128V52Z" fill="none" stroke="${p.glow}" stroke-width="1.5" stroke-dasharray="10 6"/>` : ''}
      <path d="M60 40L84 32Q100 54 116 32L140 40 154 72 144 82V160Q100 178 56 160V82L46 72Z" fill="url(#rg-metal)" stroke="#0b0f14" stroke-width="3" stroke-linejoin="round"/>
      <path d="M84 32Q100 54 116 32" stroke="${p.lite}" stroke-width="3" fill="none" opacity=".7"/>
      <rect x="68" y="68" width="28" height="36" fill="url(#rg-dark)" stroke="#0b0f14" stroke-width="2.5"/>
      <rect x="104" y="68" width="28" height="36" fill="url(#rg-dark)" stroke="#0b0f14" stroke-width="2.5"/>
      <rect x="68" y="110" width="64" height="30" fill="url(#rg-dark)" stroke="#0b0f14" stroke-width="2.5"/>
      <path d="M56 124H144M56 148H144" stroke="${p.dark}" stroke-width="5"/>
      <path d="M72 72H92M108 72H128M72 114H128" stroke="${p.lite}" stroke-width="2" opacity=".5"/>
      ${[74, 126].map((x) => `<circle cx="${x}" cy="148" r="3.5" fill="${p.lite}"/>`).join('')}
      ${p.hi ? `<circle cx="100" cy="125" r="7" fill="${p.glow}" stroke="#0b0f14" stroke-width="2"/>` : ''}
    </g>`,
  gadget: (p) => `<g>
      <path d="M128 60L150 20" stroke="${p.metal}" stroke-width="5"/>
      <circle cx="150" cy="20" r="6" fill="${p.glow}"/><circle cx="150" cy="20" r="10" fill="${p.glow}" filter="url(#rg-blur)" opacity=".7"/>
      <rect x="44" y="58" width="112" height="96" fill="url(#rg-metal)" stroke="#0b0f14" stroke-width="3"/>
      <rect x="48" y="62" width="104" height="6" fill="${p.lite}" opacity=".5"/>
      <rect x="56" y="74" width="62" height="54" fill="#061015" stroke="#0b0f14" stroke-width="3"/>
      <g stroke="${p.glow}" fill="none" stroke-width="2">
        <circle cx="87" cy="101" r="8" opacity=".9"/><circle cx="87" cy="101" r="16" opacity=".55"/><circle cx="87" cy="101" r="24" opacity=".3"/>
        <path d="M58 116h10l5-14 6 22 6-30 6 22h31" opacity=".9"/></g>
      <circle cx="104" cy="88" r="3" fill="${p.glow}"/>
      ${[86, 108, 130].map((y, i) => `<circle cx="138" cy="${y - 4}" r="7" fill="url(#rg-dark)" stroke="#0b0f14" stroke-width="2"/><path d="M138 ${y - 4}l${4 - i * 3} -5" stroke="${p.lite}" stroke-width="2"/>`).join('')}
      ${[0, 1, 2, 3, 4].map((i) => `<rect x="${58 + i * 12}" y="136" width="8" height="8" fill="${p.dark}"/>`).join('')}
      <path d="M44 140Q20 150 30 176T66 190" stroke="${p.dark}" stroke-width="5" fill="none"/>
    </g>`,
};

export function gearArt(g) {
  const p = tier(g.tech);
  return `<svg class="gearart" viewBox="0 0 200 200" aria-hidden="true">
    <defs>
      <linearGradient id="rg-metal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.lite}"/><stop offset=".45" stop-color="${p.metal}"/><stop offset="1" stop-color="${p.dark}"/></linearGradient>
      <linearGradient id="rg-dark" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${p.dark}"/><stop offset=".5" stop-color="${p.metal}" stop-opacity=".7"/><stop offset="1" stop-color="${p.dark}"/></linearGradient>
      <radialGradient id="rg-glow"><stop offset="0" stop-color="${p.glow}" stop-opacity=".35"/><stop offset="1" stop-color="${p.glow}" stop-opacity="0"/></radialGradient>
      <pattern id="rg-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="#9ab" stroke-opacity=".07"/></pattern>
      <filter id="rg-blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4"/></filter>
    </defs>
    <rect width="200" height="200" fill="#070b10"/><rect width="200" height="200" fill="url(#rg-grid)"/>
    <circle cx="100" cy="100" r="96" fill="url(#rg-glow)"/>
    <path d="M6 22V6H22M178 6H194V22M194 178V194H178M22 194H6V178" stroke="${p.glow}" stroke-width="2" fill="none" opacity=".7"/>
    <ellipse cx="100" cy="184" rx="60" ry="6" fill="#000" opacity=".5"/>
    ${(ART[g.type] || ART.gadget)(p)}
    <text x="186" y="188" text-anchor="end" font-size="10" font-family="monospace" fill="${p.glow}" opacity=".8">T${g.tech}</text>
  </svg>`;
}
