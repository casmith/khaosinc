// Gear art pipeline (needs ComfyUI on COMFY, default http://127.0.0.1:8188).
//   node tools/gear/make-gear.mjs design [id...]     4 candidate images per item (raw/<id>/design-N.png); all gear if none given
//   node tools/gear/make-gear.mjs pack <id> [pick]   pixelate the chosen candidate into src/ui/gear/<id>.png
//   node tools/gear/make-gear.mjs sheet              contact sheet of every candidate (raw/candidates.png)
// The Research screen shows src/ui/gear/<id>.png and falls back to a drawn SVG until the file exists.
// Picks and seeds are recorded in picks.json so the art can be regenerated.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { run, sceneWorkflow, alive } from '../sprites/comfy.mjs';
import { decodePng, encodePng, blank } from '../sprites/pngio.mjs';
import { hashStr, bayer } from '../pixel.mjs';
import { GEAR } from '../../src/engine/data.js';

const here = (p) => new URL(p, import.meta.url);
const RAW = here('./raw/'), OUT = here('../../src/ui/gear/'), PICKS = here('./picks.json');
const picks = existsSync(PICKS) ? JSON.parse(readFileSync(PICKS, 'utf8')) : {};
const savePicks = () => writeFileSync(PICKS, JSON.stringify(Object.fromEntries(Object.entries(picks).sort()), null, 2) + '\n');

export const STYLE = 'pixel art, 16-bit 1990s PC game item icon, a single object centered and filling the frame, three-quarter view, gritty cyberpunk street fantasy, drowned city salvage, dramatic rim lighting, dark background with soft neon glow, detailed shading';
export const NEGATIVE = 'blurry, photo, 3d render, text, letters, words, watermark, signature, logo, frame, border, ui, person, hands, face, multiple objects, sprite sheet, tileset, asset sheet, cropped, cartoon, anime, flat vector, white background';

// One prompt per gear id in src/engine/data.js.
export const ITEMS = {
  // melee
  rebar: 'a rusty iron rebar club wrapped in black electrical tape at the grip, concrete chunks still stuck to one end',
  chain: 'a heavy rusted ship anchor chain coiled around a leather wrist strap, a shackle hanging from the end',
  sonic: 'a futuristic sonic sledgehammer, a bell-shaped steel head with glowing blue resonator rings, cables to the handle',
  arcpike: 'an electrified harpoon pike, a long pole with a barbed steel head crackling with blue lightning arcs, battery pack',
  // blade
  knife: 'a worn sailor\'s gutting knife, curved steel blade, wrapped rope handle, salt stains',
  machete: 'a cane machete with a long notched blade and a wooden handle bound with wire',
  monoblade: 'a sleek mono-filament sword, a razor-thin edge glowing faint cyan, black composite hilt',
  plasmasaber: 'a plasma saber, a hilt of chrome and copper coils emitting a blade of trapped crackling magenta lightning',
  // ranged
  revolver: 'a rusty old six-shot revolver, pitted steel, cracked wooden grip, one bullet beside it',
  scattergun: 'a sawn-off double barrel scattergun shotgun with a duct-taped stock, shells on a bandolier strap',
  carbine: 'a rugged waterproof assault carbine, olive drab polymer body, sealed magazine, muddy and dripping wet',
  railgun: 'a long magnetic rail rifle, twin copper rails along the barrel glowing blue, scope, heat vents',
  flamer: 'a flamethrower with a brass nozzle, a pilot flame burning, hoses running to a dented fuel tank stencilled with a wave',
  fusioncannon: 'a heavy hand-held fusion lance cannon, a glowing white-orange reactor core in the barrel, thick cooling fins',
  // armor
  oilskin: 'a long weathered yellow oilskin fisherman coat hanging on a hook, rain dripping off it',
  padding: 'improvised body armor made of grey cargo foam blocks strapped together with orange cargo straps',
  kevlar: 'a black kevlar weave tactical vest with trauma plates and pouches, matte finish',
  ghostcloak: 'a hooded cloak that bends light, half transparent with shimmering refraction edges, faint ripple of the background through it',
  platearmor: 'a crude armor breastplate cut from a warship hull, riveted grey steel with painted hull numbers and rust',
  servorig: 'a powered servo exoskeleton rig, hydraulic pistons on the legs and arms, battery spine, yellow hazard stripes',
  ionfield: 'a belt-mounted ion field generator projecting a shimmering blue hexagonal energy shield bubble',
  // gadgets
  softsoles: 'a pair of soft black sneakers with thick silent rubber soles, laces tied together',
  flash: 'a fake police badge in a leather wallet, shiny gold shield, slightly crooked stamp',
  medkit: 'a battered field medkit case open, stim injectors, bandages, a bottle of saline, red cross on the lid',
  smoke: 'a handful of smoke pellets, small grey spheres with fuses, one bursting into a cloud of thick white smoke',
  nightlens: 'night vision goggles with glowing green lenses, a head strap, condensation on the glass',
  toolkit: 'an open tinker toolkit roll, screwdrivers, a soldering iron, circuit boards and wires',
  sonar: 'a handheld pocket sonar scanner with a round green radar screen showing pinging dots',
  dreadhorn: 'an infrasound dread horn, a menacing black loudspeaker horn with red glowing rings and a pistol grip',
  stabilizer: 'a bio stabilizer implant, a chrome medical device with tubes of glowing red fluid and a heartbeat monitor display',
};

