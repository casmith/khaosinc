// Battle sprite pipeline (needs ComfyUI on COMFY, default http://127.0.0.1:8188).
//   node tools/sprites/make-sprites.mjs design <id...>        4 candidate designs per crew (raw/<id>/design-N.png)
//   node tools/sprites/make-sprites.mjs frames <id> [pick]    idle/attack/hit frames from the chosen design
//     (FRAMES=magic-2 to redo only some frames; add RESEED=n to try another seed, which picks.json remembers)
//   node tools/sprites/make-sprites.mjs pack <id...>          post-process frames into src/ui/sprites/<id>.png
//   node tools/sprites/make-sprites.mjs portrait <id...>      80×80 head-and-shoulders portrait from the idle frame
// Picks and seeds are recorded in picks.json so sheets can be regenerated.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { upload, run, workflow, alive } from './comfy.mjs';
import { STYLE, NEGATIVE, SPRITES, ACTION } from './crews.mjs';
import { ANIMS, renderSkeleton } from './skeletons.mjs';
import { decodePng, encodePng, blank } from './pngio.mjs';
import { hashStr, rng, bayer, png } from '../pixel.mjs';

const here = (p) => new URL(p, import.meta.url);
const RAW = here('./raw/'), OUT = here('../../src/ui/sprites/'), FACES = here('../../src/ui/portraits/'), PICKS = here('./picks.json');
const picks = existsSync(PICKS) ? JSON.parse(readFileSync(PICKS, 'utf8')) : {};
const savePicks = () => writeFileSync(PICKS, JSON.stringify(picks, null, 2) + '\n');
export const FRAME = 128, SCALE = 8;
export const ORDER = (attack) => ['idle', ...ANIMS[attack], ...ANIMS.hit];

const prompt = (id, f = 'idle') => `${STYLE}, ${SPRITES[id].desc}, ${ACTION[f]}`;
async function poseFile(frame) { return upload(`pose-${frame}.png`, renderSkeleton(frame)); }

async function design(id) {
  const dir = new URL(`${id}/`, RAW); mkdirSync(dir, { recursive: true });
  const seed = hashStr(id) % 1e9;
  const imgs = await run(workflow({ prompt: prompt(id), negative: NEGATIVE, pose: await poseFile('idle'), seed, batch: 4, prefix: `design-${id}` }));
  imgs.forEach((b, n) => writeFileSync(new URL(`design-${n}.png`, dir), b));
  picks[id] = { ...(picks[id] || {}), seed }; savePicks();
  console.log(`${id}: ${imgs.length} designs`);
}

async function frames(id, pick) {
  const dir = new URL(`${id}/`, RAW), p = picks[id] || {};
  if (pick !== undefined) p.pick = +pick;
  p.pick ??= 0;
  const ref = await upload(`ref-${id}.png`, readFileSync(new URL(`design-${p.pick}.png`, dir)));
  const seed = (p.seed ?? hashStr(id) % 1e9) + p.pick;   // batch item n used seed + n in ComfyUI's batch noise; keep it close
  // FRAMES=magic-2 regenerates just those frames; RESEED=n tries another seed for them and records it in picks.json
  const only = process.env.FRAMES?.split(','), reseed = only && process.env.RESEED !== undefined ? +process.env.RESEED : null;
  if (reseed !== null) for (const f of only) (p.reseed ??= {})[f] = reseed;
  const seedOf = (f) => seed + (p.reseed?.[f] ?? 0);
  for (const f of ORDER(SPRITES[id].attack).filter((f) => !only || only.includes(f))) {
    const [img] = await run(workflow({ prompt: prompt(id, f), negative: NEGATIVE, pose: await poseFile(f), ref, seed: seedOf(f), control: f === 'idle' ? 0.9 : 1, controlEnd: f === 'idle' ? 0.85 : 1, ipWeight: f === 'idle' ? 0.75 : f.startsWith('melee') ? 0.5 : 0.6, prefix: `frame-${id}-${f}` }));
    writeFileSync(new URL(`${f}.png`, dir), img);
    console.log(`${id}: ${f}`);
  }
  picks[id] = p; savePicks();
}

