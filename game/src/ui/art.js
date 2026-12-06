// Procedural artwork for Blacktide: all SVG, generated from seeds, no external assets.

// Small deterministic hash -> PRNG so the same id always draws the same picture.
export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
export function rngFrom(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
const pickR = (r, arr) => arr[Math.floor(r() * arr.length)];

// ---------------- district tiles ----------------
const tileCache = new Map();

export function districtArt(d) {
  const key = `${d.id}:${d.tier}`;
  if (tileCache.has(key)) return tileCache.get(key);
  const r = rngFrom(hashStr(`district-${d.id}`) ^ (d.tier * 7919));
  let svg = '';
  // water ripples
  for (let i = 0; i < 5; i++) {
    const y = 8 + r() * 86, x = r() * 70;
    svg += `<path d="M${x} ${y} q4 -2 8 0 t8 0" stroke="#1d3a52" stroke-width="1" fill="none" opacity=".7"/>`;
  }
  // island block
  const inset = 9 + r() * 4;
  svg += `<rect x="${inset}" y="${inset}" width="${100 - inset * 2}" height="${100 - inset * 2}" rx="6" fill="#16202b" stroke="#22303f"/>`;
  // flooded street cutting through low tiers
  if (d.tier <= 2 && r() < 0.6) {
    const vertical = r() < 0.5, p = 35 + r() * 30;
    svg += vertical
      ? `<rect x="${p}" y="${inset}" width="7" height="${100 - inset * 2}" fill="#0f2233"/>`
      : `<rect x="${inset}" y="${p}" width="${100 - inset * 2}" height="7" fill="#0f2233"/>`;
  }
  // buildings, drawn back to front for a little depth
  const count = 3 + d.tier * 2;
  const blds = [];
  for (let i = 0; i < count; i++) {
    const w = 9 + r() * (8 + d.tier * 2);
    const h = 10 + r() * (8 + d.tier * 12);
    const x = inset + 3 + r() * (100 - inset * 2 - w - 6);
    const base = 30 + r() * (100 - inset * 2 - 26);
    blds.push({ x, w, h, base: Math.min(base + h * 0.4, 100 - inset - 3) });
  }
  blds.sort((a, b) => a.base - b.base);
  for (const b of blds) {
    const top = Math.max(inset + 2, b.base - b.h);
    const shade = 28 + Math.floor(r() * 16);
    svg += `<rect x="${b.x.toFixed(1)}" y="${top.toFixed(1)}" width="${b.w.toFixed(1)}" height="${(b.base - top).toFixed(1)}" fill="rgb(${shade - 6},${shade + 4},${shade + 16})" stroke="#0a0f15" stroke-width=".6"/>`;
    // roof detail on tall towers
    if (b.h > 40) svg += `<rect x="${(b.x + b.w / 2 - 0.6).toFixed(1)}" y="${(top - 5).toFixed(1)}" width="1.2" height="5" fill="#3a4c60"/><circle cx="${(b.x + b.w / 2).toFixed(1)}" cy="${(top - 5).toFixed(1)}" r="1" fill="#ff5d73"/>`;
    // windows
    for (let wy = top + 3; wy < b.base - 3; wy += 4.5) {
      for (let wx = b.x + 2; wx < b.x + b.w - 2.5; wx += 3.5) {
        if (r() < 0.32) svg += `<rect x="${wx.toFixed(1)}" y="${wy.toFixed(1)}" width="1.6" height="2" fill="${r() < 0.8 ? '#ffd27a' : '#7fe8ff'}" opacity="${(0.45 + r() * 0.5).toFixed(2)}"/>`;
      }
    }
  }
  // stilts / pier posts on low tiers
  if (d.tier === 1) for (let i = 0; i < 4; i++) {
    const x = inset + 4 + r() * (90 - inset * 2);
    svg += `<rect x="${x.toFixed(1)}" y="${100 - inset - 2}" width="1.4" height="6" fill="#2b2418"/>`;
  }
  const out = `<svg class="art" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${svg}</svg>`;
  tileCache.set(key, out);
  return out;
}

export const DRONE_ICON = `<svg viewBox="0 0 24 24" class="ico"><path d="M4 9h6M14 9h6" stroke="currentColor" stroke-width="2"/><rect x="8" y="9" width="8" height="6" rx="2" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="#012"/><path d="M12 15v4" stroke="currentColor" stroke-width="1.5"/></svg>`;

// ---------------- portraits ----------------
const portraitCache = new Map();

// Optional `traits` steer the look (e.g. heavy armor -> helmet, discipline -> shaved monk).
export function portrait(id, traits = {}, size = 48) {
  const key = `${id}:${size}`;
  if (portraitCache.has(key)) return portraitCache.get(key);
  const r = rngFrom(hashStr(`face-${id}`));
  const hue = Math.floor(r() * 360);
  const skin = pickR(r, ['#f1c7a5', '#d9a07a', '#b07850', '#8a5a3c', '#5e3b26', '#c9d4c0', '#9fb6c9']);
  const cloth = `hsl(${hue},45%,${22 + r() * 18}%)`;
  const glow = pickR(r, ['#3ee6c1', '#ff5d73', '#ffb547', '#8f7bff', '#5db4ff', '#e8f0ff']);
  let hat = pickR(r, ['none', 'hood', 'cap', 'mohawk', 'helmet', 'hair', 'hair', 'beanie']);
  let mask = pickR(r, ['none', 'none', 'bandana', 'visor', 'goggles', 'scar']);
  if (traits.discipline > 4) { hat = 'shaved'; mask = 'none'; }
  else if (traits.armor >= 8) hat = 'helmet';
  else if (traits.stealth >= 11 && hat !== 'helmet') hat = 'hood';
  if (traits.firearms >= 5) mask = 'visor';
  if (traits.tinker >= 3) mask = 'goggles';
  const id8 = `p${hashStr(id).toString(36)}`;
  let s = `<defs><linearGradient id="${id8}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${hue},40%,18%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360},50%,8%)"/></linearGradient></defs>`;
  s += `<rect width="64" height="64" rx="8" fill="url(#${id8})"/>`;
  // shoulders
  s += `<path d="M6 64 Q8 44 32 42 Q56 44 58 64Z" fill="${cloth}"/>`;
  if (hat === 'hood') s += `<path d="M14 40 Q12 12 32 10 Q52 12 50 40 Q46 48 32 48 Q18 48 14 40Z" fill="${cloth}" filter="brightness(.8)"/>`;
  // neck + head
  s += `<rect x="27" y="34" width="10" height="10" fill="${skin}" filter="brightness(.85)"/>`;
  const hw = 12 + r() * 3, hh = 15 + r() * 2;
  s += `<ellipse cx="32" cy="27" rx="${hw.toFixed(1)}" ry="${hh.toFixed(1)}" fill="${skin}"/>`;
  // eyes
  const ey = 26 + r() * 2;
  if (mask !== 'visor' && mask !== 'goggles') {
    s += `<rect x="24" y="${ey.toFixed(1)}" width="5" height="2" rx="1" fill="#111"/><rect x="35" y="${ey.toFixed(1)}" width="5" height="2" rx="1" fill="#111"/>`;
    if (traits.perception >= 11) s += `<circle cx="26.5" cy="${(ey + 1).toFixed(1)}" r=".9" fill="${glow}"/><circle cx="37.5" cy="${(ey + 1).toFixed(1)}" r=".9" fill="${glow}"/>`;
  }
  // mouth
  s += `<path d="M28 ${(ey + 9).toFixed(1)} q4 ${r() < 0.5 ? 2 : -1.5} 8 0" stroke="#3a2418" stroke-width="1.2" fill="none"/>`;
  // masks
  if (mask === 'bandana') s += `<path d="M19 32 Q32 30 45 32 L44 40 Q32 46 20 40Z" fill="hsl(${(hue + 180) % 360},55%,40%)"/>`;
  if (mask === 'visor') s += `<rect x="19" y="${(ey - 2).toFixed(1)}" width="26" height="6" rx="3" fill="#0b0f14"/><rect x="21" y="${(ey).toFixed(1)}" width="22" height="1.6" fill="${glow}" opacity=".9"/>`;
  if (mask === 'goggles') s += `<circle cx="26.5" cy="${(ey + 1).toFixed(1)}" r="3.6" fill="#222" stroke="#9a7b45" stroke-width="1.4"/><circle cx="37.5" cy="${(ey + 1).toFixed(1)}" r="3.6" fill="#222" stroke="#9a7b45" stroke-width="1.4"/><circle cx="26.5" cy="${(ey + 1).toFixed(1)}" r="1.5" fill="${glow}"/><circle cx="37.5" cy="${(ey + 1).toFixed(1)}" r="1.5" fill="${glow}"/>`;
  if (mask === 'scar') s += `<path d="M37 ${(ey - 5).toFixed(1)} l4 10" stroke="#a33" stroke-width="1.2"/>`;
  // headgear
  const hair = pickR(r, ['#111', '#3a2a1a', '#6b4a2a', '#b33a3a', '#d8d8d8', '#2b4d7a']);
  if (hat === 'hair') s += `<path d="M${32 - hw} 25 Q${32 - hw} ${27 - hh} 32 ${27 - hh - 1} Q${32 + hw} ${27 - hh} ${32 + hw} 25 Q32 16 ${32 - hw} 25Z" fill="${hair}"/>`;
  if (hat === 'mohawk') s += `<path d="M29 ${12 - r() * 6} L35 ${12 - r() * 6} L34 20 L30 20Z" fill="hsl(${(hue + 120) % 360},80%,55%)"/>`;
  if (hat === 'cap') s += `<path d="M${32 - hw} 22 Q32 6 ${32 + hw} 22Z" fill="${cloth}"/><rect x="${32 - hw}" y="20" width="${hw * 2 + 6}" height="3" rx="1.5" fill="${cloth}" filter="brightness(.7)"/>`;
  if (hat === 'beanie') s += `<path d="M${32 - hw} 22 Q32 4 ${32 + hw} 22Z" fill="hsl(${(hue + 60) % 360},40%,35%)"/><rect x="${32 - hw}" y="19" width="${hw * 2}" height="4" fill="hsl(${(hue + 60) % 360},40%,28%)"/>`;
  if (hat === 'helmet') s += `<path d="M${32 - hw - 2} 27 Q${32 - hw - 2} 8 32 8 Q${32 + hw + 2} 8 ${32 + hw + 2} 27 L${32 + hw} 27 Q32 18 ${32 - hw} 27Z" fill="#4a5868" stroke="#222c38"/><rect x="31" y="9" width="2" height="10" fill="#6c7d90"/>`;
  if (hat === 'shaved') s += `<circle cx="32" cy="17" r="2" fill="${glow}" opacity=".8"/>`;
  if (hat === 'hood') s += `<path d="M16 32 Q14 14 32 12 Q50 14 48 32 Q46 18 32 17 Q18 18 16 32Z" fill="${cloth}"/>`;
  // collar badge in crew color
  s += `<circle cx="44" cy="54" r="3" fill="${glow}" opacity=".85"/>`;
  const out = `<svg class="portrait" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true">${s}</svg>`;
  portraitCache.set(key, out);
  return out;
}

// ---------------- gear & venue icons ----------------
const GEAR_ICONS = {
  melee: '<path d="M5 19l9-9M12 6l6 6-3 3-6-6z" stroke="currentColor" stroke-width="2" fill="currentColor" stroke-linejoin="round"/>',
  blade: '<path d="M5 19l2-2M7 17l11-11 1 1-11 11zM6 15l3 3" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/>',
  ranged: '<path d="M3 9h15l2 2h1v2h-9l-2 5H7l1-5H3z" fill="currentColor"/>',
  armor: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z" fill="none" stroke="currentColor" stroke-width="2"/>',
  gadget: '<rect x="5" y="7" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M9 4h6" stroke="currentColor" stroke-width="2"/>',
  weapon: '<path d="M5 19l9-9M12 6l6 6-3 3-6-6z" stroke="currentColor" stroke-width="2" fill="none" opacity=".5"/>',
};
export const gearIcon = (type) => `<svg viewBox="0 0 24 24" class="ico">${GEAR_ICONS[type] || GEAR_ICONS.gadget}</svg>`;

const VENUE_ICONS = {
  hq: '<path d="M4 12l8-7 8 7v8H4z" fill="currentColor"/><rect x="10" y="14" width="4" height="6" fill="#0b0f14"/>',
  boxing: '<circle cx="10" cy="11" r="5" fill="currentColor"/><rect x="11" y="14" width="7" height="5" rx="2" fill="currentColor"/>',
  gardens: '<path d="M12 20V10M12 10c-5 0-6-5-6-5s5-1 6 5c1-6 6-5 6-5s-1 5-6 5" stroke="currentColor" stroke-width="2" fill="none"/>',
  aquarium: '<path d="M4 12c4-6 10-6 13 0-3 6-9 6-13 0zm13 0l4-3v6z" fill="currentColor"/>',
  exchange: '<path d="M4 18h16M6 18V9M10 18V9M14 18V9M18 18V9M3 9l9-5 9 5z" stroke="currentColor" stroke-width="1.8" fill="none"/>',
  lab: '<path d="M9 3h6M10 3v6l-5 10h14l-5-10V3" stroke="currentColor" stroke-width="2" fill="none"/>',
  infirmary: '<path d="M9 4h6v5h5v6h-5v5H9v-5H4V9h5z" fill="currentColor"/>',
  towers: '<path d="M5 20V8h5v12M14 20V4h5v16M3 20h18" stroke="currentColor" stroke-width="2" fill="none"/>',
  offices: '<rect x="5" y="4" width="14" height="16" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 8h3M13 8h3M8 12h3M13 12h3" stroke="currentColor" stroke-width="2"/>',
  college: '<path d="M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5" stroke="currentColor" stroke-width="2" fill="none"/>',
  broadcast: '<path d="M12 10v10M8 20h8M7 6a7 7 0 0 1 10 0M9 8a4 4 0 0 1 6 0" stroke="currentColor" stroke-width="2" fill="none"/>',
  shrine: '<path d="M3 8h18M5 5h14M7 8v12M17 8v12" stroke="currentColor" stroke-width="2" fill="none"/>',
  tenements: '<path d="M4 20V6h7v14M13 20V10h7v10" stroke="currentColor" stroke-width="2" fill="none"/>',
  clinic: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 8v8M8 12h8" stroke="currentColor" stroke-width="2"/>',
  arena: '<ellipse cx="12" cy="12" rx="9" ry="5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 12l6 0" stroke="currentColor" stroke-width="2"/>',
  casino: '<rect x="5" y="5" width="14" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="9" r="1.5" fill="currentColor"/><circle cx="15" cy="15" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>',
  workshop: '<path d="M14 6a4 4 0 0 0 4 5l-8 8-3-3 8-8a4 4 0 0 0-1-2z" fill="currentColor"/>',
  dive: '<path d="M7 4h10l-1 8a4 4 0 0 1-8 0zM12 16v4M8 20h8" stroke="currentColor" stroke-width="2" fill="none"/>',
  smuggler: '<path d="M3 20a9 9 0 0 1 18 0" stroke="currentColor" stroke-width="2" fill="none"/><rect x="9" y="14" width="6" height="6" fill="currentColor"/>',
  lot: '<path d="M3 16c3-2 6 2 9 0s6 2 9 0M3 12c3-2 6 2 9 0s6 2 9 0" stroke="currentColor" stroke-width="2" fill="none"/>',
  pier: '<path d="M3 10h18M6 10v10M12 10v10M18 10v10" stroke="currentColor" stroke-width="2"/>',
  incinerator: '<path d="M12 3c3 4 5 6 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3 0-6 1-9z" fill="currentColor"/>',
};
export const venueIcon = (type) => `<svg viewBox="0 0 24 24" class="ico">${VENUE_ICONS[type] || VENUE_ICONS.offices}</svg>`;

// ---------------- title skyline ----------------
export function skyline() {
  const r = rngFrom(20710101);
  let s = '<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a1420"/><stop offset=".7" stop-color="#1a2440"/><stop offset="1" stop-color="#3b2340"/></linearGradient><linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#102033"/><stop offset="1" stop-color="#05090e"/></linearGradient></defs>';
  s += '<rect width="800" height="220" fill="url(#sky)"/><circle cx="640" cy="60" r="26" fill="#f4e6c8" opacity=".85"/>';
  for (let layer = 0; layer < 2; layer++) {
    let x = -10;
    while (x < 810) {
      const w = 18 + r() * 40, h = (layer ? 50 : 80) + r() * (layer ? 70 : 90);
      const col = layer ? '#121b28' : '#1b2638';
      s += `<rect x="${x.toFixed(0)}" y="${(160 - h).toFixed(0)}" width="${w.toFixed(0)}" height="${h.toFixed(0)}" fill="${col}"/>`;
      if (layer) for (let wy = 160 - h + 6; wy < 156; wy += 7) for (let wx = x + 4; wx < x + w - 4; wx += 6) {
        if (r() < 0.25) s += `<rect x="${wx.toFixed(0)}" y="${wy.toFixed(0)}" width="2" height="3" fill="${r() < 0.85 ? '#ffd27a' : '#3ee6c1'}" opacity=".8"/>`;
      }
      x += w + r() * 6;
    }
  }
  s += '<rect y="160" width="800" height="60" fill="url(#sea)"/>';
  for (let i = 0; i < 40; i++) {
    const x = r() * 800, y = 165 + r() * 50;
    s += `<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${(6 + r() * 20).toFixed(0)}" height="1" fill="#ffd27a" opacity="${(0.1 + r() * 0.3).toFixed(2)}"/>`;
  }
  return `<svg class="skyline" viewBox="0 0 800 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${s}</svg>`;
}

// ---------------- sound (synthesized) ----------------
let actx = null;
export let soundOn = true;
export function toggleSound() { soundOn = !soundOn; return soundOn; }
function ctx() { return (actx ||= new (window.AudioContext || window.webkitAudioContext)()); }

function tone(freq, dur, type = 'square', vol = 0.06, slide = 0, delay = 0) {
  const c = ctx(), t = c.currentTime + delay;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.08, delay = 0) {
  const c = ctx(), t = c.currentTime + delay;
  const buf = c.createBuffer(1, c.sampleRate * dur, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const src = c.createBufferSource(), g = c.createGain();
  src.buffer = buf; g.gain.value = vol;
  src.connect(g).connect(c.destination); src.start(t);
}

export const sfx = {
  click() { if (soundOn) tone(660, 0.05, 'square', 0.03); },
  cash() { if (soundOn) { tone(880, 0.08, 'square', 0.04); tone(1320, 0.12, 'square', 0.04, 0, 0.07); } },
  hit() { if (soundOn) { noise(0.12, 0.12); tone(140, 0.15, 'sawtooth', 0.05, -80); } },
  raid() { if (soundOn) for (let i = 0; i < 3; i++) { tone(700, 0.18, 'sawtooth', 0.04, 300, i * 0.36); tone(1000, 0.18, 'sawtooth', 0.04, -300, i * 0.36 + 0.18); } },
  good() { if (soundOn) { tone(523, 0.1, 'triangle', 0.07); tone(659, 0.1, 'triangle', 0.07, 0, 0.1); tone(784, 0.18, 'triangle', 0.07, 0, 0.2); } },
  bad() { if (soundOn) { tone(330, 0.2, 'triangle', 0.07, -100); tone(220, 0.3, 'triangle', 0.07, -60, 0.18); } },
  shot() { if (soundOn) { noise(0.09, 0.14); tone(220, 0.08, 'square', 0.04, -150); } },
  slash() { if (soundOn) { noise(0.16, 0.06); tone(900, 0.12, 'sawtooth', 0.02, -700); } },
  punch() { if (soundOn) { noise(0.05, 0.12); tone(90, 0.1, 'sine', 0.1, -40); } },
  zap() { if (soundOn) { tone(1200, 0.25, 'sawtooth', 0.03, -1000); tone(400, 0.3, 'square', 0.02, 600, 0.05); } },
  hurt() { if (soundOn) { noise(0.08, 0.1); tone(180, 0.12, 'square', 0.04, -90); } },
  whoosh() { if (soundOn) { noise(0.18, 0.04); tone(300, 0.15, 'sine', 0.015, 500); } },
  cock() { if (soundOn) { tone(1800, 0.03, 'square', 0.03); tone(1200, 0.04, 'square', 0.03, 0, 0.06); } },
  charge() { if (soundOn) tone(200, 0.3, 'sine', 0.05, 700); },
  fall() { if (soundOn) { noise(0.25, 0.08, 0.05); tone(110, 0.3, 'triangle', 0.08, -60); } },
  turn() { if (soundOn) { tone(196, 0.25, 'sine', 0.08); tone(294, 0.35, 'sine', 0.06, 0, 0.12); } },
};
