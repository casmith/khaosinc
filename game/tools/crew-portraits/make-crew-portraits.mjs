// Crew portrait pipeline (needs ComfyUI on COMFY, default http://127.0.0.1:8188).
// A front-facing, chest-up portrait per crew, steered by its battle sprite (same description, and the
// chosen sprite design as an IP-Adapter reference) so the portrait and the fighter match.
//   node tools/crew-portraits/make-crew-portraits.mjs design [id...]    candidates (raw/<id>/design-N.png); all crews if none given
//   node tools/crew-portraits/make-crew-portraits.mjs pack <id> [pick]  pixelate the chosen candidate into src/ui/portraits/<id>.png
//   node tools/crew-portraits/make-crew-portraits.mjs sheet [from] [n]  contact sheet of candidates (raw/candidates.png), one crew per row
// Picks and seeds are recorded in picks.json.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { run, upload, sceneWorkflow, alive } from '../sprites/comfy.mjs';
import { SPRITES } from '../sprites/crews.mjs';
import { CREWS } from '../../src/engine/data.js';
import { decodePng, encodePng, blank } from '../sprites/pngio.mjs';
import { hashStr, bayer } from '../pixel.mjs';

const here = (p) => new URL(p, import.meta.url);
const RAW = here('./raw/'), OUT = here('../../src/ui/portraits/'), PICKS = here('./picks.json');
const SPRITE_RAW = here('../sprites/raw/'), SPRITE_PICKS = JSON.parse(readFileSync(here('../sprites/picks.json'), 'utf8'));
const picks = existsSync(PICKS) ? JSON.parse(readFileSync(PICKS, 'utf8')) : {};
const savePicks = () => writeFileSync(PICKS, JSON.stringify(Object.fromEntries(Object.entries(picks).sort()), null, 2) + '\n');

export const STYLE = 'close-up pixel art portrait, face and shoulders fill the frame, 16-bit 1990s PC game character portrait, chest-up bust, facing the viewer, front view, holding or showing their signature weapon, gritty cyberpunk street fantasy, dramatic lighting, dark night city background with soft neon glow, detailed shading';
export const NEGATIVE = 'blurry, photo, 3d render, text, letters, words, watermark, signature, logo, frame, border, ui, full body, legs, multiple people, crowd, side view, profile, cropped head, cartoon, anime, chibi, flat vector, white background, plain background';
export const SIZE = 120, SCALE = 8, BATCH = 3;   // 960×960 rendered, box-filtered down 8×

const ids = () => CREWS.map((c) => c.id).filter((id) => SPRITES[id]);

async function design(id) {
  const dir = new URL(`${id}/`, RAW); mkdirSync(dir, { recursive: true });
  const seed = picks[id]?.seed ?? hashStr(`crew-face-${id}`) % 1e9;
  const sp = SPRITE_PICKS[id], refFile = sp && new URL(`${id}/design-${sp.pick ?? 0}.png`, SPRITE_RAW);
  const ref = refFile && existsSync(refFile) ? await upload(`face-ref-${id}.png`, bustCrop(decodePng(readFileSync(refFile)))) : null;
  const imgs = await run(sceneWorkflow({ prompt: `${SPRITES[id].desc}, ${STYLE}`, negative: NEGATIVE, seed, batch: BATCH, width: SIZE * SCALE, height: SIZE * SCALE, ref: process.env.NOREF ? null : ref, ipWeight: +(process.env.IPW || 0.35), prefix: `crewface-${id}` }));
  imgs.forEach((b, n) => writeFileSync(new URL(`design-${n}.png`, dir), b));
  picks[id] = { ...(picks[id] || {}), seed }; savePicks();
  console.log(`${id}: ${imgs.length} designs`);
}

