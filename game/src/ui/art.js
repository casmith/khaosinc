// Procedural artwork for Khaos, Inc.: all SVG, generated from seeds, no external assets.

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

// ---------------- city map ----------------
// One continuous map of the Barrens under the 8×8 sector grid, drawn once per game (building density
// follows each sector's tier) and used as the map's background image. To use a painted or generated
// map instead, set CITY_IMAGE to its URL (e.g. 'src/ui/map/city.png'); it is stretched to the square map.
export const CITY_IMAGE = null;
const cityCache = new Map();

export function cityMap(districts, size = 8) {
  if (CITY_IMAGE) return CITY_IMAGE;
  const key = districts.map((d) => d.tier).join('');
  if (cityCache.has(key)) return cityCache.get(key);
  const S = 1024, cell = S / size, r = rngFrom(hashStr(`city-${key}`));
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  const tierAt = (px, py) => districts[Math.min(size - 1, Math.max(0, Math.floor(py / cell))) * size + Math.min(size - 1, Math.max(0, Math.floor(px / cell)))].tier;
  const rnd = (a, b) => a + r() * (b - a);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];

  // streets are the ground; blocks sit on top
  x.fillStyle = '#1a2129'; x.fillRect(0, 0, S, S);
  const lines = () => { const out = [-20]; let p = rnd(30, 70); while (p < S - 30) { out.push(p); p += rnd(80, 150); } out.push(S + 20); return out; };
  const xs = lines(), ys = lines();
  const lots = [];
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) {
    const bx = xs[i] + 5, by = ys[j] + 5, bw = xs[i + 1] - xs[i] - 10, bh = ys[j + 1] - ys[j] - 10;
    // split each block by alleys into a few lots
    const split = (lx, ly, lw, lh, depth) => {
      if (depth > 2 || (lw < 46 && lh < 46) || r() < 0.25 * depth) { lots.push([lx, ly, lw, lh]); return; }
      if (lw > lh) { const k = lw * rnd(0.35, 0.65); split(lx, ly, k - 2, lh, depth + 1); split(lx + k + 2, ly, lw - k - 2, lh, depth + 1); }
      else { const k = lh * rnd(0.35, 0.65); split(lx, ly, lw, k - 2, depth + 1); split(lx, ly + k + 2, lw, lh - k - 2, depth + 1); }
    };
    split(bx, by, bw, bh, 0);
  }
  const lights = [];
  for (const [lx, ly, lw, lh] of lots) {
    const t = tierAt(lx + lw / 2, ly + lh / 2);
    x.fillStyle = ['#17150f', '#191b1a', '#1b1f24', '#1c2129'][t - 1]; x.fillRect(lx, ly, lw, lh);
    if (t === 1) {
      // Barrens: rubble, burnt-out shells, the odd squat and trash fire
      for (let k = 0; k < lw * lh / 260; k++) { x.fillStyle = pick(['#24201a', '#2b261d', '#1e1c18', '#302a20']); x.fillRect(lx + rnd(0, lw - 6), ly + rnd(0, lh - 6), rnd(2, 7), rnd(2, 6)); }
      if (r() < 0.55) { const w = rnd(14, Math.min(40, lw - 4)), h = rnd(12, Math.min(34, lh - 4)), sx = lx + rnd(2, lw - w - 2), sy = ly + rnd(2, lh - h - 2); x.fillStyle = '#0d0c0a'; x.fillRect(sx, sy, w, h); x.strokeStyle = '#3a3226'; x.lineWidth = 2; x.strokeRect(sx, sy, w, h); }
      if (r() < 0.18) lights.push([lx + rnd(4, lw - 4), ly + rnd(4, lh - 4), '#ff8a2a', 9]);
      continue;
    }
    const n = t === 2 ? Math.round(lw * lh / 500) : t === 3 ? Math.round(lw * lh / 1100) : Math.max(1, Math.round(lw * lh / 2600));
    for (let k = 0; k < Math.max(1, n); k++) {
      if (t === 2 && r() < 0.2) continue;   // empty lot
      const max = t === 2 ? 22 : t === 3 ? 40 : 70;
      const w = Math.min(lw - 4, rnd(max * 0.45, max)), h = Math.min(lh - 4, rnd(max * 0.45, max));
      if (w < 5 || h < 5) continue;
      const bx = lx + rnd(2, lw - w - 2), by = ly + rnd(2, lh - h - 2), sh = t * 2 + 2;
      x.fillStyle = 'rgba(0,0,0,0.45)'; x.fillRect(bx + sh, by + sh, w, h);   // shadow to the south-east
      const roof = t === 2 ? pick(['#2b2722', '#27292b', '#2e2a24', '#23272a']) : t === 3 ? pick(['#2a3039', '#2f343c', '#272c33']) : pick(['#323c4a', '#384354', '#2c3644', '#3b4250']);
      x.fillStyle = roof; x.fillRect(bx, by, w, h);
      x.fillStyle = 'rgba(255,255,255,0.06)'; x.fillRect(bx, by, w, 2); x.fillRect(bx, by, 2, h);
      x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(bx, by + h - 2, w, 2); x.fillRect(bx + w - 2, by, 2, h);
      if (t >= 3) for (let q = 0; q < (t === 4 ? 4 : 2); q++) { x.fillStyle = 'rgba(0,0,0,0.3)'; x.fillRect(bx + rnd(3, w - 9), by + rnd(3, h - 9), rnd(3, 7), rnd(3, 7)); }
      if (t === 4 && w > 34 && h > 34 && r() < 0.3) { x.strokeStyle = '#5a6577'; x.lineWidth = 1.5; x.beginPath(); x.arc(bx + w / 2, by + h / 2, Math.min(w, h) * 0.28, 0, Math.PI * 2); x.stroke(); }
      if (t >= 3 && r() < 0.35) lights.push([bx + rnd(2, w - 2), by + rnd(2, h - 2), pick(['#ff3fa4', '#3ff0ff', '#ffb03f', '#9dff3f']), 6]);
      if (t === 4 && r() < 0.5) lights.push([bx + w / 2, by + h / 2, '#ff5d73', 3]);
    }
  }
  // arterial markings and streetlights
  x.strokeStyle = 'rgba(190,170,90,0.18)'; x.lineWidth = 1; x.setLineDash([6, 8]);
  for (const p of xs) { x.beginPath(); x.moveTo(p, 0); x.lineTo(p, S); x.stroke(); }
  for (const p of ys) { x.beginPath(); x.moveTo(0, p); x.lineTo(S, p); x.stroke(); }
  x.setLineDash([]);
  for (const p of xs) for (let q = rnd(0, 30); q < S; q += 34) if (tierAt(p, q) > 1 || r() < 0.3) lights.push([p, q, '#ffd27a', 3]);
  // the river winding north to south, with bridges where the arterials cross
  const river = [];
  let rx = rnd(S * 0.2, S * 0.75);
  for (let py = -20; py <= S + 20; py += 32) { river.push([rx, py]); rx += rnd(-28, 28); rx = Math.max(S * 0.12, Math.min(S * 0.88, rx)); }
  const path = () => { x.beginPath(); river.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py))); };
  x.lineJoin = x.lineCap = 'round';
  x.strokeStyle = '#2a2a24'; x.lineWidth = 52; path(); x.stroke();
  x.strokeStyle = '#0b1a28'; x.lineWidth = 40; path(); x.stroke();
  x.strokeStyle = 'rgba(80,130,170,0.12)'; x.lineWidth = 2;
  for (let k = 0; k < 40; k++) { const [px, py] = pick(river); x.beginPath(); x.moveTo(px - 8 + rnd(-8, 8), py + rnd(-10, 10)); x.lineTo(px + 6 + rnd(-8, 8), py + rnd(-10, 10)); x.stroke(); }
  for (const p of ys) {
    if (p < 0 || p > S) continue;
    const near = river.reduce((a, b) => (Math.abs(b[1] - p) < Math.abs(a[1] - p) ? b : a));
    x.fillStyle = '#2b323b'; x.fillRect(near[0] - 34, p - 5, 68, 10);
    x.fillStyle = '#4a525c'; x.fillRect(near[0] - 34, p - 5, 68, 1.5); x.fillRect(near[0] - 34, p + 3.5, 68, 1.5);
  }
  // an elevated freeway sweeping across the map
  const fw = []; let fy = rnd(S * 0.2, S * 0.8);
  for (let px = -40; px <= S + 40; px += 64) { fw.push([px, fy]); fy += rnd(-30, 30); }
  const fpath = () => { x.beginPath(); fw.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py))); };
  x.strokeStyle = 'rgba(0,0,0,0.5)'; x.lineWidth = 26; x.save(); x.translate(8, 8); fpath(); x.stroke(); x.restore();
  x.strokeStyle = '#4a525c'; x.lineWidth = 22; fpath(); x.stroke();
  x.strokeStyle = '#2c333c'; x.lineWidth = 18; fpath(); x.stroke();
  x.strokeStyle = 'rgba(200,190,120,0.25)'; x.lineWidth = 1; x.setLineDash([8, 10]); fpath(); x.stroke(); x.setLineDash([]);
  // lights glow on top
  x.globalCompositeOperation = 'lighter';
  for (const [lx, ly, col, rad] of lights) {
    const g = x.createRadialGradient(lx, ly, 0, lx, ly, rad);
    g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.globalAlpha = 0.55; x.fillStyle = g; x.fillRect(lx - rad, ly - rad, rad * 2, rad * 2);
  }
  x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
  // smog and a vignette
  const v = x.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.45)');
  x.fillStyle = v; x.fillRect(0, 0, S, S);
  const url = c.toDataURL('image/png');
  cityCache.set(key, url);
  return url;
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