const missing = GEAR.filter((g) => !ITEMS[g.id]).map((g) => g.id);
if (missing.length) console.warn(`no prompt for: ${missing.join(' ')}`);

export const SIZE = 128, SCALE = 8;   // 1024×1024 rendered, box-filtered down 8×

async function design(id) {
  if (!ITEMS[id]) { console.error(`unknown gear id: ${id}`); return; }
  const dir = new URL(`${id}/`, RAW); mkdirSync(dir, { recursive: true });
  const seed = picks[id]?.seed ?? hashStr(`gear-${id}`) % 1e9;
  const imgs = await run(sceneWorkflow({ prompt: `${ITEMS[id]}, ${STYLE}`, negative: NEGATIVE, seed, batch: 4, width: 1024, height: 1024, prefix: `gear-${id}` }));
  imgs.forEach((b, n) => writeFileSync(new URL(`design-${n}.png`, dir), b));
  picks[id] = { ...(picks[id] || {}), seed }; savePicks();
  console.log(`${id}: ${imgs.length} designs`);
}

// Box-filter down, a light grade, then RGB565 with an ordered dither like the portraits.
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

// All candidates, pixelated, two items per row (4 candidates each), for picking.
function sheet() {
  const ids = Object.keys(ITEMS).filter((id) => existsSync(new URL(`${id}/design-0.png`, RAW)));
  const G = 4, cw = SIZE + 4, s = blank(cw * G * 2, cw * Math.max(1, Math.ceil(ids.length / 2)));
  ids.forEach((id, n) => { for (let k = 0; k < G; k++) {
    const f = new URL(`${id}/design-${k}.png`, RAW); if (!existsSync(f)) continue;
    const px = pixelate(decodePng(readFileSync(f))), x0 = ((n % 2) * G + k) * cw + 2, y0 = ((n / 2) | 0) * cw + 2;
    for (let y = 0; y < SIZE; y++) s.data.set(px.data.subarray(y * SIZE * 4, (y + 1) * SIZE * 4), ((y0 + y) * s.width + x0) * 4);
  } });
  mkdirSync(RAW, { recursive: true });
  writeFileSync(new URL('candidates.png', RAW), encodePng(s));
  console.log(`sheet (2 items per row, 4 candidates each): ${ids.join(' ')}`);
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'pack') pack(args[0], args[1]);
else if (cmd === 'sheet') sheet();
else if (cmd === 'design') {
  if (!(await alive())) { console.error('ComfyUI is not reachable; start it first'); process.exit(1); }
  for (const id of args.length ? args : Object.keys(ITEMS)) await design(id);
} else if (import.meta.url === `file://${process.argv[1]}`) console.log('usage: design [id...] | pack <id> [pick] | sheet');
