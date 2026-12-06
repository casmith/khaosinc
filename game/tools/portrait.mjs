// Draws one 80×80 gang portrait from a spec (see portrait-specs.mjs).
import {
  W, H, Canvas, hex, mix, shade, bayer, clamp, noise, hashStr,
  ell, rect, poly, and, or, not, stroke, bez, sphere, cyl, flat, K,
} from './pixel.mjs';
import { drawPose, drawVehicle, VEHICLE_FIG } from './poses.mjs';

// ---------------------------------------------------------------- backgrounds
const grad = (c, top, bot, steps = 8) => c.bgFill((x, y) => {
  const v = (y / (H - 1)) * steps, b = Math.floor(v), s = Math.min(steps, b + (v - b > bayer(x, y) ? 1 : 0));
  return mix(hex(top), hex(bot), s / steps);
});
const dimmer = (col, k) => mix(hex(col), [0, 0, 0], k);

function skyline(c, base, windows, { minH = 18, maxH = 46, jag = false, far = true } = {}) {
  const r = c.r;
  for (const layer of far ? [0, 1] : [1]) {
    let x = -2;
    const col = layer ? dimmer(base, 0.55) : dimmer(base, 0.3);
    while (x < W) {
      const w = 6 + Math.floor(r() * 10), h = (layer ? minH : minH + 10) + Math.floor(r() * (maxH - minH)), top = H - h;
      const roof = jag ? Math.floor(r() * 4) : 0, antenna = !jag && r() < 0.3;
      for (let yy = top; yy < H; yy++) for (let xx = x; xx < x + w; xx++) {
        if (xx < 0 || xx >= W) continue;
        if (jag && yy < top + roof && noise(xx, yy, c.seed) < 0.55) continue;
        let p = col;
        if (layer && windows && (xx - x) % 3 === 1 && (yy - top) % 4 === 2 && xx < x + w - 1 && noise(xx, yy, c.seed + 7) < 0.28) p = mix(hex(windows), col, noise(xx, yy, 3) * 0.6);
        c.bg[yy * W + xx] = p;
      }
      if (antenna) for (let yy = top - 6; yy < top; yy++) if (x + 2 >= 0 && x + 2 < W) c.bg[yy * W + x + 2] = col;
      if (antenna && x + 2 >= 0 && x + 2 < W && top - 7 >= 0) c.bg[(top - 7) * W + x + 2] = hex('#ff4040');
      x += w + (r() < 0.3 ? 1 : 0);
    }
  }
}
function rain(c, col, n = 40) {
  for (let i = 0; i < n; i++) {
    const x0 = Math.floor(c.r() * (W + 20)), y0 = Math.floor(c.r() * H), len = 3 + Math.floor(c.r() * 4);
    for (let k = 0; k < len; k++) { const x = x0 - Math.floor(k / 2), y = y0 + k; if (x >= 0 && x < W && y < H) c.bg[y * W + x] = mix(c.bg[y * W + x], hex(col), 0.35); }
  }
}
function neonSign(c, x0, y0, w, h, col) {
  const C = hex(col);
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    if (x < 0 || x >= W || y < 0 || y >= H) continue;
    const edge = y === y0 || y === y0 + h - 1 || x === x0 || x === x0 + w - 1;
    const glyph = !edge && (x - x0) % 4 !== 0 && noise(Math.floor((x - x0) / 4), y - y0, c.seed) < 0.55 && y > y0 + 1 && y < y0 + h - 2;
    if (edge) c.bg[y * W + x] = mix(C, [255, 255, 255], 0.15);
    else if (glyph) c.bg[y * W + x] = mix(C, [255, 255, 255], 0.35);
    else c.bg[y * W + x] = mix(c.bg[y * W + x], C, 0.2);
  }
  c.glow(x0 + w / 2, y0 + h / 2, Math.max(w, h) * 0.9, col, 0.35);
}
function stars(c, col, n) { for (let i = 0; i < n; i++) { const x = Math.floor(c.r() * W), y = Math.floor(c.r() * H * 0.7); c.bg[y * W + x] = mix(c.bg[y * W + x], hex(col), 0.5 + c.r() * 0.5); } }

const BG = {
  street(c, s) { grad(c, '#0b1022', '#24203f'); skyline(c, '#2a2f4a', '#ffcc66'); neonSign(c, 4 + Math.floor(c.r() * 6), 8, 9, 14, s.neon || s.accent); rain(c, '#9fb3d9'); },
  neon(c, s) { grad(c, '#1a0626', '#3a0d3e'); skyline(c, '#3a1a4a', '#ff6ad5'); neonSign(c, 3, 6, 10, 16, s.neon || '#ff3df0'); neonSign(c, 64, 14, 12, 7, s.neon2 || '#3df0ff'); rain(c, '#e0a0ff', 25); },
  barrens(c) { grad(c, '#1d0c08', '#6a2a12'); skyline(c, '#3a1c12', '#ff8a3a', { jag: true, maxH: 40 }); c.glow(14, 80, 26, '#ff6a1a', 0.45); c.glow(70, 80, 18, '#ff8a2a', 0.3); },
  sewer(c) {
    grad(c, '#081210', '#18261c');
    c.bgFill((x, y, p) => { const row = Math.floor(y / 4), mortar = y % 4 === 0 || (x + (row % 2) * 4) % 8 === 0; return mortar ? dimmer(p, 0.35) : mix(p, hex('#2d3f2f'), noise(x >> 2, y >> 2, 9) * 0.35); });
    c.bgFill((x, y, p) => (((x - 40) / 34) ** 2 + ((y - 50) / 44) ** 2 < 1 ? dimmer(p, 0.55) : p));
    for (let x = 0; x < W; x++) for (let y = 72; y < H; y++) c.bg[y * W + x] = mix(hex('#10261e'), hex('#3fae7a'), noise(x, y, 4) < 0.08 ? 0.6 : 0.1);
  },
  astral(c, s) {
    grad(c, '#0c0624', '#2a1050');
    stars(c, '#e8dcff', 40);
    for (const [cx, cy, r] of [[18, 22, 16], [64, 50, 22], [40, 12, 30]]) c.bgFill((x, y, p) => (Math.abs(Math.hypot(x - cx, y - cy) - r) < 0.7 ? mix(p, hex(s.neon || '#b48cff'), 0.4) : p));
    c.glow(40, 34, 40, s.neon || '#8a5cff', 0.3);
  },
  corp(c, s) {
    grad(c, '#06142a', '#12345c');
    c.bgFill((x, y, p) => ((y > 40 && (x % 8 === 0 || y % 6 === 0)) ? mix(p, hex('#3a7ab8'), 0.25) : p));
    const tri = poly([[52, 18], [80, 64], [24, 64]]);
    c.bgFill((x, y, p) => (tri(x + 0.5, y + 0.5) ? mix(hex('#0e2240'), hex(s.neon || '#7fc8ff'), ((x * 3 + y) % 7 === 0 && noise(x, y, 2) < 0.5) ? 0.5 : 0.05) : p));
    c.glow(52, 18, 10, s.neon || '#7fc8ff', 0.5);
  },
  matrix(c, s) {
    grad(c, '#010805', '#03180c');
    const col = hex(s.neon || '#3dff8a');
    for (let x = 0; x < W; x += 3) { const len = 6 + Math.floor(noise(x, 1, c.seed) * 30), y0 = Math.floor(noise(x, 2, c.seed) * 60); for (let y = y0; y < Math.min(H, y0 + len); y++) if ((y + x) % 2 === 0) c.bg[y * W + x] = mix(c.bg[y * W + x], col, 0.15 + 0.55 * ((y - y0) / len)); }
    for (let y = 56; y < H; y++) for (let x = 0; x < W; x++) { const d = (y - 50) / 30; if (y % Math.max(2, Math.round(8 * (1.2 - d))) === 0 || Math.abs(((x - 40) / (y - 46)) * 6 % 6) < 0.35) c.bg[y * W + x] = mix(c.bg[y * W + x], col, 0.3); }
  },
  forest(c) {
    grad(c, '#06101a', '#12302a');
    stars(c, '#cfe8ff', 18);
    c.bgFill((x, y, p) => (Math.hypot(x - 62, y - 14) < 7 ? mix(hex('#f4f0d8'), hex('#c8c4a8'), noise(x, y, 1) * 0.5) : p));
    c.glow(62, 14, 18, '#e8f0ff', 0.25);
    for (let i = 0; i < 9; i++) { const tx = i * 10 - 4 + Math.floor(c.r() * 6), th = 34 + Math.floor(c.r() * 18), col = dimmer('#163a2c', i % 2 ? 0.55 : 0.3); c.bgFill((x, y, p) => (y > H - th && Math.abs(x - tx) < ((y - (H - th)) % 9 + (y - (H - th)) / 4) * 0.55 ? col : p)); }
  },
  fire(c) {
    grad(c, '#1a0404', '#7a1c06');
    for (let x = 0; x < W; x++) { const h = 14 + noise(x >> 1, 0, c.seed) * 26; for (let y = Math.floor(H - h); y < H; y++) c.bg[y * W + x] = mix(c.bg[y * W + x], hex((H - y) / h > 0.6 ? '#ff4a10' : '#ffb030'), 0.5); }
    c.glow(40, 84, 40, '#ffa020', 0.4);
  },
  red(c) { // a nod to the old-school red wedge
    grad(c, '#0a0404', '#1c0606');
    const wedge = poly([[80, 0], [80, 80], [6, 80]]);
    c.bgFill((x, y, p) => (wedge(x + 0.5, y + 0.5) ? mix(hex('#8a0c10'), hex('#e0262a'), Math.floor(((x + y) / 160) * 5 + bayer(x, y)) / 5) : p));
  },
  club(c, s) {
    grad(c, '#12041f', '#2c0838');
    for (const [col, a, b] of [[s.neon || '#ff3df0', 0, 1.3], ['#3df0ff', 80, -1.1], ['#fff04a', 20, 0.6]]) c.bgFill((x, y, p) => (Math.abs(y - (a + (x - (a ? 80 : 0)) * b)) < 0.8 ? mix(p, hex(col), 0.55) : p));
    stars(c, '#ffffff', 30);
    c.glow(40, 10, 24, s.neon || '#ff3df0', 0.3);
  },
  docks(c) {
    grad(c, '#081624', '#163447');
    skyline(c, '#1d3346', '#9ad0ff', { maxH: 30, far: false });
    for (let y = 60; y < H; y++) for (let x = 0; x < W; x++) c.bg[y * W + x] = mix(hex('#0c1e2c'), hex('#5fa0c8'), (y + Math.floor(noise(x >> 2, y, 3) * 3)) % 4 === 0 ? 0.35 : 0.05);
  },
  tunnel(c) {
    grad(c, '#0a0806', '#241a10');
    c.bgFill((x, y, p) => { const d = Math.hypot(x - 40, (y - 60) * 1.2); return d < 38 && d > 33 ? mix(hex('#4a3a28'), hex('#7a6040'), noise(Math.floor(Math.atan2(y - 60, x - 40) * 8), 0, 2) * 0.6) : d <= 33 ? dimmer(p, 0.5) : p; });
    c.glow(66, 20, 14, '#ffcf6a', 0.35);
  },
};

