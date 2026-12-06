// Boss portrait pipeline (needs ComfyUI on COMFY, default http://127.0.0.1:8188).
//   node tools/bosses/make-bosses.mjs design [id...]     4 candidates per portrait (raw/<id>/design-N.png); all if none given
//   node tools/bosses/make-bosses.mjs pack <id> [pick]   pixelate the chosen candidate into src/ui/bosses/<id>.png
//   node tools/bosses/make-bosses.mjs sheet              contact sheet of every candidate (raw/candidates.png)
// Player portraits are picked by human players; ai-* portraits are robotic and reserved for AI bosses.
// Picks and seeds are recorded in picks.json so the art can be regenerated.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { run, sceneWorkflow, alive } from '../sprites/comfy.mjs';
import { decodePng, encodePng, blank } from '../sprites/pngio.mjs';
import { hashStr, bayer } from '../pixel.mjs';

const here = (p) => new URL(p, import.meta.url);
const RAW = here('./raw/'), OUT = here('../../src/ui/bosses/'), PICKS = here('./picks.json');
const picks = existsSync(PICKS) ? JSON.parse(readFileSync(PICKS, 'utf8')) : {};
const savePicks = () => writeFileSync(PICKS, JSON.stringify(Object.fromEntries(Object.entries(picks).sort()), null, 2) + '\n');

export const STYLE = 'pixel art, 16-bit 1990s PC game character portrait, head and shoulders bust, facing the viewer, gritty cyberpunk street fantasy crime boss, dramatic rim lighting, dark background with soft neon glow, detailed shading';
export const NEGATIVE = 'blurry, photo, 3d render, text, letters, words, watermark, signature, logo, frame, border, ui, full body, multiple people, cropped head, cartoon, anime, chibi, flat vector, white background';

// id -> description. Must match BOSS_FACES / AI_FACES in src/engine/data.js.
export const BOSSES = {
  fixer: 'elf woman fixer, long silver hair, pointed ears, one glowing cybernetic eye, high-collared black coat',
  kingpin: 'ork man kingpin, big tusks, green-grey skin, gold chains, pinstripe suit, smug grin',
  rigger: 'dwarf woman rigger, braided red hair, welding goggles on her forehead, grease-stained jacket',
  enforcer: 'troll man boss, curled horns, massive jaw, armored leather jacket, cigar in mouth',
  exec: 'human man corporate executive, slicked-back hair, sharp suit, chrome cybernetic jaw, cold stare',
  samurai: 'human woman street samurai, short black hair, facial scar, chrome cybernetic arm, mirrored eyes',
  shaman: 'old indigenous man shaman, long grey hair with feathers, bone talisman necklace, wise eyes',
  decker: 'young woman hacker, shaved head with neon mohawk, data cables plugged into her temple, VR visor',
  matriarch: 'elderly east asian woman crime matriarch, grey bun hairstyle, jade jewellery, embroidered silk jacket',
  ganger: 'young man gang leader, face tattoos, hoodie, gold teeth, defiant smirk',
  mage: 'elf man mage, long black hair, glowing blue rune tattoos on his face, dark robes',
  captain: 'weathered woman smuggler captain, captain hat, sea-worn coat, pipe, scar across nose',
  smith: 'dwarf man, huge braided beard, cybernetic eye, leather apron, muscular',
  brawler: 'ork woman, tusks, pink mohawk, spiked leather jacket, nose ring',
  masked: 'mysterious figure in a white porcelain mask and dark hood, glowing eyes behind the mask',
  don: 'bald human man mob boss, black suit, dark sunglasses, scar on cheek, heavy rings',
  'ai-chrome': 'chrome android head, smooth polished metal face, glowing red eye slits, robot',
  'ai-cracked': 'android with cracked synthetic skin revealing circuitry and wires underneath, one exposed robotic eye',
  'ai-screen': 'robot with an old CRT monitor for a head showing a glowing pixel face, cables',
  'ai-drone': 'insect-like robot head, multiple camera lenses for eyes, antennae, black carbon armor',
  'ai-doll': 'porcelain doll robot face, cracked white ceramic, red glowing eyes, mechanical neck joints',
  'ai-skull': 'cyborg skull face, metal endoskeleton, glowing blue eyes, tangled wires and tubes',
};

export const SIZE = 128, SCALE = 8;   // 1024×1024 rendered, box-filtered down 8×

async function design(id) {
  const dir = new URL(`${id}/`, RAW); mkdirSync(dir, { recursive: true });
  const seed = picks[id]?.seed ?? hashStr(`boss-${id}`) % 1e9;
  const imgs = await run(sceneWorkflow({ prompt: `${BOSSES[id]}, ${STYLE}`, negative: NEGATIVE, seed, batch: 4, width: 1024, height: 1024, prefix: `boss-${id}` }));
  imgs.forEach((b, n) => writeFileSync(new URL(`design-${n}.png`, dir), b));
  picks[id] = { ...(picks[id] || {}), seed }; savePicks();
  console.log(`${id}: ${imgs.length} designs`);
}

// Box-filter down, a light grade, then RGB565 with an ordered dither like the crew portraits.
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

function sheet() {
  const ids = Object.keys(BOSSES).filter((id) => existsSync(new URL(`${id}/design-0.png`, RAW)));
  const G = 4, cw = SIZE + 4, s = blank(cw * G * 2, cw * Math.ceil(ids.length / 2));
  ids.forEach((id, n) => { for (let k = 0; k < G; k++) {
    const f = new URL(`${id}/design-${k}.png`, RAW); if (!existsSync(f)) continue;
    const px = pixelate(decodePng(readFileSync(f))), x0 = ((n % 2) * G + k) * cw + 2, y0 = ((n / 2) | 0) * cw + 2;
    for (let y = 0; y < SIZE; y++) s.data.set(px.data.subarray(y * SIZE * 4, (y + 1) * SIZE * 4), ((y0 + y) * s.width + x0) * 4);
  } });
  writeFileSync(new URL('candidates.png', RAW), encodePng(s));
  console.log(`sheet (2 portraits per row, 4 candidates each): ${ids.join(' ')}`);
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'pack') pack(args[0], args[1]);
else if (cmd === 'sheet') sheet();
else if (cmd === 'design') {
  if (!(await alive())) { console.error('ComfyUI is not reachable; start it first'); process.exit(1); }
  for (const id of args.length ? args : Object.keys(BOSSES)) await design(id);
} else if (import.meta.url === `file://${process.argv[1]}`) console.log('usage: design [id...] | pack <id> [pick] | sheet');