// Venue symbols: solid single-colour silhouettes (currentColor) that read at 12–16px, each showing what
// the venue is. Used on the map's venue row, venue cards and the Find markers.
const C = 'fill="currentColor"', EO = 'fill="currentColor" fill-rule="evenodd"';
const VENUE_ICONS = {
  // Safehouse: a flag on a pole.
  hq: `<path ${C} d="M5 2h2v20H5z"/><path ${C} d="M7 3h12l-3 4 3 4H7z"/>`,
  // Boxing Hall: a boxing glove.
  boxing: `<path ${EO} d="M9 3h6a6 6 0 0 1 6 6v3a5 5 0 0 1-5 5h-6a4 4 0 0 1-4-4v-1a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3h.5A3 3 0 0 1 9 3zm1 6.5v1.5h8V9.5zM7 8a1 1 0 0 0-1.5 1V10a1 1 0 0 0 1.5 1z"/><path ${C} d="M8 18.5h10V22H8z"/>`,
  // Rooftop Gardens: a sprouting plant in a pot.
  gardens: `<path ${C} d="M11 9h2v6h-2z"/><path ${C} d="M12 10C12 5 8 3 4 4c0 4 3 7 8 6zM12 9c0-4 3-6 8-5 0 4-3 6-8 5z"/><path ${C} d="M6 14h12l-2 8H8z"/>`,
  // Old Aquarium: a fish.
  aquarium: `<path ${EO} d="M2 12c3-5 9-7 14-2l5-4v12l-5-4c-5 5-11 3-14-2zm6-1.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z"/>`,
  // Tide Exchange: a rising market chart.
  exchange: `<path ${C} d="M3 20h18v2H3z"/><path ${C} d="M3 17l6-6 4 4 5-6-2-2h6v6l-2-2-7 8-4-4-5 5z"/>`,
  // Desal Lab: a laboratory flask.
  lab: `<path ${EO} d="M8 2h8v2h-1v5l6 10a2 2 0 0 1-2 3H5a2 2 0 0 1-2-3l6-10V4H8zm-1 15l-1.5 3h13L17 17z"/>`,
  // Floating Infirmary: a medical cross over a hull.
  infirmary: `<path ${C} d="M10 2h4v4h4v4h-4v4h-4v-4H6V6h4z"/><path ${C} d="M2 16h20l-3 5H5z"/>`,
  // Stilt Towers: two tall blocks on stilts.
  towers: `<path ${EO} d="M4 3h7v14H4zm2 2v2h3V5zm0 4v2h3V9zM13 6h7v11h-7zm2 2v2h3V8zm0 4v2h3v-2z"/><path ${C} d="M5 17h1v5H5zM9 17h1v5H9zM14 17h1v5h-1zM18 17h1v5h-1zM2 19h20v1H2z"/>`,
  // Customs House: a columned civic building.
  offices: `<path ${C} d="M12 2l10 5v2H2V7z"/><path ${C} d="M4 10h2v8H4zM9 10h2v8H9zM13 10h2v8h-2zM18 10h2v8h-2zM2 19h20v3H2z"/>`,
  // Tech College: a mortarboard.
  college: `<path ${C} d="M12 4l11 5-11 5L1 9z"/><path ${C} d="M6 12v4c3 3 9 3 12 0v-4l-6 3z"/><path ${C} d="M20 10h1.5v7H20z"/>`,
  // Pirate Broadcast: a radio mast sending waves.
  broadcast: `<path ${C} d="M11 9h2l4 13h-2l-1-3h-4l-1 3H7zm.5 3l-1 5h3l-1-5z"/><circle ${C} cx="12" cy="7" r="2"/><path fill="none" stroke="currentColor" stroke-width="2" d="M7 11a6 6 0 0 1 0-8M17 11a6 6 0 0 0 0-8"/>`,
  // Drowned Shrine: a torii gate.
  shrine: `<path ${C} d="M1 3c4 1.5 18 1.5 22 0v3c-4 1-18 1-22 0zM3 9h18v2.5H3z"/><path ${C} d="M5 6h3v16H5zM16 6h3v16h-3zM11 6h2v4h-2z"/>`,
  // Tenements: a brick block with rows of windows.
  tenements: `<path ${EO} d="M4 3h16v19H4zm3 3v3h3V6zm7 0v3h3V6zm-7 5v3h3v-3zm7 0v3h3v-3zm-4 5v6h4v-6z"/>`,
  // Back Clinic: a syringe.
  clinic: `<path ${C} d="M16 2l6 6-1.5 1.5-1.5-1.5-8.5 8.5-3-3L16 5l-1.5-1.5z"/><path ${C} d="M6.5 14.5l3 3-2.5 2.5-3-3zM4 17l3 3-3 2-2-2z"/>`,
  // Fight Barge: a boxing ring on a hull.
  arena: `<path ${C} d="M4 4h2v10H4zM18 4h2v10h-2zM6 6h12v1.5H6zM6 9.5h12V11H6z"/><path ${C} d="M1 15h22l-3 6H4z"/>`,
  // Riverboat Casino: a pair of dice.
  casino: `<path ${EO} d="M2 9l8-2 2 8-8 2zm3.2 2.2a1.2 1.2 0 1 0 0 .1zm3 3a1.2 1.2 0 1 0 0 .1z"/><path ${EO} d="M13 4h9v9h-9zm2.5 1.5a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm4 4a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm-2-2a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z"/>`,
  // Salvage Works: a wrench.
  workshop: `<path ${C} d="M15 2a6 6 0 0 0-5.6 8.2L2 17.6 6.4 22l7.4-7.4A6 6 0 0 0 22 9l-4 1-3-3 1-4a6 6 0 0 0-1-1z"/>`,
  // Dive Bar: a beer mug.
  dive: `<path ${EO} d="M4 6h12v15H4zM16 9h3a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-3v-2h3v-5h-3z"/><path ${C} d="M3 3c2-1.5 4 0 6-1s4 1 6 0 3 .5 3 2v2H3z"/>`,
  // Smuggler Tunnels: a tunnel mouth with a crate inside.
  smuggler: `<path ${EO} d="M2 22V12a10 10 0 0 1 20 0v10zm4 0h12V12a6 6 0 0 0-12 0z"/><path ${C} d="M8.5 16h7v6h-7z"/>`,
  // Flooded Lot: a chain-link fence standing in water.
  lot: `<path ${C} d="M3 3h2v14H3zM19 3h2v14h-2z"/><path fill="none" stroke="currentColor" stroke-width="1.5" d="M5 4l14 11M5 10l9 7M10 4l9 7M5 15l3-3M5 8l6-4M13 17l6-5M15 4l4-2"/><path fill="none" stroke="currentColor" stroke-width="2" d="M1 20c2-1.5 4 1.5 6 0s4 1.5 6 0 4 1.5 6 0 3 .5 4 0"/>`,
  // Rotting Pier: planks on posts over water.
  pier: `<path ${C} d="M1 8h22v3H1z"/><path ${C} d="M3 11h2v7H3zM11 11h2v7h-2zM19 11h2v7h-2z"/><path fill="none" stroke="currentColor" stroke-width="2" d="M1 20c2-1.5 4 1.5 6 0s4 1.5 6 0 4 1.5 6 0 3 .5 4 0"/>`,
  // Burn Barge: flames.
  incinerator: `<path ${C} d="M12 1c4 5 7 8 7 13a7 7 0 0 1-14 0c0-3 2-5 3-6 0 3 1 4 2.5 4.5C10 9 11 5 12 1z"/>`,
};
export const venueIcon = (type) => `<svg viewBox="0 0 24 24" class="ico">${VENUE_ICONS[type] || VENUE_ICONS.offices}</svg>`;

