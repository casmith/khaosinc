// Crew portrait pipeline (needs ComfyUI on COMFY, default http://127.0.0.1:8188).
// Each crew gets a driver's-licence style ID photo: straight-on head and shoulders, drawn in the style
// of its battle sprite (the chosen sprite design is the IP-Adapter reference), then cropped to ID
// framing, cut out of its plain backdrop and composited onto a blurred venue scene.
//   node tools/crew-portraits/make-crew-portraits.mjs design [id...]    candidates (raw-id/<id>/design-N.png); all crews still missing if none given
//   node tools/crew-portraits/make-crew-portraits.mjs pack <id> [pick]  finish the chosen candidate into src/ui/portraits/<id>.png
//   node tools/crew-portraits/make-crew-portraits.mjs sheet [from] [n]  contact sheet of finished candidates (raw-id/candidates.png), one crew per row
// Picks, seeds and per-crew finishing options are recorded in picks.json: "backdrop" (a venue id) and
// "fillBottom" (also clear backdrop reaching the bottom edge, e.g. between arms and body).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { run, upload, sceneWorkflow, alive } from '../sprites/comfy.mjs';
import { SPRITES } from '../sprites/crews.mjs';
import { CREWS } from '../../src/engine/data.js';
import { decodePng, encodePng, blank } from '../sprites/pngio.mjs';
import { hashStr, bayer } from '../pixel.mjs';

const here = (p) => new URL(p, import.meta.url);
const RAW = here('./raw-id/'), OUT = here('../../src/ui/portraits/'), PICKS = here('./picks.json');
const VENUE_ART = here('../../src/ui/venues/');
const SPRITE_RAW = here('../sprites/raw/'), SPRITE_PICKS = JSON.parse(readFileSync(here('../sprites/picks.json'), 'utf8'));
const picks = existsSync(PICKS) ? JSON.parse(readFileSync(PICKS, 'utf8')) : {};
const savePicks = () => writeFileSync(PICKS, JSON.stringify(Object.fromEntries(Object.entries(picks).sort()), null, 2) + '\n');

export const SIZE = 120, RENDER = 960, BATCH = 3, IPW = 0.55, CROP = 0.55, BACKDROP = 'tenements';
const STYLE_HEAD = "chunky pixel art, low resolution 16-bit sprite style, limited palette, driver's license ID photo of";
const STYLE_TAIL = 'close-up head and shoulders filling the frame, symmetrical front view, both eyes facing the camera, centered, flat unsmiling expression, flat even flash lighting, plain light grey backdrop, 1990s PC game portrait';
export const NEGATIVE = 'blurry, smooth, painterly, high detail, photo, 3d render, text, letters, watermark, logo, frame, border, card, ui, full body, legs, weapon, multiple people, side view, profile, three-quarter view, dramatic lighting, neon, dark background, cartoon, anime, chibi';

// Where a sprite description doesn't match how its sprite came out, describe the sprite instead.
const DESC = {
  'road-trolls': 'a muscular troll biker, shaggy ginger hair, big curved chrome metal horns, dark wraparound sunglasses, grey chainmail vest open over a bare muscular chest',
};
// An ID photo shows no weapon, spell or legs: drop those parts of the sprite description.
const OFF_FRAME = /\b(holding|gripping|wielding|casting|brandishing|aiming|raised|extending|carrying|swinging|boots|trousers|pants|jeans|sandals|sneakers|shoes|cargo|no cape)\b/i;
export const describe = (id) => DESC[id] || SPRITES[id].desc.split(/,\s*/).filter((p) => !OFF_FRAME.test(p)).join(', ');
const prompt = (id) => `${STYLE_HEAD} ${/^(a|an|the)\s/i.test(describe(id)) ? '' : 'a '}${describe(id)}, ${STYLE_TAIL}`;

const ids = () => CREWS.map((c) => c.id).filter((id) => SPRITES[id]);