// ---------------------------------------------------------------- post-processing
function keyBackground(im) {
  const { width: w, height: h, data } = im, border = [];
  for (let x = 0; x < w; x += 4) border.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y += 4) border.push(y * w, y * w + w - 1);
  const med = [0, 1, 2].map((k) => { const v = border.map((i) => data[i * 4 + k]).sort((a, b) => a - b); return v[v.length >> 1]; });
  const dist = (i) => Math.hypot(data[i * 4] - med[0], data[i * 4 + 1] - med[1], data[i * 4 + 2] - med[2]);
  const seen = new Uint8Array(w * h), stack = [];
  for (const i of border) if (dist(i) < 46) { seen[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop(); data[i * 4 + 3] = 0; const x = i % w, y = (i / w) | 0;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) if (j >= 0 && !seen[j] && dist(j) < 46) { seen[j] = 1; stack.push(j); }
  }
  // pockets of background enclosed by the figure (between legs, under arms): key big near-exact matches
  const lab = new Int32Array(w * h).fill(-1);
  for (let s0 = 0; s0 < w * h; s0++) {
    if (lab[s0] >= 0 || data[s0 * 4 + 3] === 0 || dist(s0) >= 24) continue;
    const comp = [s0]; lab[s0] = s0;
    for (let k = 0; k < comp.length; k++) {
      const i = comp[k], x = i % w, y = (i / w) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) if (j >= 0 && lab[j] < 0 && data[j * 4 + 3] && dist(j) < 24) { lab[j] = s0; comp.push(j); }
    }
    if (comp.length > 300) for (const i of comp) data[i * 4 + 3] = 0;
  }
  // floor shadow: low-saturation pixels darker than the background, in the band around the feet
  for (let y = Math.floor(h * 0.9); y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; if (!data[i + 3]) continue;
    const mx = Math.max(data[i], data[i + 1], data[i + 2]), mn = Math.min(data[i], data[i + 1], data[i + 2]);
    if (mx - mn < 22 && mx < med[0] * 0.95 && mx > 50) data[i + 3] = 0;
  }
  return im;
}
function downscale(im) {
  const W = im.width / SCALE, out = blank(W, W);
  for (let by = 0; by < W; by++) for (let bx = 0; bx < W; bx++) {
    let n = 0; const acc = [0, 0, 0];
    for (let y = 0; y < SCALE; y++) for (let x = 0; x < SCALE; x++) { const i = ((by * SCALE + y) * im.width + bx * SCALE + x) * 4; if (im.data[i + 3] > 128) { n++; for (let k = 0; k < 3; k++) acc[k] += im.data[i + k]; } }
    const o = (by * W + bx) * 4;
    if (n > SCALE * SCALE * 0.45) { for (let k = 0; k < 3; k++) out.data[o + k] = acc[k] / n; out.data[o + 3] = 255; }
  }
  return out;
}
// median-cut palette shared across all frames of a crew, then a dark outline and a grim grade
function medianCut(colors, n) {
  let boxes = [colors];
  while (boxes.length < n) {
    boxes.sort((a, b) => b.length - a.length);
    const box = boxes.shift(); if (box.length < 2) { boxes.push(box); break; }
    const rng = [0, 1, 2].map((k) => Math.max(...box.map((c) => c[k])) - Math.min(...box.map((c) => c[k])));
    const k = rng.indexOf(Math.max(...rng)); box.sort((a, b) => a[k] - b[k]);
    boxes.push(box.slice(0, box.length >> 1), box.slice(box.length >> 1));
  }
  return boxes.map((b) => [0, 1, 2].map((k) => b.reduce((a, c) => a + c[k], 0) / b.length));
}
function finish(frames) {
  const cols = [];
  for (const f of frames) for (let i = 0; i < f.data.length; i += 4) if (f.data[i + 3]) cols.push([f.data[i], f.data[i + 1], f.data[i + 2]]);
  const pal = medianCut(cols, 28).map((c) => { const l = (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11); return c.map((v) => Math.round((v + (l - v) * 0.2) * 0.9)); });
  for (const f of frames) {
    const { width: w, data } = f;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3]) {
      let best = 0, bd = 1e9; for (let k = 0; k < pal.length; k++) { const d = (data[i] - pal[k][0]) ** 2 + (data[i + 1] - pal[k][1]) ** 2 + (data[i + 2] - pal[k][2]) ** 2; if (d < bd) { bd = d; best = k; } }
      data[i] = pal[best][0]; data[i + 1] = pal[best][1]; data[i + 2] = pal[best][2];
    }
    const a = Uint8Array.from({ length: w * w }, (_, i) => data[i * 4 + 3]);
    for (let i = 0; i < w * w; i++) {
      if (a[i]) continue; const x = i % w, y = (i / w) | 0;
      if ((x > 0 && a[i - 1]) || (x < w - 1 && a[i + 1]) || (y > 0 && a[i - w]) || (y < w - 1 && a[i + w])) { data[i * 4] = 10; data[i * 4 + 1] = 10; data[i * 4 + 2] = 14; data[i * 4 + 3] = 255; }
    }
  }
  return frames;
}
function pack(id) {
  const dir = new URL(`${id}/`, RAW), order = ORDER(SPRITES[id].attack);
  const frames = finish(order.map((f) => downscale(keyBackground(decodePng(readFileSync(new URL(`${f}.png`, dir)))))));
  const sheet = blank(FRAME * frames.length, FRAME);
  frames.forEach((f, n) => { for (let y = 0; y < FRAME; y++) sheet.data.set(f.data.subarray(y * FRAME * 4, (y + 1) * FRAME * 4), (y * sheet.width + n * FRAME) * 4); });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(new URL(`${id}.png`, OUT), encodePng(sheet));
  const manPath = new URL('sprites.json', OUT), man = existsSync(manPath) ? JSON.parse(readFileSync(manPath, 'utf8')) : {};
  man[id] = { attack: SPRITES[id].attack, frame: FRAME, frames: order };
  writeFileSync(manPath, JSON.stringify(Object.fromEntries(Object.entries(man).sort()), null, 1) + '\n');
  console.log(`${id}: packed ${order.join(' ')}`);
}

