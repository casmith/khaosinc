// Tiny pixel-art toolkit: materials with shaded ramps, shape fills, outlines,
// rim light, emissive glow, 15-bit color, and a dependency-free PNG encoder.
import { deflateSync } from 'node:zlib';

export const W = 80, H = 80;
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]].map((r) => r.map((v) => (v + 0.5) / 16));
export const bayer = (x, y) => BAYER[y & 3][x & 3];
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

// ---------- color ----------
export function hex(h) {
  if (Array.isArray(h)) return h;
  h = h.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
export const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
function rgb2hsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hsl2rgb(h, s, l) {
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255));
}
const toward = (h, t, amt) => { const d = ((t - h + 540) % 360) - 180; return (h + d * amt + 360) % 360; };
// 5 shades: 0 outline, 1 shadow, 2 dark mid, 3 base, 4 highlight. Shadows drift cool, highlights warm.
export function ramp(c) {
  const [h, s, l] = rgb2hsl(hex(c));
  return [-0.36, -0.2, -0.09, 0, 0.13].map((o) => {
    const t = o < 0 ? -o / 0.36 : o / 0.13;
    const hh = s < 0.06 ? h : o < 0 ? toward(h, 245, (o < -0.3 ? 0.12 : 0.2) * t) : toward(h, 50, 0.16 * t);
    const ss = o < -0.3 ? s * 0.55 : clamp(s + (o < 0 ? 0.08 * t : -0.05 * t));
    return hsl2rgb(hh, ss, clamp(l + o * (o > 0 && l > 0.8 ? 0.5 : 1), 0.035, 0.97));
  });
}
export const shade = (c, dl) => { const [h, s, l] = rgb2hsl(hex(c)); return hsl2rgb(h, s, clamp(l + dl)); };

// ---------- deterministic noise ----------
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function hashStr(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
export const noise = (x, y, s = 0) => { let h = Math.imul((x | 0) * 374761393 + (y | 0) * 668265263 + s * 2246822519, 1274126177); h ^= h >>> 13; return ((Math.imul(h, 1103515245) >>> 0) % 10000) / 10000; };

// ---------- shapes (tests take pixel-center coordinates) ----------
export const ell = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
export const rect = (x0, y0, x1, y1) => (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1;
export function poly(pts) {
  return (x, y) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
}
export const and = (...f) => (x, y) => f.every((t) => t(x, y));
export const or = (...f) => (x, y) => f.some((t) => t(x, y));
export const not = (f) => (x, y) => !f(x, y);
// thick polyline / bezier as a union of discs
export function stroke(pts, r0, r1 = r0) {
  return (x, y) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
      const t = clamp(((x - ax) * dx + (y - ay) * dy) / L);
      const r = r0 + (r1 - r0) * ((i + t) / (pts.length - 1));
      if ((x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 <= r * r) return true;
    }
    return false;
  };
}
export function bez(p0, p1, p2, n = 12) {
  return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]]; });
}

// ---------- lighting ----------
const LV = (() => { const v = [-0.52, -0.62, 0.58]; const n = Math.hypot(...v); return v.map((c) => c / n); })();
export const sphere = (cx, cy, rx, ry, amb = 0.2) => (x, y) => {
  let nx = (x - cx) / rx, ny = (y - cy) / ry, d = nx * nx + ny * ny;
  if (d > 1) { const k = 1 / Math.sqrt(d); nx *= k; ny *= k; d = 1; }
  const nz = Math.sqrt(1 - d);
  return amb + (1 - amb) * Math.max(0, nx * LV[0] + ny * LV[1] + nz * LV[2]);
};
export const cyl = (cx, hw, top, amb = 0.18) => (x, y) => {
  const nx = clamp((x - cx) / hw, -0.98, 0.98);
  const ny = y < top + 10 ? -0.75 * (1 - (y - top) / 10) : 0.12;
  const nz = Math.sqrt(Math.max(0.02, 1 - nx * nx));
  const n = Math.hypot(nx, ny, nz);
  return (amb + (1 - amb) * Math.max(0, (nx * LV[0] + ny * LV[1] + nz * LV[2]) / n)) * (1 - (y - top) / 160);
};
export const flat = (v) => () => v;
// exact ramp index k (0..4) without dithering
export const K = (k) => (k <= 0 ? -1 : (k - 1) / 3.999 + 1e-4);