// The sprite design cropped to head and chest (a square from the top of the figure), so the reference
// carries a portrait's framing as well as the character's look.
function bustCrop(im) {
  const { width: w, height: h, data } = im, bg = [data[0], data[1], data[2]];
  const on = (x, y) => { const i = (y * w + x) * 4; return Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]) > 60; };
  let top = h, bot = 0;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (on(x, y)) { top = Math.min(top, y); bot = Math.max(bot, y); }
  const fig = Math.max(1, bot - top), side = Math.round(fig * 0.5);
  let sx = 0, n = 0;
  for (let y = top; y < top + fig * 0.12; y += 2) for (let x = 0; x < w; x += 2) if (on(x, y)) { sx += x; n++; }
  const cx = n ? sx / n : w / 2, x0 = Math.round(cx - side / 2), y0 = Math.round(top - side * 0.08);
  const out = blank(side, side);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const X = x0 + x, Y = y0 + y, o = (y * side + x) * 4;
    if (X >= 0 && Y >= 0 && X < w && Y < h) { const i = (Y * w + X) * 4; out.data[o] = data[i]; out.data[o + 1] = data[i + 1]; out.data[o + 2] = data[i + 2]; }
    else { out.data[o] = bg[0]; out.data[o + 1] = bg[1]; out.data[o + 2] = bg[2]; }
    out.data[o + 3] = 255;
  }
  return encodePng(out);
}

// Box-filter down, a light grade, then RGB565 with an ordered dither like the other portraits.
function pixelate(im) {
  const out = blank(SIZE, SIZE);
  for (let by = 0; by < SIZE; by++) for (let bx = 0; bx < SIZE; bx++) {
    const acc = [0, 0, 0];
    for (let y = 0; y < SCALE; y++) for (let x = 0; x < SCALE; x++) { const i = ((by * SCALE + y) * im.width + bx * SCALE + x) * 4; for (let k = 0; k < 3; k++) acc[k] += im.data[i + k]; }
    let c = acc.map((v) => v / (SCALE * SCALE));
    const l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    c = c.map((v) => (v + (l - v) * 0.1) * 0.95);
    const d = bayer(bx, by) - 0.5, o = (by * SIZE + bx) * 4;
    c.forEach((v, k) => { const lv = k === 1 ? 4 : 8; out.data[o + k] = Math.max(0, Math.min(255, Math.round((v + d * lv) / lv) * lv)); });
    out.data[o + 3] = 255;
  }
  return out;
}

function pack(id, pick) {
  const p = picks[id] || {};
  if (pick !== undefined) p.pick = +pick;
  p.pick ??= 0;
  mkdirSync(OUT, { recursive: true });
  writeFileSync(new URL(`${id}.png`, OUT), encodePng(pixelate(decodePng(readFileSync(new URL(`${id}/design-${p.pick}.png`, RAW))))));
  picks[id] = p; savePicks();
  console.log(`${id}: packed design ${p.pick}`);
}

// Candidates for crews [from, from+n), one crew per row, plus the battle sprite's idle frame for comparison.
function sheet(from = 0, n = 999) {
  const list = ids().filter((id) => existsSync(new URL(`${id}/design-0.png`, RAW))).slice(+from, +from + +n);
  const cw = SIZE + 4, s = blank(cw * (BATCH + 1), cw * list.length);
  list.forEach((id, r) => {
    for (let k = 0; k < BATCH; k++) {
      const f = new URL(`${id}/design-${k}.png`, RAW); if (!existsSync(f)) continue;
      const px = pixelate(decodePng(readFileSync(f)));
      for (let y = 0; y < SIZE; y++) s.data.set(px.data.subarray(y * SIZE * 4, (y + 1) * SIZE * 4), ((r * cw + y + 2) * s.width + k * cw + 2) * 4);
    }
    const idle = new URL(`../../src/ui/sprites/${id}.png`, import.meta.url);   // first 128px frame, scaled to fit
    if (existsSync(idle)) { const im = decodePng(readFileSync(idle)); for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const si = ((Math.floor(y * 128 / SIZE)) * im.width + Math.floor(x * 128 / SIZE)) * 4, o = ((r * cw + y + 2) * s.width + BATCH * cw + 2 + x) * 4;
      if (im.data[si + 3]) { s.data[o] = im.data[si]; s.data[o + 1] = im.data[si + 1]; s.data[o + 2] = im.data[si + 2]; } else { s.data[o] = 30; s.data[o + 1] = 34; s.data[o + 2] = 44; }
      s.data[o + 3] = 255;
    } }
  });
  writeFileSync(new URL('candidates.png', RAW), encodePng(s));
  console.log(`sheet rows: ${list.join(' ')}`);
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'pack') pack(args[0], args[1]);
else if (cmd === 'sheet') sheet(args[0], args[1]);
else if (cmd === 'design') {
  if (!(await alive())) { console.error('ComfyUI is not reachable; start it first'); process.exit(1); }
  for (const id of args.length ? args : ids()) await design(id);
} else console.log('usage: design [id...] | pack <id> [pick] | sheet [from] [n]');