async function design(id) {
  const dir = new URL(`${id}/`, RAW); mkdirSync(dir, { recursive: true });
  const p = picks[id] || {};
  const seed = p.idSeed ?? hashStr(`crew-id-${id}`) % 1e9;
  const sp = SPRITE_PICKS[id], refFile = sp && new URL(`${id}/design-${sp.pick ?? 0}.png`, SPRITE_RAW);
  const ref = refFile && existsSync(refFile) ? await upload(`id-ref-${id}.png`, bustCrop(decodePng(readFileSync(refFile)))) : null;
  const imgs = await run(sceneWorkflow({ prompt: prompt(id), negative: NEGATIVE, seed, batch: BATCH, width: RENDER, height: RENDER, ref, ipWeight: IPW, prefix: `crewid-${id}` }));
  imgs.forEach((b, n) => writeFileSync(new URL(`design-${n}.png`, dir), b));
  picks[id] = { ...p, idSeed: seed }; savePicks();
  console.log(`${id}: ${imgs.length} designs${ref ? '' : ' (no sprite reference)'}`);
}

// The sprite design cropped to head and chest (a square from the top of the figure), so the reference
// carries a portrait's framing as well as the character's look.
export function bustCrop(im) {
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

// ID framing, cut-out and composite. The candidate is drawn on a plain light backdrop: find the figure,
// take a square from just above its head centred on the face, flood-fill the backdrop from the edges
// (see fillBottom) to get a mask, then box-filter down to SIZE over a blurred, darkened venue scene with a
// soft shadow, and finish with RGB565 and an ordered dither like the other portraits.
export function finish(im, backdrop = BACKDROP, fillBottom = false) {
  const { width: w, height: h, data } = im;
  const corners = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].map(([x, y]) => (y * w + x) * 4);
  const bg = [0, 1, 2].map((k) => corners.map((i) => data[i + k]).sort((a, b) => a - b)[1]);
  const dist = (i) => Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]);
  const on = (x, y) => dist((y * w + x) * 4) > 70;
  let top = h; for (let y = 0; y < h && top === h; y += 2) for (let x = 0; x < w; x += 2) if (on(x, y)) { top = y; break; }
  if (top === h) top = 0;
  const side = Math.round(w * CROP);
  let sx = 0, c = 0;
  for (let y = Math.round(top + side * 0.3); y < Math.min(h, Math.round(top + side * 0.55)); y += 2) for (let x = 0; x < w; x += 2) if (on(x, y)) { sx += x; c++; }
  const x0 = Math.max(0, Math.min(w - side, Math.round((c ? sx / c : w / 2) - side / 2)));
  const y0 = Math.max(0, Math.min(h - side, Math.round(top - side * 0.04)));
  const mask = new Uint8Array(side * side), stack = [];
  const near = (x, y) => dist(((y0 + y) * w + x0 + x) * 4) < 48;
  // Top and side edges; the bottom edge too only when asked (fillBottom in picks.json), for figures with backdrop
  // pockets between arms and body. Light clothing touches the bottom, so filling from it by default eats holes in it.
  for (let i = 0; i < side; i++) { stack.push(i, 0, 0, i, side - 1, i); if (fillBottom) stack.push(i, side - 1); }
  while (stack.length) {
    const y = stack.pop(), x = stack.pop();
    if (x < 0 || y < 0 || x >= side || y >= side) continue;
    const k = y * side + x; if (mask[k] || !near(x, y)) continue;
    mask[k] = 1; stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
  }
  const K = side / SIZE, fig = new Float32Array(SIZE * SIZE * 3), cov = new Float32Array(SIZE * SIZE);
  for (let by = 0; by < SIZE; by++) for (let bx = 0; bx < SIZE; bx++) {
    let m = 0, f = 0; const acc = [0, 0, 0];
    for (let y = Math.floor(by * K); y < Math.floor((by + 1) * K); y++) for (let x = Math.floor(bx * K); x < Math.floor((bx + 1) * K); x++) {
      m++; if (mask[y * side + x]) continue; f++;
      const i = ((y0 + y) * w + x0 + x) * 4; acc[0] += data[i]; acc[1] += data[i + 1]; acc[2] += data[i + 2];
    }
    const o = by * SIZE + bx; cov[o] = f / m;
    if (f) for (let k = 0; k < 3; k++) fig[o * 3 + k] = acc[k] / f;
  }
  const bd = venueBackdrop(backdrop), out = blank(SIZE, SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const o = y * SIZE + x, a = cov[o], b = bd(x, y), d = bayer(x, y) - 0.5;
    let sh = 0; for (let k = 1; k <= 3; k++) sh = Math.max(sh, (x - k >= 0 ? cov[o - k] : 0) * (1 - k / 4));
    for (let k = 0; k < 3; k++) {
      const v = fig[o * 3 + k] * a + b[k] * (1 - 0.35 * sh * (1 - a)) * (1 - a), lv = k === 1 ? 4 : 8;
      out.data[o * 4 + k] = Math.max(0, Math.min(255, Math.round((v * 0.97 + d * lv) / lv) * lv));
    }
    out.data[o * 4 + 3] = 255;
  }
  return out;
}