// ---------------------------------------------------------------- metatypes
const META = {
  human: { rx: 13, ry: 14.5, cy: 32, jaw: 8, chin: 2, neck: 5.5, build: 1, ears: 'round' },
  elf: { rx: 11.8, ry: 15, cy: 31, jaw: 5, chin: 3, neck: 4.6, build: 0.94, ears: 'elf' },
  dwarf: { rx: 14, ry: 13, cy: 36, jaw: 11, chin: 1, neck: 6.5, build: 1.1, ears: 'round' },
  ork: { rx: 14.5, ry: 14.5, cy: 32, jaw: 12.5, chin: 1, neck: 7.5, build: 1.12, ears: 'ork', brow: 1, tusks: 1 },
  troll: { rx: 16.5, ry: 16, cy: 30, jaw: 15, chin: 1, neck: 9.5, build: 1.28, ears: 'ork', brow: 2, tusks: 2 },
};
const SKINS = { pale: '#f2cfb0', light: '#e3ac86', tan: '#c68c60', brown: '#9a6440', dark: '#7a4a2e', deep: '#5e3a26' };

// ---------------------------------------------------------------- figure
export function drawPortrait(spec) {
  const s = { meta: 'human', eyes: 'normal', outfit: 'jacket', bg: 'street', x: [], ...spec };
  const c = new Canvas(hashStr(s.id));
  const M = { ...META[s.meta === 'elf' || s.meta === 'dwarf' || s.meta === 'ork' || s.meta === 'troll' ? s.meta : 'human'], ...(s.head || {}) };
  const has = (k) => s.x.includes(k);
  (BG[s.bg] || BG.street)(c, s);

  let cx = 40 + (s.dx || 0);
  const cx0 = cx, { rx, ry, jaw } = M, cy = M.cy + (s.dy || 0);
  const b = M.build * (s.build || 1), nw = M.neck * (s.fem ? 0.85 : 1);
  // three-quarter turn: features slide toward the turn, the near shoulder widens
  const turn = s.turn ?? (((hashStr(s.id) >>> 3) % 7) - 3) * 0.1;
  const fx = cx0 + turn * rx * 0.42, bl = b * (1 + turn * 0.12), br = b * (1 - turn * 0.12), jt = turn * 2.2;
  const ey = Math.round(cy + ry * 0.12);
  let exL = Math.round(cx - rx * 0.42), exR = Math.round(cx + rx * 0.42) - 1;
  const featuresAt = (x) => { cx = x; exL = Math.round(x - rx * 0.42); exR = Math.round(x + rx * 0.42) - 1; };
  const my = ey + Math.round(ry * 0.6);
  const skinHex = SKINS[s.skin] || s.skin || SKINS.light;
  const skin = c.m(skinHex);
  const hairM = c.m(s.hc || '#2a201c');
  const cloth = c.m(s.oc || '#3a4050');
  const inner = c.m(s.ic || shadeHex(s.oc || '#3a4050', -0.12));
  const accent = s.accent || '#3ee6c1';
  const accM = c.m(accent);
  const accE = c.e(accent);
  const metal = c.m(s.metal || '#9aa6b4');
  const dark = c.m('#1a1c22');
  const bone = c.m('#e8e0c8', { line: false });
  const white = c.m('#f0f0ea', { line: false });
  const det = (col) => c.m(col, { line: false });
  const headS = sphere(cx, cy + 2, rx + 1, ry + 4);
  const headT = or(ell(cx, cy, rx, ry), poly([[cx - rx * 0.97, cy + 1], [cx + rx * 0.97, cy + 1], [cx + jaw + jt, cy + ry + M.chin - 1], [cx - jaw + jt, cy + ry + M.chin - 1]]), ell(cx + jt, cy + ry + M.chin - 2.5, jaw + 0.8, 2.6));
  const torsoTop = 57 - (s.meta === 'troll' ? 2 : 0) + (s.meta === 'dwarf' ? 2 : 0);
  const torso = poly([[cx - nw - 1, torsoTop - 1], [cx - 15 * bl, torsoTop + 1], [cx - 26 * bl, torsoTop + 5], [cx - 31 * bl, torsoTop + 11], [cx - 34 * bl, 84], [cx + 34 * br, 84], [cx + 31 * br, torsoTop + 11], [cx + 26 * br, torsoTop + 5], [cx + 15 * br, torsoTop + 1], [cx + nw + 1, torsoTop - 1]]);
  const torsoS = cyl(cx, 36 * b, torsoTop);
  const hairT = (dyTop = 0) => and(ell(cx, cy - 1, rx + 1.2, ry + 1.4 + dyTop), (x, y) => y < cy - ry * 0.5 + ((x - cx) / rx) ** 2 * ry * 0.85 + (dyTop >= 0 ? (noise(Math.floor(x), 0, 31) - 0.35) * 3 : 0));
  const hairS = sphere(cx, cy - 2, rx + 2, ry + 2, 0.22);
  const strands = (l, x, y) => l - (noise(x, y >> 1, 5) < 0.3 ? 0.12 : 0);

  const P = { c, s, cx: cx0, cy, rx, ry, ey, my, tt: torsoTop, b, skin, det, accent, shadeHex, has, fdst: (x, y) => [x, y] };
  drawVehicle(P, 'bg');
  const vf = VEHICLE_FIG[s.vehicle] || {}, ff = s.fig || {};
  c.pushXf({ ox: 40, oy: 80, rot: s.lean || 0, scale: (vf.scale || 1) * (ff.scale || 1), dx: (vf.dx || 0) + (ff.dx || 0), dy: (vf.dy || 0) + (ff.dy || 0) });
  const tiltOn = () => c.pushXf({ ox: cx0, oy: cy + ry + 3, rot: s.tilt || 0 });

  // ---------------- behind the body
  if (has('cape')) c.fill(poly([[cx - 18, torsoTop], [cx - 40, 80], [cx + 40, 80], [cx + 18, torsoTop]]), c.m(s.cape || '#7a1020'), flat(0.35));
  if (has('katana')) { c.fill(stroke([[cx + 14, 62], [cx + 25, 34]], 1.3), dark, flat(0.4)); c.fill(stroke([[cx + 21, 44], [cx + 25, 34]], 1.3), c.m('#3a2a5a'), (x, y) => ((x + y) % 3 < 1 ? 0.2 : 0.55)); c.fill(ell(cx + 20, 46, 3.2, 1.6), c.m('#c8a040'), flat(0.6)); }
  if (has('rifle')) { c.fill(stroke([[cx - 12, 62], [cx - 31, 30]], 1.4), c.m('#3a3f48'), flat(0.5)); c.fill(stroke([[cx - 22, 46], [cx - 27, 37]], 2.2), dark, flat(0.5)); c.px(cx - 31, 29, c.e('#ff4040')); }
  if (has('bat')) c.fill(stroke([[cx - 12, 64], [cx - 26, 36]], 1.4, 2.6), c.m(s.batc || '#8a6438'), sphere(cx - 22, 40, 6, 20));
  if (has('hammer')) { c.fill(stroke([[cx - 12, 64], [cx - 24, 38]], 1.7), c.m('#7a5430'), flat(0.55)); c.fill(poly([[cx - 30, 36], [cx - 20, 31], [cx - 17, 37], [cx - 27, 42]]), metal, sphere(cx - 24, 35, 6, 5)); }
  if (has('pick')) { c.fill(stroke([[cx - 12, 64], [cx - 25, 36]], 1.6), c.m('#7a5430'), flat(0.55)); c.fill(stroke(bez([cx - 34, 42], [cx - 26, 31], [cx - 15, 33], 8), 1.6, 0.6), metal, sphere(cx - 25, 34, 9, 5)); }
  if (has('camera')) { c.fill(rect(cx + 14, torsoTop - 6, cx + 31, torsoTop + 3), c.m('#2c3038'), sphere(cx + 22, torsoTop - 4, 10, 6)); c.fill(ell(cx + 16, torsoTop - 2, 3, 3), c.e('#7fd0ff')); c.px(cx + 29, torsoTop - 5, c.e('#ff3030')); c.glow(cx + 29, torsoTop - 5, 4, '#ff3030', 0.4); }

  // hair & hoods that fall behind the head
  tiltOn();
  const hood = s.hat === 'hood' || s.hat === 'wolf' || s.hat === 'habit';
  const hoodM = s.hat === 'habit' ? c.m('#16161c') : s.hat === 'wolf' ? c.m(s.hatc || '#8a8a90') : c.m(s.hatc || s.oc || '#3a4050');
  if (hood) {
    c.fill(ell(cx, cy + 1, rx + 6, ry + 5.5), hoodM, sphere(cx, cy, rx + 6, ry + 6, 0.12));
    c.fill(poly([[cx - rx - 6, cy + 4], [cx - rx - 12, torsoTop + 10], [cx + rx + 12, torsoTop + 10], [cx + rx + 6, cy + 4]]), hoodM, flat(0.35));
  }
  if (['long', 'dreads', 'wild', 'afro'].includes(s.hair) || s.hair === 'ponytail') {
    if (s.hair === 'long' || s.hair === 'dreads') c.fill(and(ell(cx, cy + 9, rx + 3.5, ry + 14), (x, y) => y > cy - 4 && y < torsoTop + 12), hairM, (x, y) => (s.hair === 'dreads' && Math.floor(x) % 3 === 0 ? 0.12 : 0.42 - (y - cy) / 120));
    if (s.hair === 'wild' || s.hair === 'afro') c.fill((x, y) => ((x - cx) / (rx + (s.hair === 'afro' ? 7 : 5))) ** 2 + ((y - cy + 4) / (ry + 4.5)) ** 2 <= 1 + (s.hair === 'wild' ? (noise(x, y, 3) - 0.5) * 0.35 : 0) && y < cy + 6, hairM, sphere(cx, cy - 4, rx + 7, ry + 5, 0.15));
    if (s.hair === 'ponytail') c.fill(ell(cx + rx - 1, cy + 8, 3, 9), hairM, flat(0.4));
  }

  c.popXf();
  // ---------------- body
  const neckS = (x, y) => sphere(cx, cy + ry + 6, nw * 1.8, 12, 0.12)(x, y) * (y < cy + ry + 4 ? 0.55 : 0.8);
  c.fill(rect(cx - nw, cy + ry - 5, cx + nw, torsoTop + 4), skin, neckS);
  drawOutfit();
  // ears (behind the head edge)
  tiltOn();
  const ears = s.ears || (s.meta === 'tiger' ? 'cat' : M.ears);
  for (const side of [-1, 1]) {
    if (hood || s.hat === 'helmet' || s.hat === 'ninja' || s.hat === 'lamp' || ['long', 'wild', 'afro', 'bob', 'dreads'].includes(s.hair)) {
      if (ears !== 'elf') continue;
    }
    if (Math.abs(turn) > 0.18 && side === Math.sign(turn)) continue;
    const ex = cx + side * (rx - 0.5) - side * Math.abs(turn) * 2;
    if (ears === 'round') c.fill(ell(ex, ey + 1.5, 2.2, 3.2), skin, sphere(ex, ey, 3, 4));
    if (ears === 'elf') c.fill(poly([[cx + side * (rx - 1.5), ey - 2], [cx + side * (rx + 5.5), ey - 9], [cx + side * (rx + 0.5), ey + 3.5]]), skin, sphere(ex, ey - 2, 6, 7));
    if (ears === 'ork') c.fill(poly([[cx + side * (rx - 1), ey - 1.5], [cx + side * (rx + 3.8), ey - 5], [cx + side * (rx + 0.6), ey + 3.5]]), skin, sphere(ex, ey, 4, 5));
  }

  // ---------------- head
  c.fill(headT, skin, headS);
  if (s.metaFx === 'gaunt') c.adjust(or(ell(cx - rx * 0.55, ey + 5, 2.2, 3.5), ell(cx + rx * 0.55, ey + 5, 2.2, 3.5), ell(exL, ey, 3.2, 2.4), ell(exR, ey, 3.2, 2.4)), (l) => l * 0.5);
  if (s.metaFx === 'dermal') c.adjust((x, y, i) => c.mat[i] === skin && noise(x, y, 11) < 0.07, (l) => l + 0.35);
  if (s.metaFx === 'scales') c.adjust((x, y, i) => c.mat[i] === skin && Math.floor(y) % 3 === 0 && (Math.floor(x) + Math.floor(y / 3) * 2) % 4 === 0, (l) => l - 0.28);
  if (s.metaFx === 'stripes') c.fill((x, y) => headT(x, y) && ((Math.abs(x - cx) > rx * 0.42 && Math.sin(y * 0.9 + Math.abs(x - cx) * 0.55) > 0.72) || (y < ey - 4 && Math.abs(x - cx) < 4 && Math.floor(x) % 3 === 0 && y > cy - ry * 0.7)), det('#1a120c'), flat(0.3));
  if (s.metaFx === 'seams') { c.adjust((x, y, i) => c.mat[i] === skin && (Math.floor(x) === cx + 3 || Math.floor(y) === ey + 4) && headT(x, y), () => K(1)); for (const [px, py] of [[cx - 6, cy - 6], [cx + 6, cy - 6], [cx + 7, ey + 6]]) c.px(px, py, c.m('#e0e8f0', { line: false }), 0.9); }

  // facial hair before features so the mouth stays readable
  featuresAt(fx);
  const beardM = c.m(s.bc || s.hc || '#2a201c');
  if (s.beard === 'full' || s.beard === 'big') {
    const big = s.beard === 'big';
    c.fill(or(and(headT, (x, y) => y >= ey + 3.5 && (Math.abs(x - cx) > 2.5 || y > my + 1)), big ? poly([[cx - rx + 0.5, ey + 3], [cx - jaw - 6, 64], [cx, 69], [cx + jaw + 6, 64], [cx + rx - 0.5, ey + 3]]) : ell(cx, cy + ry + 1, jaw + 2, 4.5)), beardM, (x, y) => sphere(cx, cy + ry, rx + 3, 10, 0.2)(x, y) - (Math.floor(x) % 2 === 0 && noise(x, y, 8) < 0.5 ? 0.15 : 0));
  }
  if (s.beard === 'stubble') c.fill((x, y) => headT(x, y) && y >= my - 1.5 && Math.abs(x - cx) < rx - 1 && !(Math.abs(y - my - 0.5) < 1 && Math.abs(x - cx) < 3), c.m(mixHex(skinHex, s.hc || '#2a201c', 0.28), { line: false }), headS);

  drawFace();

  if (s.beard === 'goatee') { c.fill(ell(cx, my + 3, 2.8, 2.6), beardM, flat(0.4)); c.fill(rect(cx - 3, my - 1.6, cx + 3, my - 0.4), beardM, flat(0.35)); }
  if (s.beard === 'mustache' || s.beard === 'full' || s.beard === 'big') { c.fill(or(rect(cx - 3.5, my - 1.6, cx + 3.5, my - 0.4), rect(cx - 4.5, my - 0.6, cx - 2.5, my + 1.4), rect(cx + 2.5, my - 0.6, cx + 4.5, my + 1.4)), beardM, flat(0.45)); c.fill(rect(cx - 2, my, cx + 2, my + 1), det('#2a1410'), flat(0.2)); }
  if (s.beard === 'big') for (let y = 56; y < 68; y += 4) c.fill(rect(cx - 1, y, cx + 1, y + 2), c.m('#c8a040', { line: false }), flat(0.7));

  drawMarks();
  featuresAt(cx0);
  drawHair();
  if (s.horns) {
    const hm = c.m(s.hornc || '#d8ccb0');
    for (const side of [-1, 1]) {
      const big = s.horns === 'big', p = bez([cx + side * (rx - 3), cy - ry * 0.45], [cx + side * (rx + (big ? 10 : 6)), cy - ry * 0.4], [cx + side * (rx + (big ? 6 : 3)), cy - ry - (big ? 10 : 6)]);
      c.fill(stroke(p, big ? 4 : 2.8, 0.8), hm, (x, y) => sphere(cx + side * (rx + 3), cy - ry, 8, 10, 0.25)(x, y) - (Math.floor(y) % 3 === 0 ? 0.12 : 0));
    }
  }
  c.popXf();
  drawFront();
  drawPose(P);
  P.fdst = ((m) => (x, y) => { const [a, bb, cc, d, e, f] = m || [1, 0, 0, 1, 0, 0]; return [a * x + cc * y + e, bb * x + d * y + f]; })(c.fwd);
  c.popXf();
  drawVehicle(P, 'front');

  return c.render({ rim: s.rim || accent, ghost: s.ghost || 0 });

  // =============================================================== parts
  function shadeHex(h, dl) { const v = shade(h, dl); return '#' + v.map((n) => n.toString(16).padStart(2, '0')).join(''); }

  function drawOutfit() {
    const o = s.outfit;
    const V = (w0, w1, top = torsoTop - 1) => poly([[cx - w0, top], [cx + w0, top], [cx + w1, 80], [cx - w1, 80]]);
    if (o === 'tank' || o === 'vest') {
      c.fill(torso, skin, torsoS);
      for (const side of [-1, 1]) c.adjust(ell(cx + side * 24 * b, torsoTop + 9, 7 * b, 6), (l) => l + 0.1);
      if (o === 'tank') { c.fill(poly([[cx - 11, torsoTop + 3], [cx + 11, torsoTop + 3], [cx + 17 * b, 80], [cx - 17 * b, 80]]), cloth, torsoS); c.fill(or(rect(cx - 11, torsoTop - 1, cx - 8, torsoTop + 4), rect(cx + 8, torsoTop - 1, cx + 11, torsoTop + 4)), cloth, flat(0.5)); }
      else for (const side of [-1, 1]) c.fill(poly([[cx + side * (nw + 1), torsoTop - 1], [cx + side * 18 * b, torsoTop + 2], [cx + side * 20 * b, 80], [cx + side * 6, 80]]), cloth, torsoS);
      return;
    }
    const base = o === 'labcoat' ? c.m('#e4e8ec') : o === 'firesuit' ? c.m('#c8ccd0') : cloth;
    c.fill(torso, base, torsoS);
    if (o === 'striped') c.adjust((x, y, i) => c.mat[i] === base && Math.floor(y / 3) % 2 === 0 && y > torsoTop + 3, (l) => l - 0.3);
    if (o === 'camo') c.fill((x, y) => torso(x, y) && noise(x >> 2, y >> 2, 21) < 0.4, c.m(s.ic || '#4a5a30', { line: false }), torsoS);
    if (o === 'rags') { for (let i = 0; i < 4; i++) { const px = cx - 26 + Math.floor(c.r() * 48), py = torsoTop + 6 + Math.floor(c.r() * 16); c.fill(rect(px, py, px + 6, py + 5), c.m(shadeHex(s.oc || '#5a4a3a', (c.r() - 0.5) * 0.2)), torsoS); } }
    if (o === 'jacket' || o === 'leather' || o === 'flight' || o === 'coat' || o === 'labcoat' || o === 'striped' || o === 'rags' || o === 'camo') {
      c.fill(V(nw, o === 'coat' || o === 'labcoat' ? 9 : 6), inner, torsoS);
      for (const side of [-1, 1]) c.fill(poly([[cx + side * nw, torsoTop - 2], [cx + side * (nw + 6), torsoTop + 1], [cx + side * (o === 'coat' ? 12 : 9), torsoTop + 16], [cx + side * (o === 'coat' || o === 'labcoat' ? 9 : 6), torsoTop + 14]]), base, (x, y) => torsoS(x, y) + 0.12);
      if (o === 'leather') { c.fill(stroke([[cx + 2, torsoTop + 4], [cx + 6, 80]], 0.5), metal, flat(0.8)); for (const side of [-1, 1]) for (let k = 0; k < 4; k++) c.px(cx + side * (17 + k * 3) * b, torsoTop + 3 + k * 1.5, metal, 0.95); }
      if (o === 'labcoat') { c.fill(rect(cx + 12, torsoTop + 14, cx + 19, torsoTop + 20), c.m('#cfd6dc'), flat(0.5)); c.px(cx + 14, torsoTop + 13, c.e('#3060ff')); c.px(cx + 16, torsoTop + 13, c.e('#ff3030')); }
    }
    if (o === 'flight') for (let k = -14; k <= 14; k += 3.5) c.fill(ell(cx + k, torsoTop + 1 + Math.abs(k) * 0.12, 3, 2.6), c.m(s.fur || '#d8c8a8'), sphere(cx + k, torsoTop, 3, 3));
    if (o === 'trench') {
      c.fill(V(nw - 1, 5), inner, torsoS);
      for (const side of [-1, 1]) c.fill(poly([[cx + side * (nw - 0.5), torsoTop + 6], [cx + side * (nw + 0.5), torsoTop - 9], [cx + side * (nw + 8), torsoTop - 4], [cx + side * 15, torsoTop + 8]]), base, sphere(cx + side * 9, torsoTop - 6, 14, 14, 0.25));
      for (let k = 0; k < 3; k++) c.px(cx - 8, torsoTop + 12 + k * 6, c.m('#2a2a2a', { line: false }), 0.3);
    }
    if (o === 'suit') {
      c.fill(V(nw - 0.5, 6), white, flat(0.8));
      c.fill(poly([[cx - 1.5, torsoTop], [cx + 1.5, torsoTop], [cx + 2.5, torsoTop + 18], [cx, torsoTop + 21], [cx - 2.5, torsoTop + 18]]), c.m(s.tie || accent), flat(0.55));
      for (const side of [-1, 1]) c.fill(poly([[cx + side * nw, torsoTop - 1], [cx + side * (nw + 5), torsoTop + 1], [cx + side * 7, torsoTop + 20], [cx + side * 5.5, torsoTop + 20]]), base, (x, y) => torsoS(x, y) + 0.15);
    }
    if (o === 'armor' || o === 'firesuit' || o === 'sport') {
      const plate = o === 'sport' ? c.m(s.ic || accent) : c.m(shadeHex(s.oc || '#3a4050', o === 'firesuit' ? -0.05 : 0.08));
      c.fill(poly([[cx - 13, torsoTop + 4], [cx + 13, torsoTop + 4], [cx + 15, torsoTop + 20], [cx, torsoTop + 25], [cx - 15, torsoTop + 20]]), plate, sphere(cx - 2, torsoTop + 8, 18, 18, 0.25));
      c.fill(rect(cx - nw - 2, torsoTop - 3, cx + nw + 2, torsoTop + 2), plate, flat(0.45));
      for (const side of [-1, 1]) c.fill(ell(cx + side * 25 * b, torsoTop + 7, 9.5 * b, 6.5), plate, sphere(cx + side * 25 * b - 3, torsoTop + 4, 10 * b, 8, 0.25));
      if (o === 'sport') c.fill((x, y) => torso(x, y) && Math.abs((x - cx) + (y - 66) * 0.8) < 2.2, white, flat(0.8));
    }
    if (o === 'robe' || o === 'gi') {
      c.fill(poly([[cx - nw, torsoTop - 1], [cx + nw + 1, torsoTop - 1], [cx + 4, torsoTop + 10], [cx - 3, torsoTop + 14]]), o === 'gi' ? inner : skin, o === 'gi' ? torsoS : neckS);
      c.fill(stroke([[cx + nw + 1, torsoTop - 1], [cx - 6, 80]], 1.6), o === 'gi' ? c.m(shadeHex(s.oc, -0.1)) : accM, flat(0.6));
      c.fill(stroke([[cx - nw - 1, torsoTop - 1], [cx + 2, torsoTop + 12]], 1.4), o === 'gi' ? c.m(shadeHex(s.oc, -0.1)) : accM, flat(0.6));
    }
    if (o === 'uniform') {
      c.fill(V(nw - 0.5, 1.5), inner, flat(0.4));
      for (const side of [-1, 1]) { c.fill(poly([[cx + side * nw, torsoTop - 1], [cx + side * (nw + 5), torsoTop], [cx + side * (nw + 1), torsoTop + 5]]), base, flat(0.7)); c.fill(rect(cx + side * 22 * b - 4, torsoTop + 3, cx + side * 22 * b + 4, torsoTop + 6), c.m('#c8a040'), flat(0.6)); }
      c.fill(rect(cx - 16, torsoTop + 12, cx - 8, torsoTop + 15), c.m(shadeHex(s.oc, -0.08)), flat(0.4));
    }
    if (o === 'hoodie') {
      for (const side of [-1, 1]) c.fill(ell(cx + side * (nw + 5), torsoTop + 1, 6.5, 4), base, sphere(cx + side * (nw + 5), torsoTop, 7, 5));
      c.fill(ell(cx, torsoTop - 1, nw + 2, 2.5), inner, flat(0.25));
      for (const side of [-1, 1]) c.fill(rect(cx + side * 3, torsoTop + 3, cx + side * 3 + 1, torsoTop + 14), white, flat(0.7));
    }
    if (o === 'overalls') { c.fill(poly([[cx - 10, torsoTop + 8], [cx + 10, torsoTop + 8], [cx + 13, 80], [cx - 13, 80]]), c.m(s.ic || '#3a5a8a'), torsoS); for (const side of [-1, 1]) c.fill(stroke([[cx + side * 8, torsoTop + 9], [cx + side * 15, torsoTop + 1]], 1.3), c.m(s.ic || '#3a5a8a'), flat(0.55)); }
    if (o === 'costume') { c.fill(ell(cx, torsoTop + 14, 6, 6), accM, sphere(cx - 1, torsoTop + 12, 6, 6)); c.fill(poly([[cx, torsoTop + 9], [cx + 3, torsoTop + 15], [cx - 3, torsoTop + 15]]), white, flat(0.8)); }
    if (o === 'firesuit') { c.fill(rect(cx - 34, torsoTop + 16, cx + 34, torsoTop + 19), c.m('#ff8a20'), flat(0.6)); }
  }

  function drawFace() {
    const e = s.eyes;
    const lash = det(shadeHex(skinHex, -0.45));
    const onSkin = (i) => c.mat[i] === skin;
    // sculpt: eye sockets, brow ridge, cheekbone hollows, nose side shadow, under-lip and jaw shading
    c.adjust((x, y, i) => onSkin(i), (l, x, y) => {
      let d = 0;
      for (const ex of [exL + 0.5, exR + 0.5]) {
        const q = ((x + 0.5 - ex) / 4) ** 2 + ((y + 0.5 - ey - 0.2) / 2.6) ** 2;
        if (q < 1) d -= 0.2 * (1 - q);
        const r = ((x + 0.5 - ex) / 4) ** 2 + ((y + 0.5 - ey + 3) / 1.6) ** 2;   // brow ridge catches light
        if (r < 1) d += 0.1 * (1 - r);
      }
      for (const side of [-1, 1]) {   // cheekbone highlight above a hollow
        const hx = cx + side * (rx - 3.5);
        const hi = ((x + 0.5 - hx) / 3) ** 2 + ((y + 0.5 - ey - 3) / 1.5) ** 2;
        if (hi < 1) d += 0.07 * (1 - hi);
        const lo = ((x + 0.5 - hx) / 2.5) ** 2 + ((y + 0.5 - my + 1.5) / 3) ** 2;
        if (lo < 1) d -= (s.gaunt || M.gaunt ? 0.2 : 0.1) * (1 - lo);
      }
      const ul = ((x + 0.5 - cx) / 3) ** 2 + ((y + 0.5 - my - 2.5) / 1.2) ** 2;   // shadow under the lower lip
      if (ul < 1) d -= 0.12 * (1 - ul);
      return l + d;
    });
    const lid = (x) => c.fill(rect(x - 2, ey - 1, x + 3, ey), lash, flat(0.3));
    const eye = (x, iris = s.iris || '#3a2a20', whiteC = '#a8a096') => {
      // narrow, heavy-lidded: dark upper lid, iris tucked under it, muted whites, no cartoon stare
      lid(x);
      c.fill(rect(x - 1, ey, x + 3, ey + 1), det(mixHex(whiteC, skinHex, 0.35)), flat(0.55));
      c.fill(rect(x, ey, x + 2, ey + 1), det(mixHex(iris, '#000000', 0.25)), flat(0.3));
      c.px(x < cx ? x + 1 : x, ey, det('#0a0808'), 0.1);
      c.px(x < cx ? x - 2 : x + 3, ey, lash, 0.3);   // outer corner
      c.fill(rect(x - 1, ey + 1, x + 3, ey + 2), skin, flat(0.3));
    };
    const cyber = (x, col = s.eyec || accent) => { lid(x); c.fill(rect(x - 1, ey, x + 3, ey + 1), c.e(col)); c.glow(x + 0.5, ey + 0.5, 3.5, col, 0.45); };
    const brows = () => {
      if (['shades', 'visor', 'goggles', 'skull', 'domino'].includes(e) || s.hat === 'ninja') return;
      const bm = det(shadeHex(s.bc || s.hc || '#2a201c', -0.08));
      const by = ey - 2;
      for (const x of [exL, exR]) {
        const inner = x < cx ? 1 : -1;   // direction toward the nose
        for (let k = -2; k <= 3; k++) {
          const px = x + (inner > 0 ? k : 1 - k), t = (k + 2) / 5;      // t: 0 outer .. 1 inner
          const yy = by - (s.angry && t < 0.5 ? 1 : 0);
          c.px(px, yy, bm, 0.3);
          if ((t > 0.3 && t < 0.95) || M.brow) c.px(px, yy - 1, bm, 0.5);
        }
      }
    };
    brows();
    if (e === 'normal' || e === 'mono') { eye(exL); e === 'mono' ? cyber(exR) : eye(exR); }
    if (e === 'cyber') { cyber(exL); cyber(exR); }
    if (e === 'red') { eye(exL, '#ff2020', '#f0d0c8'); eye(exR, '#ff2020', '#f0d0c8'); c.px(exL, ey, c.e('#ff3030')); c.px(exR, ey, c.e('#ff3030')); }
    if (e === 'milky') { lid(exL); lid(exR); c.fill(or(rect(exL - 1, ey, exL + 2, ey + 1), rect(exR - 1, ey, exR + 2, ey + 1)), det('#dfe6e0'), flat(0.85)); }
    if (e === 'slit') { for (const x of [exL, exR]) { lid(x); c.fill(rect(x - 1, ey, x + 2, ey + 1), c.e(s.eyec || '#ffd030')); c.px(x, ey, det('#101010'), 0.1); } }
    if (e === 'glow') { for (const x of [exL, exR]) { c.fill(rect(x - 1, ey - 0.5, x + 2, ey + 1), c.e(s.eyec || '#e8ffff')); c.glow(x + 0.5, ey + 0.5, 4, s.eyec || '#bff', 0.5); } }
    if (e === 'closed') for (const x of [exL, exR]) c.fill(rect(x - 1, ey, x + 2, ey + 1), skin, flat(K(0)));
    if (e === 'shades') {
      c.fill(or(rect(exL - 3, ey - 1, exR + 4, ey + 2), rect(cx - rx + 0.5, ey - 1, cx + rx - 0.5, ey)), c.m(s.shadec || '#14161c'), (x, y) => (Math.abs((x - exL) - (y - ey) * 1.0 - 0.5) < 0.8 || Math.abs((x - exR) - (y - ey) - 0.5) < 0.8 ? 0.95 : 0.15));
      c.px(exR + 1, ey - 1, c.e(mixHex(accent, '#ffffff', 0.4)));
    }
    if (e === 'visor') { c.fill(rect(cx - rx + 0.5, ey - 1, cx + rx - 0.5, ey + 2), c.e(s.eyec || accent)); c.fill(rect(cx - rx + 0.5, ey + 1, cx + rx - 0.5, ey + 2), c.e(mixHex(s.eyec || accent, '#000000', 0.35))); c.glow(cx, ey, rx + 4, s.eyec || accent, 0.35); }
    if (e === 'goggles') { c.fill(rect(cx - rx, ey - 1, cx + rx, ey + 1), dark, flat(0.3)); for (const x of [exL, exR]) { c.fill(ell(x + 0.5, ey + 0.5, 3.2, 2.8), metal, sphere(x, ey, 3.5, 3.5)); c.fill(ell(x + 0.5, ey + 0.5, 2, 1.7), c.e(s.eyec || '#ff5a3a')); } }
    if (e === 'domino') { c.fill(poly([[cx - rx + 0.5, ey - 2], [cx + rx - 0.5, ey - 2], [cx + rx - 1.5, ey + 2.5], [cx, ey + 1.5], [cx - rx + 1.5, ey + 2.5]]), c.m(s.maskc || accent), flat(0.5)); c.fill(or(rect(exL - 1, ey, exL + 2, ey + 1), rect(exR - 1, ey, exR + 2, ey + 1)), white, flat(0.85)); }
    if (e === 'skull') {
      c.fill(and(headT, (x, y) => y < my + 3.5 && y > cy - ry * 0.75), c.m('#e8e4d8'), headS);
      for (const x of [exL, exR]) c.fill(ell(x + 0.5, ey + 0.5, 3, 2.6), dark, flat(0.1));
      for (const x of [exL, exR]) c.px(x, ey, c.e(s.eyec || '#ff8a1a'));
      c.fill(poly([[cx - 1.5, ey + 5], [cx + 1.5, ey + 5], [cx, ey + 2.5]]), dark, flat(0.1));
      c.fill(rect(cx - 4, my, cx + 4, my + 1), dark, flat(0.1));
      for (let x = cx - 3; x <= cx + 3; x += 2) c.fill(rect(x, my - 1, x + 1, my + 2), dark, flat(0.1));
      return;
    }
    // nose: lit bridge, shadowed right side, nostrils and a cast shadow beneath
    const nb = M.tusks ? 1 : 0, nl = M.tusks ? 6 : 5;
    c.adjust((x, y, i) => onSkin(i) && y > ey && y < ey + nl + 1 && x >= cx && x < cx + 1, (l) => l + 0.12);
    c.adjust((x, y, i) => onSkin(i) && y > ey + 1 && y < ey + nl && x >= cx + 1 && x < cx + 2, (l) => l - 0.14);
    c.px(cx - 1 - nb, ey + nl, lash, 0.3); c.px(cx + 1 + nb, ey + nl, lash, 0.3);
    c.fill(rect(cx - nb, ey + nl, cx + 1 + nb, ey + nl + 1), skin, flat(0.5));
    c.adjust((x, y, i) => onSkin(i) && y >= ey + nl + 1 && y < ey + nl + 2 && Math.abs(x + 0.5 - cx - 0.5) < 2, (l) => l - 0.12);
    if (s.hat === 'ninja' || has('respirator') || has('mask')) return;
    // mouth: thin and set; expressions read through the corners, not teeth
    const mouthDark = det(shadeHex(skinHex, -0.34)), lipC = s.fem || s.lips ? mixHex(s.lips || '#9a4a50', skinHex, 0.45) : null;
    const line = (x0, x1, y) => c.fill(rect(x0, y, x1, y + 1), mouthDark, flat(0.2));
    if (s.mouth === 'snarl') { line(cx - 3, cx + 3, my); c.fill(rect(cx - 1, my, cx + 2, my + 1), det('#b8b0a0'), flat(0.5)); c.px(cx + 3, my - 1, mouthDark); }
    else if (s.mouth === 'grin' || s.mouth === 'smile') { line(cx - 2, cx + 3, my); c.px(cx + 3, my - 1, mouthDark); }   // smirk
    else if (s.mouth === 'frown') { line(cx - 2, cx + 2, my); c.px(cx - 3, my + 1, mouthDark); c.px(cx + 2, my + 1, mouthDark); }
    else line(cx - 2, cx + 3, my);
    c.fill(rect(cx - 2, my + 1, cx + 2, my + 2), lipC ? det(lipC) : skin, flat(lipC ? 0.45 : 0.62));
    if (lipC) c.fill(rect(cx - 1, my - 1, cx + 2, my), det(shadeHex(lipC, -0.08)), flat(0.4));
    if (M.tusks || s.tusks) {
      const t = s.tusks || M.tusks;
      for (const x of t === 2 ? [cx - 4, cx + 3] : [cx - 3, cx + 2]) c.fill(rect(x, my - t - 0.5, x + (t === 2 ? 2 : 1), my + 1), bone, sphere(x, my - 2, 2, 3));
    }
    if (s.fangs) { c.px(cx - 2, my + 1, white, 0.9); c.px(cx + 1, my + 1, white, 0.9); }
  }

  function drawMarks() {
    if (has('datajack')) { c.fill(rect(cx - rx + 1.5, ey - 1, cx - rx + 3.5, ey + 1), metal, flat(0.7)); c.px(cx - rx + 2, ey - 1, c.e(accent)); }
    if (has('chromejaw')) { c.fill(and(headT, (x, y) => x > cx - 0.5 && y > ey + 2.5), c.m('#b8c4d0'), sphere(cx, cy + 4, rx + 2, ry + 4, 0.25)); c.fill(rect(cx, ey + 3, cx + rx, ey + 4), dark, flat(0.2)); c.fill(rect(cx, my, cx + 4, my + 1), dark, flat(0.1)); for (let x = cx + 1; x < cx + 4; x += 2) c.px(x, my, white, 0.9); }
    if (has('respirator')) { c.fill(poly([[cx - 5, ey + 3], [cx + 5, ey + 3], [cx + 6.5, my + 3], [cx, my + 5], [cx - 6.5, my + 3]]), c.m('#3a4048'), sphere(cx - 1, ey + 5, 8, 8)); for (const side of [-1, 1]) c.fill(ell(cx + side * 6, my + 1.5, 2.4, 2.4), c.m('#7a8490'), sphere(cx + side * 6 - 1, my, 3, 3)); c.fill(rect(cx - 2, my + 1, cx + 2, my + 2), c.e(s.eyec || '#7aff4a')); }
    if (has('mask')) c.fill(and(headT, poly([[cx - rx - 1, ey + 2.5], [cx + rx + 1, ey + 2.5], [cx + rx, cy + ry], [cx, cy + ry + 6], [cx - rx, cy + ry]])), c.m(s.maskc || accent), (x, y) => headS(x, y) - (noise(x >> 1, y >> 1, 4) < 0.15 ? 0.25 : 0));
    if (has('warpaint')) for (const side of [-1, 1]) for (const dy of [3, 5]) c.fill(rect(Math.min(cx + side * rx * 0.3, cx + side * rx * 0.8), ey + dy, Math.max(cx + side * rx * 0.3, cx + side * rx * 0.8), ey + dy + 1), det(s.paintc || accent), flat(0.55));
    if (has('tattoo')) { const tm = det(s.tatc || accent); for (const [x, y] of [[exR + 3, ey - 4], [exR + 4, ey - 3], [exR + 4, ey - 2], [exR + 3, ey + 2], [exR + 3, ey + 3], [exR + 2, ey + 4], [exR + 3, ey + 6], [exR + 4, ey + 5]]) c.px(x, y, tm, 0.5); }
    if (has('circuit')) { const cm = c.e(s.circ || accent); for (const [x, y] of [[exL - 3, ey + 2], [exL - 3, ey + 3], [exL - 3, ey + 4], [exL - 2, ey + 5], [exL - 1, ey + 5], [exL - 1, ey + 6], [exR + 3, ey - 3], [exR + 3, ey - 4], [exR + 2, ey - 5]]) c.px(x, y, cm); }
    if (has('scar')) for (let k = -4; k <= 4; k++) c.px(exL + Math.round(k * 0.5), ey + k, c.m('#d88a80', { line: false }), 0.8);
    if (has('stitches')) for (let k = -4; k <= 5; k++) { c.px(exR + 1 + Math.round(k * 0.6), ey + k, det('#40202a'), 0.2); if (k % 2 === 0) c.px(exR + Math.round(k * 0.6), ey + k, det('#40202a'), 0.2); }
    if (has('earring')) { c.px(cx - rx, ey + 4, c.m('#e8c050', { line: false }), 0.9); c.px(cx + rx - 1, ey + 4, c.m('#e8c050', { line: false }), 0.9); }
    if (has('necktat')) for (let y = cy + ry; y < torsoTop + 2; y++) for (let x = cx - nw; x < cx - nw + 3; x++) if (noise(x, y, 6) < 0.55) c.px(x, y, det(s.tatc || '#2a6a8a'), 0.5);
  }

  function drawHair() {
    const st = s.hair, hat = s.hat;
    if (hat === 'ninja') {
      c.fill(and(or(headT, ell(cx, cy, rx + 1.5, ry + 1.5), rect(cx - nw - 1, cy, cx + nw + 1, torsoTop + 2)), not(rect(cx - rx + 1, ey - 2, cx + rx - 1, ey + 2))), c.m(s.hatc || '#1c1c24'), sphere(cx, cy, rx + 2, ry + 4, 0.18));
      if (s.band) c.fill(and(ell(cx, cy, rx + 1.6, ry + 1.6), rect(0, ey - 5, W, ey - 3)), c.m(s.band), flat(0.55));
      return;
    }
    if (st && st !== 'bald' && !['helmet', 'lamp'].includes(hat)) {
      if (st === 'buzz') c.fill(hairT(), c.m(mixHex(skinHex, s.hc || '#2a201c', 0.6)), (x, y) => hairS(x, y) - (noise(x, y, 9) < 0.18 ? 0.12 : 0));
      else if (st === 'mohawk') {
        c.fill(and(hairT(), (x) => Math.abs(x - cx) > 3), c.m(mixHex(skinHex, '#3a3030', 0.35), { line: false }), hairS);
        const fin = or(...[[-2.5, 8, -2.5], [0, 14, 0], [2.5, 10, 2.5]].map(([ox, h, lean]) => poly([[cx + ox - 3, cy - ry * 0.2], [cx + ox + lean, cy - ry - h], [cx + ox + 3, cy - ry * 0.2]])));
        c.fill(fin, hairM, (x, y) => sphere(cx - 2, cy - ry - 6, 6, 12, 0.25)(x, y) - (Math.floor(x) % 2 ? 0.08 : 0));
      } else if (st === 'spikes') {
        c.fill(hairT(), hairM, (x, y) => strands(hairS(x, y), x, y));
        for (let a = -160; a <= -20; a += 28) { const r = (a * Math.PI) / 180, bx = cx + Math.cos(r) * rx * 0.8, by = cy - 2 + Math.sin(r) * ry * 0.85, tx = cx + Math.cos(r) * (rx + 8), ty = cy - 2 + Math.sin(r) * (ry + 8), px = -Math.sin(r) * 3, py = Math.cos(r) * 3; c.fill(poly([[bx - px, by - py], [tx, ty], [bx + px, by + py]]), hairM, sphere(cx - 3, cy - ry, rx + 8, ry + 6, 0.25)); }
      } else if (st === 'topknot') {
        c.fill(ell(cx, cy - ry - 2, 3.6, 3), hairM, sphere(cx - 1, cy - ry - 3, 4, 4));
        c.fill(rect(cx - 2, cy - ry + 0.5, cx + 2, cy - ry + 1.5), accM, flat(0.6));
      } else {
        const t = st === 'slick' ? and(hairT(), (x, y) => y < cy - ry * 0.3 + ((x - cx) / rx) ** 2 * ry * 0.5) : hairT();
        c.fill(t, hairM, (x, y) => (st === 'slick' ? hairS(x, y) + ((Math.floor(x * 0.6 + y) % 5 === 0) ? 0.25 : 0) : strands(hairS(x, y), x, y)));
        if (st === 'messy' || st === 'wild') c.fill((x, y) => ell(cx, cy - 2, rx + 2.5, ry + 2.5)(x, y) && y < cy - ry * 0.5 && noise(x >> 1, y >> 1, 12) < 0.55, hairM, hairS);
        if (['long', 'bob', 'dreads'].includes(st)) c.fill(and(ell(cx, cy + 4, rx + 2.5, ry + 8), (x, y) => Math.abs(x - cx) > rx - 2.5 && y > cy - 4 && y < (st === 'bob' ? cy + ry - 1 : cy + ry + 8)), hairM, (x, y) => (st === 'dreads' && Math.floor(y) % 3 === 0 ? 0.15 : 0.45 + (x < cx ? 0.1 : -0.1)));
        if (st === 'afro') c.fill((x, y) => ell(cx, cy - 4, rx + 7, ry + 4.5)(x, y) && y < cy - ry * 0.2 + ((x - cx) / rx) ** 2 * 6, hairM, (x, y) => sphere(cx - 2, cy - 6, rx + 7, ry + 5, 0.2)(x, y) - (noise(x, y, 2) < 0.25 ? 0.12 : 0));
      }
    }
    if (hood) {
      const ring = and(ell(cx, cy + 1, rx + 6, ry + 5.5), not(ell(cx, cy + 2.5, rx + 1.2, ry + 2.2)), (x, y) => y < cy + ry + 4);
      c.fill(ring, hoodM, sphere(cx, cy - 2, rx + 7, ry + 7, 0.18));
      if (hat === 'habit') c.fill(and(ell(cx, cy + 2.5, rx + 2.6, ry + 3.4), not(ell(cx, cy + 3, rx + 0.4, ry + 1.6)), (x, y) => y < cy + ry * 0.4), c.m('#ecece4'), flat(0.75));
      if (hat === 'wolf') for (const side of [-1, 1]) { c.fill(poly([[cx + side * 4, cy - ry - 3], [cx + side * 9, cy - ry - 13], [cx + side * 12, cy - ry - 1]]), hoodM, sphere(cx + side * 8, cy - ry - 6, 6, 8)); c.fill(poly([[cx - 5, cy - ry - 3], [cx + 5, cy - ry - 3], [cx + 3, cy - ry + 3], [cx - 3, cy - ry + 3]]), hoodM, flat(0.55)); c.px(cx - 3, cy - ry - 1, c.e('#ffd040')); c.px(cx + 2, cy - ry - 1, c.e('#ffd040')); }
    }
    const hc = c.m(s.hatc || accent);
    if (hat === 'beanie' || hat === 'bandana') {
      const lowY = cy - ry * (hat === 'bandana' ? 0.42 : 0.3);
      c.fill(and(ell(cx, cy - 1, rx + (hat === 'bandana' ? 0.9 : 1.6), ry + 2), (x, y) => y < lowY), hc, (x, y) => sphere(cx, cy - 3, rx + 2, ry + 3, 0.2)(x, y) - (hat === 'beanie' && Math.floor(x) % 2 === 0 ? 0.1 : 0) - (hat === 'bandana' && noise(x >> 1, y >> 1, 3) < 0.2 ? 0.3 : 0));
      if (hat === 'beanie') c.fill(and(ell(cx, cy - 1, rx + 2, ry + 2.4), rect(0, lowY - 3, W, lowY)), hc, flat(0.4));
      else c.fill(ell(cx + rx + 1, lowY - 2, 2.2, 2.2), hc, flat(0.5));
    }
    if (hat === 'cap') {
      c.fill(and(ell(cx, cy - 1, rx + 1.3, ry + 1.6), (x, y) => y < cy - ry * 0.38), hc, sphere(cx, cy - 4, rx + 2, ry + 2, 0.2));
      c.fill(and(ell(cx - 1, cy - ry * 0.38, rx + 4.5, 2.4), (x, y) => y > cy - ry * 0.38 - 1), hc, flat(0.25));
      c.fill(rect(cx - 2, cy - ry * 0.75, cx + 2, cy - ry * 0.75 + 2), c.m(s.logo || '#e8e8e0', { line: false }), flat(0.7));
    }
    if (hat === 'helmet' || hat === 'lamp') {
      const hm = c.m(s.hatc || s.oc || '#4a5868');
      c.fill(or(and(ell(cx, cy - 1, rx + 2.6, ry + 2.6), (x, y) => y < ey - 1), and(ell(cx, cy, rx + 2.6, ry + 2.6), (x, y) => Math.abs(x - cx) > rx - 1.5 && y < ey + 5)), hm, sphere(cx, cy - 3, rx + 3, ry + 3, 0.22));
      c.fill(rect(cx - 1, cy - ry - 2, cx + 1, cy - ry * 0.4), c.m(shadeHex(s.hatc || s.oc || '#4a5868', 0.12)), flat(0.8));
      if (hat === 'lamp') { c.fill(rect(cx - 2, cy - ry * 0.75, cx + 2, cy - ry * 0.75 + 3), c.e('#fff2b0')); c.glow(cx, cy - ry * 0.6, 12, '#fff0a0', 0.55); }
    }
    if (hat === 'fedora') {
      const by = cy - ry * 0.35;
      c.adjust((x, y, i) => c.mat[i] === skin && y > by && y < ey - 0.5, (l) => l * 0.55);
      c.fill(and(ell(cx, by - 3, rx + 1.2, ry * 0.62), (x, y) => y < by && y > cy - ry - 4.5), hc, sphere(cx, by - 6, rx + 2, 8, 0.2));
      c.fill(rect(cx - rx - 1, by - 3, cx + rx + 1, by - 1), c.m(s.band || '#1a1a1a'), flat(0.3));
      c.fill(ell(cx, by, rx + 8, 2.6), hc, (x, y) => (y < by ? 0.6 : 0.3));
    }
    if (hat === 'beret') c.fill(ell(cx - 2, cy - ry * 0.62, rx + 3.5, 4.5), hc, sphere(cx - 4, cy - ry, rx + 4, 6, 0.2));
    if (hat === 'headband') { const y0 = cy - ry * 0.48; c.fill(and(or(headT, ell(cx, cy, rx + 1.4, ry + 1.4)), rect(0, y0, W, y0 + 2.2)), hc, flat(0.55)); c.fill(poly([[cx + rx, y0], [cx + rx + 7, y0 + 6], [cx + rx + 5, y0 + 8], [cx + rx, y0 + 2]]), hc, flat(0.45)); }
    if (has('trodes')) { const y0 = cy - ry * 0.55; c.fill(and(ell(cx, cy, rx + 1.4, ry + 1.4), rect(0, y0, W, y0 + 1)), metal, flat(0.7)); for (const x of [cx - 6, cx, cx + 6]) { c.px(x, y0, c.e(accent)); } c.fill(stroke([[cx - rx - 1, y0 + 1], [cx - rx - 2, cy + ry]], 0.5), dark, flat(0.3)); }
    if (has('goggles-up')) { const y0 = cy - ry * 0.6; c.fill(and(ell(cx, cy, rx + 1.4, ry + 1.4), rect(0, y0, W, y0 + 2)), dark, flat(0.3)); for (const x of [exL, exR]) { c.fill(ell(x + 0.5, y0 + 1, 3, 2.6), metal, sphere(x, y0, 3, 3)); c.fill(ell(x + 0.5, y0 + 1, 1.8, 1.5), c.m(s.lensc || '#5ab0ff'), flat(0.8)); } }
    if (has('feathers')) for (let k = 0; k < 3; k++) { const fx = cx - rx - 1 - k * 1.5, fy = cy + k * 2; c.fill(stroke([[fx, fy], [fx - 2 - k, fy + 11]], 1.4, 0.6), c.m(['#e8e0d0', '#a0522d', '#3a3a3a'][k]), flat(0.6)); }
    if (has('headdress')) for (let k = -3; k <= 3; k++) { const a = (-90 + k * 18) * Math.PI / 180; c.fill(stroke([[cx + Math.cos(a) * rx * 0.6, cy - 2 + Math.sin(a) * ry * 0.7], [cx + Math.cos(a) * (rx + 10), cy - 2 + Math.sin(a) * (ry + 10)]], 1.6, 0.8), c.m(k % 2 ? '#e8e0d0' : (s.hatc || '#a03020')), flat(0.6)); }
  }

  function drawFront() {
    if (has('cyberarm')) {
      const chrome = c.m('#9aa8b6'), seam = det('#2a3038');
      c.fill(and(torso, (x) => x > cx + 20 * b), chrome, (x, y) => torsoS(x, y) + 0.15);
      c.fill(and(torso, (x, y) => x > cx + 20 * b && y > torsoTop + 14 && Math.floor(y) % 5 === 0), seam, flat(0.2));
      c.fill(poly([[cx + 15 * b, torsoTop + 1], [cx + 27 * b, torsoTop + 3], [cx + 34 * b, torsoTop + 12], [cx + 20 * b, torsoTop + 13]]), c.m('#b8c4d0'), (x, y) => 0.95 - (x - cx - 15 * b) / 40 - (y - torsoTop) / 30);
      for (const [px, py] of [[cx + 19 * b, torsoTop + 4], [cx + 25 * b, torsoTop + 6], [cx + 29 * b, torsoTop + 10]]) c.px(px, py, det('#eef4f8'), 0.95);
      c.px(cx + 24 * b, torsoTop + 9, c.e(accent)); c.glow(cx + 24 * b, torsoTop + 9, 3, accent, 0.4);
    }
    if (has('spikes')) for (const side of [-1, 1]) for (let k = 0; k < 3; k++) { const bx = cx + side * (16 + k * 5) * b, by = torsoTop + 1 + k * 2; c.fill(poly([[bx - 1.6, by + 1], [bx + side * 1.5, by - 6], [bx + 1.6, by + 1]]), metal, sphere(bx - 1, by - 3, 3, 5, 0.3)); }
    if (has('chains')) for (let k = 0; k < 14; k++) c.px(cx - 20 + k * 2.6, torsoTop + 9 + k * 1.2, metal, k % 2 ? 0.9 : 0.5);
    if (has('bandolier')) { c.fill(stroke([[cx - 22, torsoTop + 2], [cx + 18, 80]], 2), c.m('#5a3a20'), flat(0.45)); for (let k = 0; k < 4; k++) c.fill(ell(cx - 16 + k * 9, torsoTop + 7 + k * 6, 2.3, 2.6), c.m('#4a6a2a'), sphere(cx - 17 + k * 9, torsoTop + 6 + k * 6, 3, 3)); }
    if (has('badge')) { c.fill(poly([[cx + 12, torsoTop + 9], [cx + 18, torsoTop + 9], [cx + 18, torsoTop + 14], [cx + 15, torsoTop + 17], [cx + 12, torsoTop + 14]]), c.m('#e0b840'), sphere(cx + 14, torsoTop + 11, 4, 5, 0.3)); }
    if (has('pendant')) { c.fill(stroke([[cx - nw - 1, torsoTop], [cx, torsoTop + 11], [cx + nw + 1, torsoTop]], 0.45), c.m('#c8a040', { line: false }), flat(0.6)); c.fill(ell(cx, torsoTop + 12, 1.8, 1.8), c.e(s.pendc || accent)); c.glow(cx, torsoTop + 12, 5, s.pendc || accent, 0.4); }
    if (has('bones')) { c.fill(stroke([[cx - nw - 1, torsoTop], [cx, torsoTop + 9], [cx + nw + 1, torsoTop]], 0.45), dark, flat(0.3)); c.fill(ell(cx, torsoTop + 10.5, 2, 1.8), bone, flat(0.7)); c.px(cx - 1, torsoTop + 10, dark, 0.1); c.px(cx + 1, torsoTop + 10, dark, 0.1); }
    if (has('collar')) { c.fill(rect(cx - nw - 0.5, torsoTop - 6, cx + nw + 0.5, torsoTop - 3), c.m('#2a2a2a'), flat(0.4)); for (let x = cx - nw + 1; x < cx + nw; x += 3) c.px(x, torsoTop - 7, metal, 0.95); }
    if (has('armband')) { c.fill(rect(cx - 33 * b, torsoTop + 14, cx - 25 * b, torsoTop + 19), c.m(s.bandc || '#c01818'), flat(0.55)); c.fill(rect(cx - 30 * b, torsoTop + 15, cx - 28 * b, torsoTop + 18), white, flat(0.8)); }
    if (has('sparkle')) for (let k = 0; k < 14; k++) { const x = 8 + Math.floor(c.r() * 64), y = torsoTop + 4 + Math.floor(c.r() * 24); if (c.mat[y * W + x] >= 0) c.px(x, y, c.e(k % 2 ? '#ffffff' : accent)); }
    if (has('paint')) for (let k = 0; k < 18; k++) { const x = 6 + Math.floor(c.r() * 68), y = torsoTop + 2 + Math.floor(c.r() * 25); if (c.mat[y * W + x] >= 0) c.px(x, y, c.m(['#ff3da0', '#3dd0ff', '#ffe03d'][k % 3], { line: false }), 0.7); }
    if (has('knife')) { c.fill(stroke([[62, 79], [66, 72]], 1.3), dark, flat(0.4)); c.fill(poly([[65, 72], [73, 58], [68, 73]]), c.m('#d8e0e8'), (x, y) => (x < 69 ? 0.95 : 0.5)); }
    if (has('monowhip')) { const pts = bez([6, 78], [30, 54], [74, 70], 20); for (const [x, y] of pts) c.px(x, y, c.e(s.whipc || accent)); c.glow(30, 66, 18, s.whipc || accent, 0.25); }
    if (has('fire')) { for (let x = 0; x < W; x++) { const h = 6 + noise(x >> 1, 1, c.seed) * 14; for (let y = Math.floor(H - h); y < H; y++) c.px(x, y, c.e((H - y) / h > 0.55 ? '#ff5a10' : '#ffc040')); } c.glow(40, 80, 30, '#ff8a20', 0.4); }
    if (has('magic')) {
      const hx = s.handx || 15, col = s.magicc || accent;
      c.fill(or(ell(hx, 72, 5, 5.5), rect(hx - 4, 64, hx - 2, 70), rect(hx - 1, 62, hx + 1, 70), rect(hx + 2, 63, hx + 4, 70), rect(hx - 5, 75, hx + 5, 80)), skin, sphere(hx - 2, 66, 7, 10));
      c.fill(ell(hx, 57, 4.5, 4.5), c.e(col)); c.fill(ell(hx - 0.5, 56.5, 2, 2), c.e('#ffffff'));
      c.glow(hx, 57, 16, col, 0.6);
      for (let k = 0; k < 8; k++) c.px(hx - 8 + Math.floor(c.r() * 16), 46 + Math.floor(c.r() * 14), c.e(k % 2 ? '#ffffff' : col));
    }
    if (has('fists')) for (const fx of [12, 68]) { c.fill(ell(fx, 74, 6, 5.5), skin, sphere(fx - 2, 72, 6, 6)); c.fill(rect(fx - 5, 72, fx + 5, 73), skin, flat(K(1))); c.glow(fx, 73, 12, s.magicc || accent, 0.6); }
    if (has('drone')) { const dx = 64, dy = 14; c.fill(ell(dx, dy, 6, 3), c.m('#5a6470'), sphere(dx - 2, dy - 2, 6, 4)); c.fill(or(rect(dx - 10, dy - 4, dx - 3, dy - 3), rect(dx + 3, dy - 4, dx + 10, dy - 3)), c.m('#c8d0d8', { line: false }), flat(0.7)); c.px(dx, dy + 1, c.e('#ff3030')); c.glow(dx, dy + 1, 5, '#ff3030', 0.4); }
    if (has('wisps')) for (let k = 0; k < 10; k++) { const a = c.r() * Math.PI * 2, r = rx + 6 + c.r() * 8, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * 0.9; c.px(x, y, c.e(k % 3 ? (s.neon || accent) : '#ffffff')); c.glow(x, y, 3, s.neon || accent, 0.3); }
    if (has('chip')) { c.fill(rect(cx - rx + 1, ey - 2, cx - rx + 4, ey + 1), c.m('#2a8a4a'), flat(0.6)); c.px(cx - rx + 2, ey - 2, c.e('#ffe040')); }
  }
}

export function mixHex(a, b, t) { return '#' + mix(hex(a), hex(b), t).map((n) => n.toString(16).padStart(2, '0')).join(''); }
