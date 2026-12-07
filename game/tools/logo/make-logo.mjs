// Khaos, Inc. logo pipeline (needs ComfyUI on COMFY, default http://127.0.0.1:8188, plus rsvg-convert).
// SDXL can't spell, so the nameplate is drawn exactly in plate.mjs (letters, anarchy A, bullet-hole O,
// glitch slices) and SDXL only adds grit, img2img at low strength. The plate outline becomes the alpha.
//   node tools/logo/make-logo.mjs base             render the SVG nameplate and its mask (raw/plate-base.png, raw/plate-mask.png)
//   node tools/logo/make-logo.mjs design           4 gritted candidates per strength (raw/plate-<d>-N.png)
//   node tools/logo/make-logo.mjs pack [d-N]       pixelate the pick into src/ui/logo.png and src/ui/logo-small.png
// The pick, seed and strengths are recorded in picks.json so the logo can be regenerated.
import { writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { run, sceneWorkflow, upload, alive } from '../sprites/comfy.mjs';
import { decodePng, encodePng, blank } from '../sprites/pngio.mjs';
import { bayer } from '../pixel.mjs';
import { plateSvg, PW, PH } from './plate.mjs';

const here = (p) => new URL(p, import.meta.url);
const RAW = here('./raw/'), UI = here('../../src/ui/'), PICKS = here('./picks.json');
const picks = existsSync(PICKS) ? JSON.parse(readFileSync(PICKS, 'utf8')) : { seed: 1313, strengths: [0.3, 0.42], pick: '0.42-2' };
const savePicks = () => writeFileSync(PICKS, JSON.stringify(picks, null, 2) + '\n');

export const PROMPT = 'pixel art video game logo, a battered dystopian megacorp chrome nameplate, scratched brushed steel, rust stains, grime, bullet hole with cracked metal, red spray painted anarchy symbol, polished chrome letters with glitch, gritty 1990s cyberpunk';
export const NEGATIVE = 'blurry, photo, 3d render, watermark, signature, misspelled, extra letters, garbled text, people, face, clean, cartoon';

function base() {
  mkdirSync(RAW, { recursive: true });
  for (const [name, svg] of [['plate-base', plateSvg()], ['plate-mask', plateSvg({ maskOnly: true })]]) {
    writeFileSync(new URL(`${name}.svg`, RAW), svg);
    execFileSync('rsvg-convert', ['-o', new URL(`${name}.png`, RAW).pathname, new URL(`${name}.svg`, RAW).pathname]);
  }
  console.log('base + mask');
}

async function design() {
  base();
  const init = await upload('logo-plate-base.png', readFileSync(new URL('plate-base.png', RAW)));
  for (const d of picks.strengths) {
    const imgs = await run(sceneWorkflow({ prompt: PROMPT, negative: NEGATIVE, seed: picks.seed, batch: 4, lora: 0.6, width: PW, height: PH, init, denoise: d, prefix: 'logo-plate' }));
    imgs.forEach((b, n) => writeFileSync(new URL(`plate-${d}-${n}.png`, RAW), b));
    console.log(`strength ${d}: ${imgs.length}`);
  }
  savePicks();
}

// Box-filter down by `scale`; alpha is the plate mask (hard edge at 50%), colour gets the RGB565 + Bayer finish.
function pixelate(im, mask, scale) {
  const w = PW / scale, h = PH / scale, out = blank(w, h);
  for (let by = 0; by < h; by++) for (let bx = 0; bx < w; bx++) {
    const acc = [0, 0, 0]; let a = 0;
    for (let y = 0; y < scale; y++) for (let x = 0; x < scale; x++) { const i = ((by * scale + y) * PW + bx * scale + x) * 4; for (let k = 0; k < 3; k++) acc[k] += im.data[i + k]; a += mask.data[i]; }
    const n = scale * scale, o = (by * w + bx) * 4, d = bayer(bx, by) - 0.5;
    acc.forEach((v, k) => { const lv = k === 1 ? 4 : 8; out.data[o + k] = Math.max(0, Math.min(255, Math.round((v / n + d * lv) / lv) * lv)); });
    out.data[o + 3] = a / n > 127 ? 255 : 0;
  }
  return out;
}

function pack(pick) {
  if (pick) picks.pick = pick;
  if (!existsSync(new URL('plate-mask.png', RAW))) base();
  const im = decodePng(readFileSync(new URL(`plate-${picks.pick}.png`, RAW))), mask = decodePng(readFileSync(new URL('plate-mask.png', RAW)));
  writeFileSync(new URL('logo.png', UI), encodePng(pixelate(im, mask, 4)));         // 384×96, title screen
  writeFileSync(new URL('logo-small.png', UI), encodePng(pixelate(im, mask, 8)));   // 192×48, top bar
  savePicks();
  console.log(`packed plate-${picks.pick}`);
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'base') base();
else if (cmd === 'pack') pack(arg);
else if (cmd === 'design') {
  if (!(await alive())) { console.error('ComfyUI is not reachable; start it first'); process.exit(1); }
  await design();
} else console.log('usage: base | design | pack [strength-N]');