// Map search markers. Each venue gets a hue and a style (solid chip with a dark glyph, or a dark chip
// with a coloured glyph and border), so all 21 stay tellable apart when every one is switched on.
// No two venues share both; same-hue pairs have very different glyphs.
const HUES = { red: '#ff4d4d', orange: '#ff9a2e', yellow: '#ffe14d', lime: '#b8ff3a', green: '#3fd16b', cyan: '#3fe0ff',
  blue: '#5b8cff', violet: '#b47cff', magenta: '#ff3dcf', pink: '#ff9ccf', white: '#f2f5f8' };
export const VENUE_MARKS = {
  boxing: ['red', 1], broadcast: ['orange', 1], exchange: ['yellow', 1], lab: ['lime', 1], gardens: ['green', 1], aquarium: ['cyan', 1],
  college: ['blue', 1], shrine: ['violet', 1], arena: ['magenta', 1], clinic: ['pink', 1], infirmary: ['white', 1],
  incinerator: ['red', 0], workshop: ['orange', 0], casino: ['yellow', 0], smuggler: ['lime', 0], lot: ['green', 0], pier: ['cyan', 0],
  offices: ['blue', 0], towers: ['violet', 0], dive: ['magenta', 0], tenements: ['white', 0],
};
export const venueColor = (type) => HUES[VENUE_MARKS[type]?.[0]] || '#fff';
export const venueMark = (type, title = '') => {
  const [hue, solid] = VENUE_MARKS[type] || ['white', 1], c = HUES[hue];
  return `<span class="vmark ${solid ? 'solid' : 'hollow'}" style="--c:${c}" title="${title}"><svg viewBox="0 0 24 24">${VENUE_ICONS[type] || ''}</svg></span>`;
};
// The safehouse marker: a bold house in the boss's colour on a dark plate.
export const safehouseMark = (color, title = 'Safehouse') => `<span class="hqmark" style="--c:${color}" title="${title}"><svg viewBox="0 0 24 24"><path d="M12 2.5L1.5 11.5h3V21.5h15V11.5h3z" fill="var(--c)" stroke="#05080c" stroke-width="1.5" stroke-linejoin="miter"/><rect x="9.5" y="14" width="5" height="7.5" fill="#05080c"/></svg></span>`;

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