// ---------------------------------------------------------------- portrait
// Head and shoulders cropped from the full-res idle frame, so hire cards and the crew panel show
// the same character as the battle view. Replaces the code-drawn portrait for that crew.
const PW = 80;
function backdrop(id) {
  const r = rng(hashStr(`face-${id}`)), px = new Float32Array(PW * PW * 3);
  const neon = [[255, 63, 164], [63, 230, 255], [255, 176, 63], [150, 255, 90], [160, 110, 255]];
  const glows = Array.from({ length: 2 }, () => ({ x: r() * PW, y: 8 + r() * 40, rad: 10 + r() * 16, c: neon[Math.floor(r() * neon.length)] }));
  const wins = Array.from({ length: 26 }, () => [Math.floor(r() * PW), Math.floor(r() * 55), r() < 0.7]);
  for (let y = 0; y < PW; y++) for (let x = 0; x < PW; x++) {
    const t = y / PW, o = (y * PW + x) * 3;
    let c = [10 + 10 * t, 13 + 9 * t, 20 + 12 * t];
    for (const g of glows) { const d = Math.hypot(x - g.x, y - g.y) / g.rad; if (d < 1) for (let k = 0; k < 3; k++) c[k] += g.c[k] * 0.16 * (1 - d) ** 2; }
    const v = 1 - 0.55 * Math.min(1, Math.hypot(x - PW / 2, y - PW / 2) / (PW * 0.75));
    for (let k = 0; k < 3; k++) px[o + k] = c[k] * v;
  }
  for (const [x, y, warm] of wins) { const o = (y * PW + x) * 3, c = warm ? [150, 110, 50] : [50, 130, 150]; for (let k = 0; k < 3; k++) px[o + k] = px[o + k] * 0.4 + c[k] * 0.45; }
  return px;
}
function portrait(id) {
  const im = keyBackground(decodePng(readFileSync(new URL(`${id}/idle.png`, RAW))));
  const { width: w, height: h, data } = im, on = (x, y) => data[(y * w + x) * 4 + 3] > 128;
  let top = h, bot = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(x, y)) { top = Math.min(top, y); bot = Math.max(bot, y); }
  const fig = bot - top, side = Math.round(fig * 0.42);
  let sx = 0, n = 0;   // centre on the head: opaque pixels in the top eighth of the figure
  for (let y = top; y < top + fig * 0.12; y++) for (let x = 0; x < w; x++) if (on(x, y)) { sx += x; n++; }
  const cx = n ? sx / n : w / 2, x0 = cx - side / 2, y0 = top - side * 0.1, sc = side / PW;
  const bg = backdrop(id), out = [];
  for (let py = 0; py < PW; py++) for (let px = 0; px < PW; px++) {
    let a = 0, acc = [0, 0, 0], cnt = 0;
    for (let yy = Math.floor(y0 + py * sc); yy < y0 + (py + 1) * sc; yy++) for (let xx = Math.floor(x0 + px * sc); xx < x0 + (px + 1) * sc; xx++) {
      cnt++; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const i = (yy * w + xx) * 4; if (data[i + 3] > 128) { a++; for (let k = 0; k < 3; k++) acc[k] += data[i + k]; }
    }
    const o = (py * PW + px) * 3, solid = a > cnt * 0.5;
    let c = solid ? acc.map((v) => v / a) : [bg[o], bg[o + 1], bg[o + 2]];
    if (solid) { const l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; c = c.map((v) => (v + (l - v) * 0.15) * 0.9); }
    out.push({ c, solid });
  }
  // dark outline around the figure, then 16-bit (RGB565) with an ordered dither like the other portraits
  const px = out.map(({ c, solid }, i) => {
    const x = i % PW, y = (i / PW) | 0;
    if (!solid && [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => out[(y + dy) * PW + x + dx]?.solid && x + dx >= 0 && x + dx < PW)) c = [10, 10, 14];
    const d = bayer(x, y) - 0.5;
    return c.map((v, k) => { const lv = k === 1 ? 4 : 8; return Math.max(0, Math.min(255, Math.round((v + d * lv) / lv) * lv)); });
  });
  mkdirSync(FACES, { recursive: true });
  writeFileSync(new URL(`${id}.png`, FACES), png(px, PW, PW));
  console.log(`${id}: portrait`);
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'pack') args.forEach(pack);   // crew portraits now come from tools/crew-portraits/; `portrait` still makes the old sprite crop
else if (cmd === 'portrait') args.forEach(portrait);
else {
  if (!(await alive())) { console.error('ComfyUI is not reachable; start it first'); process.exit(1); }
  if (cmd === 'design') for (const id of args) await design(id);
  else if (cmd === 'frames') await frames(args[0], args[1]);
  else console.log('usage: design <id...> | frames <id> [pick] | pack <id...>');
}