// A venue's art (152×96) cover-fitted into the square, box-blurred, desaturated a little and darkened
// so the face stands out.
const backdrops = {};
function venueBackdrop(name) {
  if (backdrops[name]) return backdrops[name];
  const v = decodePng(readFileSync(new URL(`${name}.png`, VENUE_ART))), sc = v.height / SIZE, ox = (v.width - SIZE * sc) / 2;
  const px = new Float32Array(SIZE * SIZE * 3);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const acc = [0, 0, 0]; let n = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const X = Math.min(v.width - 1, Math.max(0, Math.round(ox + (x + dx) * sc))), Y = Math.min(v.height - 1, Math.max(0, Math.round((y + dy) * sc)));
      const i = (Y * v.width + X) * 4; acc[0] += v.data[i]; acc[1] += v.data[i + 1]; acc[2] += v.data[i + 2]; n++;
    }
    const c = acc.map((a) => a / n), l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    c.forEach((a, k) => { px[(y * SIZE + x) * 3 + k] = (a + (l - a) * 0.35) * 0.62; });
  }
  return (backdrops[name] = (x, y) => { const o = (y * SIZE + x) * 3; return [px[o], px[o + 1], px[o + 2]]; });
}

function pack(id, pick) {
  const p = picks[id] || {};
  if (pick !== undefined) p.idPick = +pick;
  p.idPick ??= 0;
  mkdirSync(OUT, { recursive: true });
  writeFileSync(new URL(`${id}.png`, OUT), encodePng(finish(decodePng(readFileSync(new URL(`${id}/design-${p.idPick}.png`, RAW))), p.backdrop, p.fillBottom)));
  picks[id] = p; savePicks();
  console.log(`${id}: packed design ${p.idPick}${p.backdrop ? ` on ${p.backdrop}` : ''}`);
}

// Finished candidates for crews [from, from+n), one crew per row, plus the battle sprite's idle frame.
function sheet(from = 0, n = 999) {
  const list = ids().filter((id) => existsSync(new URL(`${id}/design-0.png`, RAW))).slice(+from, +from + +n);
  const cw = SIZE + 4, s = blank(cw * (BATCH + 1), cw * list.length);
  list.forEach((id, r) => {
    for (let k = 0; k < BATCH; k++) {
      const f = new URL(`${id}/design-${k}.png`, RAW); if (!existsSync(f)) continue;
      const px = finish(decodePng(readFileSync(f)), picks[id]?.backdrop, picks[id]?.fillBottom);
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

const [cmd, ...args] = import.meta.url === `file://${process.argv[1]}` ? process.argv.slice(2) : ['--import'];
if (cmd === '--import') { /* imported as a module */ }
else if (cmd === 'pack') pack(args[0], args[1]);
else if (cmd === 'sheet') sheet(args[0], args[1]);
else if (cmd === 'design') {
  if (!(await alive())) { console.error('ComfyUI is not reachable; start it first'); process.exit(1); }
  for (const id of args.length ? args : ids()) if (args.length || !existsSync(new URL(`${id}/design-0.png`, RAW))) await design(id);
} else console.log('usage: design [id...] | pack <id> [pick] | sheet [from] [n]');