// ---------- canvas ----------
export class Canvas {
  constructor(seed) {
    this.bg = Array.from({ length: W * H }, () => [0, 0, 0]);
    this.mat = new Int16Array(W * H).fill(-1);
    this.lum = new Float32Array(W * H);
    this.layer = new Int32Array(W * H);
    this.mats = [];
    this.cache = new Map();
    this.layerN = 0;
    this.glows = [];
    this.r = rng(seed);
    this.seed = seed;
    this.xf = [];          // stack of forward affine transforms [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f
    this.fwd = null; this.inv = null;
  }
  // Rotate (radians) and scale about (ox, oy), then translate by (dx, dy). Nested pushes compose.
  pushXf({ ox = 40, oy = 40, rot = 0, scale = 1, dx = 0, dy = 0 } = {}) {
    const cs = Math.cos(rot) * scale, sn = Math.sin(rot) * scale;
    let m = [cs, sn, -sn, cs, ox - cs * ox + sn * oy + dx, oy - sn * ox - cs * oy + dy];
    if (this.fwd) { const [a, b, c, d, e, f] = this.fwd; m = [a * m[0] + c * m[1], b * m[0] + d * m[1], a * m[2] + c * m[3], b * m[2] + d * m[3], a * m[4] + c * m[5] + e, b * m[4] + d * m[5] + f]; }
    this.xf.push(this.fwd); this.setXf(m);
  }
  popXf() { this.setXf(this.xf.pop() || null); }
  setXf(m) {
    this.fwd = m;
    if (!m) { this.inv = null; return; }
    const [a, b, c, d, e, f] = m, det = a * d - b * c;
    this.inv = [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
  }
  src(x, y) { if (!this.inv) return [x, y]; const [a, b, c, d, e, f] = this.inv; return [a * x + c * y + e, b * x + d * y + f]; }
  dst(x, y) { if (!this.fwd) return [x, y]; const [a, b, c, d, e, f] = this.fwd; return [a * x + c * y + e, b * x + d * y + f]; }
  m(color, opts = {}) {
    const key = `${color}|${opts.line !== false}`;
    if (!this.cache.has(key)) { this.cache.set(key, this.mats.length); this.mats.push({ ramp: ramp(color), line: opts.line !== false }); }
    return this.cache.get(key);
  }
  e(color) {
    const key = `E${color}`;
    if (!this.cache.has(key)) { this.cache.set(key, this.mats.length); this.mats.push({ emit: hex(color), line: false }); }
    return this.cache.get(key);
  }
  fill(test, m, sh = flat(0.6), opt = {}) {
    this.layerN++;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const [sx, sy] = this.src(x + 0.5, y + 0.5);
      if (!test(sx, sy)) continue;
      const i = y * W + x;
      if (opt.only && !opt.only(i)) continue;
      this.mat[i] = m; this.lum[i] = typeof sh === 'function' ? sh(sx, sy) : sh; this.layer[i] = this.layerN;
    }
  }
  px(x, y, m, l = 0.6) {
    [x, y] = this.dst(x + 0.5, y + 0.5); x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = y * W + x; this.mat[i] = m; this.lum[i] = l; this.layer[i] = ++this.layerN;
  }
  // tweak lum of existing pixels (shadows, textures)
  adjust(test, fn) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (this.mat[i] < 0) continue;
      const [sx, sy] = this.src(x + 0.5, y + 0.5);
      if (test(sx, sy, i)) this.lum[i] = fn(this.lum[i], sx - 0.5, sy - 0.5, i);
    }
  }
  glow(x, y, r, color, k = 0.5) { [x, y] = this.dst(x, y); this.glows.push({ x, y, r, c: hex(color), k }); }
  bgFill(fn) { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) this.bg[y * W + x] = fn(x, y, this.bg[y * W + x]); }

  // Dystopian grade, applied before emissives and glows so neon stays hot against a grim, smoggy world:
  // desaturate, crush shadows toward a cold teal, sicken the mids, darken the backdrop harder than the figure,
  // add acid-rain streaks and grime to the backdrop, a heavy vignette and faint scanlines.
  grade(out, isFig, scan = true) {
    const shadow = [6, 14, 18], smog = [92, 104, 84];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, fig = isFig(i);
      let [r, g, b] = out[i];
      const l = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
      const desat = fig ? 0.28 : 0.4;
      r += (l * 255 - r) * desat; g += (l * 255 - g) * desat; b += (l * 255 - b) * desat;
      if (!fig) {
        // grime + rain + low smog haze
        const n = noise(x >> 1, y >> 1, 77) - 0.5;
        r += n * 14; g += n * 14; b += n * 12;
        if ((x * 2 + y * 5) % 23 === 0 && noise(x >> 2, y >> 3, 13) > 0.55) { r += 16; g += 20; b += 24; }
        const haze = Math.max(0, (y - H * 0.55) / (H * 0.45)) * 0.22;
        r += (smog[0] - r) * haze; g += (smog[1] - g) * haze; b += (smog[2] - b) * haze;
      }
      const curve = (v) => 255 * Math.pow(Math.max(0, v) / 255, fig ? 1.15 : 1.25) * (fig ? 0.9 : 0.8);
      r = curve(r); g = curve(g); b = curve(b);
      const t = Math.pow(1 - Math.min(1, l * 1.8), 2) * 0.45;
      r += (shadow[0] - r) * t; g += (shadow[1] - g) * t; b += (shadow[2] - b) * t;
      const d = Math.hypot((x + 0.5 - W / 2) / (W / 2), (y + 0.5 - H * 0.45) / (H / 2));
      const vig = 1 - Math.min(0.5, Math.max(0, d - 0.6) * 0.8);
      const sl = scan && y % 2 ? 0.93 : 1;
      out[i] = [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v * vig * sl))));
    }
  }

  // 1996 PC high-color look: continuous shading across the ramp, soft dark edges instead of hard outlines,
  // surface texture, anti-aliased silhouettes, smooth glows, film grain, and RGB565 with a fine ordered dither.
  renderPC({ rim, ghost, grade }) {
    const N = W * H, isFig = (i) => this.mat[i] >= 0;
    const lerpRamp = (r, l) => {
      const v = clamp(l) * 3, b = Math.min(2, Math.floor(v));
      return mix(r[1 + b], r[2 + b], v - b).map((c) => c);
    };
    const edge = new Float32Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, mi = this.mat[i], m = this.mats[mi];
      if (!m || m.emit) continue;
      let e = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const j = Y * W + X, mj = this.mat[j];
        if (mj < 0) e = Math.max(e, m.line ? 0.55 : 0.25);
        else if (mj !== mi && this.layer[j] < this.layer[i] && !this.mats[mj].emit && m.line) e = Math.max(e, 0.42);
      }
      edge[i] = e;
    }
    // distance (in px, capped) to the background, for soft form shadow toward silhouettes
    const dist = new Float32Array(N).fill(9);
    for (let i = 0; i < N; i++) if (!isFig(i)) dist[i] = 0;
    for (let pass = 0; pass < 2; pass++) for (let k = 0; k < N; k++) {
      const i = pass ? N - 1 - k : k, x = i % W, y = (i / W) | 0, s = pass ? 1 : -1;
      if (x + s >= 0 && x + s < W) dist[i] = Math.min(dist[i], dist[i + s] + 1);
      if (y + s >= 0 && y + s < H) dist[i] = Math.min(dist[i], dist[i + s * W] + 1);
    }
    const out = this.bg.map((c) => c.slice());
    const rimC = rim && hex(rim);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!isFig(i)) continue;
      const m = this.mats[this.mat[i]];
      let c;
      if (m.emit) c = m.emit;
      else {
        const l0 = this.lum[i];
        if (l0 < 0) c = mix(m.ramp[0], m.ramp[1], 0.35);
        else {
          // contact shadow from a layer above-left, plus fine surface texture
          const tex = (noise(x, y, this.mat[i] * 7 + 3) - 0.5) * 0.07 + (noise(x >> 1, y >> 1, this.mat[i]) - 0.5) * 0.05;
          const ao = Math.max(0, 1 - dist[i] / 5) * 0.22;
          const lc = 0.5 + (l0 - 0.5) * 1.35;   // punchier key light
          c = lerpRamp(m.ramp, lc + tex - ao);
          if (l0 > 0.86) c = mix(c, [255, 244, 230], (l0 - 0.86) * 1.6);   // soft specular
        }
        if (edge[i]) c = mix(c, m.ramp[0], edge[i]);
        if (rimC && x + 1 < W && !isFig(i + 1)) c = mix(c, rimC, 0.45);
        else if (rimC && x + 2 < W && !isFig(i + 2) && l0 > 0.4) c = mix(c, rimC, 0.18);
      }
      out[i] = ghost && !m.emit ? mix(out[i], c, 1 - ghost) : c;
    }
    // anti-alias silhouettes: blend boundary pixels with their neighbours
    const aa = out.map((c) => c.slice());
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x; let diff = false; const acc = [0, 0, 0];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const j = i + dx + dy * W; if (isFig(j) !== isFig(i)) diff = true;
        for (let k = 0; k < 3; k++) acc[k] += out[j][k];
      }
      if (diff) aa[i] = mix(out[i], acc.map((v) => v / 4), 0.4);
    }
    if (grade) this.grade(aa, isFig, false);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const m = this.mats[this.mat[y * W + x]];
      if (!m?.emit) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const j = Y * W + X; if (this.mats[this.mat[j]]?.emit) continue;
        aa[j] = mix(aa[j], m.emit, 0.1 / (dx * dx + dy * dy));
      }
    }
    for (const g of this.glows) {
      for (let y = Math.max(0, Math.floor(g.y - g.r)); y < Math.min(H, g.y + g.r); y++) for (let x = Math.max(0, Math.floor(g.x - g.r)); x < Math.min(W, g.x + g.r); x++) {
        const d = Math.hypot(x + 0.5 - g.x, y + 0.5 - g.y) / g.r; if (d >= 1) continue;
        const i = y * W + x, a = Math.min(0.8, g.k * (1 - d) ** 2);
        aa[i] = aa[i].map((v, k) => v + (255 - v) * (g.c[k] / 255) * a * 0.9);   // screen blend
      }
    }
    // film grain, then RGB565 high color with a fine ordered dither
    return aa.map((c, i) => {
      const x = i % W, y = (i / W) | 0, gr = (noise(x, y, this.seed + 91) - 0.5) * 10, d = bayer(x, y) - 0.5;
      const q = (v, bits) => { const n = (1 << bits) - 1; return Math.round(clamp(Math.round((v + gr) / 255 * n + d) / n) * 255); };
      return [q(c[0], 5), q(c[1], 6), q(c[2], 5)];
    });
  }

  render({ rim = null, ghost = 0, grade = true, style = 'pc' } = {}) {
    if (style === 'pc') return this.renderPC({ rim, ghost, grade });
    const N = W * H, isFig = (i) => this.mat[i] >= 0;
    const idx = new Int8Array(N).fill(-1);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, m = this.mats[this.mat[i]];
      if (!m || m.emit) continue;
      const l = this.lum[i];
      if (l < 0) { idx[i] = 0; continue; }
      const v = clamp(l) * 3.999, b = Math.floor(v), f = clamp((v - b - 0.5) * 4 + 0.5);
      idx[i] = 1 + Math.min(3, b + (f > bayer(x, y) ? 1 : 0));
    }
    // selective outline: silhouette edges, plus edges of later shapes over earlier, different materials
    const outline = new Uint8Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, mi = this.mat[i], m = this.mats[mi];
      if (!m || !m.line) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const j = Y * W + X, mj = this.mat[j];
        if (mj < 0 || (mj !== mi && this.layer[j] < this.layer[i] && !this.mats[mj].emit)) { outline[i] = 1; break; }
      }
    }
    for (let i = 0; i < N; i++) if (outline[i]) idx[i] = 0;
    const out = this.bg.map((c) => c.slice());
    const rimC = rim && hex(rim);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!isFig(i)) continue;
      const m = this.mats[this.mat[i]];
      let c = m.emit ? m.emit : m.ramp[idx[i]];
      if (rimC && !m.emit && !outline[i] && x + 2 < W && outline[i + 1] && !isFig(i + 2)) c = mix(c, rimC, 0.6);
      if (rimC && !m.emit && !outline[i] && y > 1 && x + 1 < W && outline[i - W + 1] && !isFig(i - 2 * W + 2) && idx[i] >= 3) c = mix(c, rimC, 0.35);
      out[i] = ghost && !m.emit ? mix(out[i], c, 1 - ghost) : c;
    }
    if (grade) this.grade(out, isFig);
    // emissive bleed
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const m = this.mats[this.mat[y * W + x]];
      if (!m?.emit) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const j = Y * W + X; if (this.mats[this.mat[j]]?.emit) continue;
        out[j] = mix(out[j], m.emit, dx && dy ? 0.12 : 0.22);
      }
    }
    // soft glows, quantized to dithered steps for the 16-bit look
    for (const g of this.glows) {
      for (let y = Math.max(0, Math.floor(g.y - g.r)); y < Math.min(H, g.y + g.r); y++) for (let x = Math.max(0, Math.floor(g.x - g.r)); x < Math.min(W, g.x + g.r); x++) {
        const d = Math.hypot(x + 0.5 - g.x, y + 0.5 - g.y) / g.r; if (d >= 1) continue;
        const a = g.k * (1 - d) ** 2, q = Math.floor(a * 6 + bayer(x, y)) / 6;
        if (q > 0) out[y * W + x] = mix(out[y * W + x], g.c, Math.min(0.85, q));
      }
    }
    // 15-bit color, like the SNES/Genesis-era palettes
    return out.map((c) => c.map((v) => (v >> 3) * 8 + (v >> 3) / 4 | 0));
  }
}

// ---------- PNG ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function png(pixels, w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const c = pixels[y * w + x]; raw.set(c, y * (w * 3 + 1) + 1 + x * 3); } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
