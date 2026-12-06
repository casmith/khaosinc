// Venue art pipeline (needs ComfyUI on COMFY, default http://127.0.0.1:8188).
//   node tools/venues/make-venues.mjs design [id...]     4 candidate scenes per venue (raw/<id>/design-N.png); all venues if none given
//   node tools/venues/make-venues.mjs pack <id> [pick]   pixelate the chosen candidate into src/ui/venues/<id>.png
//   node tools/venues/make-venues.mjs sheet              contact sheet of every candidate (raw/candidates.png)
// Picks and seeds are recorded in picks.json so the art can be regenerated.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { run, sceneWorkflow, alive } from '../sprites/comfy.mjs';
import { decodePng, encodePng, blank } from '../sprites/pngio.mjs';
import { hashStr, bayer } from '../pixel.mjs';

const here = (p) => new URL(p, import.meta.url);
const RAW = here('./raw/'), OUT = here('../../src/ui/venues/'), PICKS = here('./picks.json');
const picks = existsSync(PICKS) ? JSON.parse(readFileSync(PICKS, 'utf8')) : {};
const savePicks = () => writeFileSync(PICKS, JSON.stringify(Object.fromEntries(Object.entries(picks).sort()), null, 2) + '\n');

export const STYLE = 'pixel art, 16-bit 1990s PC adventure game background, one complete detailed scene filling the whole picture, gritty cyberpunk street fantasy, rainy night, neon glow, moody lighting';
export const NEGATIVE = 'blurry, photo, 3d render, text, letters, words, watermark, signature, logo, frame, border, ui, people close up, portrait, character sheet, sprite sheet, tileset, asset sheet, isolated objects, white background, plain background, daylight, bright sky, cartoon, anime, flat vector';

// One scene per venue id in src/engine/data.js (plus the safehouse).
export const VENUES = {
  hq: 'a fortified safehouse in a rusted warehouse, steel shutters, sandbags, a single lit window, armed lookout on the roof',
  boxing: 'an underground boxing hall, a roped ring under hanging lamps, crowd silhouettes, sweat and smoke, cage lights',
  gardens: 'a rooftop garden on a tower, hydroponic planters and greenhouse domes, string lights, city skyline behind',
  aquarium: 'an abandoned old aquarium, cracked giant glass tanks glowing blue, flooded corridor, strange fish',
  exchange: 'a corporate trading floor in a glass tower, walls of glowing stock tickers, armed security, luxurious marble',
  lab: 'a desalination laboratory, huge steel pipes and tanks, glowing green chemical vats, sterile white lights',
  infirmary: 'a floating hospital barge, red cross neon, white tents and medical lights on the deck, moored to a pier',
  towers: 'tall slum apartment towers on stilts above floodwater, rope bridges between them, laundry lines, lit windows',
  offices: 'an old customs house building, stone columns, flooded steps, boats moored at the entrance, guarded gate',
  college: 'a run-down technical college, computer lab windows glowing, satellite dishes on the roof, graffiti',
  broadcast: 'a pirate broadcast station in a junk tower, antennas and satellite dishes, cables, glowing monitors inside',
  shrine: 'a half-sunken temple shrine, stone torii gate rising from the water, candles and lanterns, mystical blue glow',
  tenements: 'crumbling brick tenement blocks, fire escapes, flickering windows, trash on flooded street, rain',
  clinic: 'a back-alley street clinic, a dingy doorway with a hand-painted cross, surgical light inside, cyberware parts',
  arena: 'a fight barge, a cage arena on a rusted cargo barge, floodlights, crowd on the deck, water around it',
  casino: 'a gaudy riverboat casino, paddle wheel, rows of neon lights and gold trim, reflections on the river',
  workshop: 'a salvage workshop, piles of scrap machinery and car wrecks, welding sparks, cranes, junkyard',
  dive: 'a seedy dive bar, flickering neon beer sign, smoky interior, bikes parked outside in the rain',
  smuggler: 'smuggler tunnels under the city, a dark brick sewer tunnel with crates, lanterns, a small boat on the water',
  lot: 'a flooded vacant lot, a burned out car half underwater, chain-link fence, oil barrels with fire',
  pier: 'a rotting wooden pier, broken planks, old fishing boats, foggy harbor, a single lamp post',
  incinerator: 'a burn barge, a garbage barge with a glowing incinerator furnace, smoke stacks, embers in the night',
};

export const OW = 152, OH = 96, SCALE = 8;   // 1216×768 rendered, box-filtered down 8×

async function design(id) {
  const dir = new URL(`${id}/`, RAW); mkdirSync(dir, { recursive: true });
  const seed = picks[id]?.seed ?? hashStr(`venue-${id}`) % 1e9;
  const imgs = await run(sceneWorkflow({ prompt: `${VENUES[id]}, ${STYLE}`, negative: NEGATIVE, seed, batch: 4, prefix: `venue-${id}` }));
  imgs.forEach((b, n) => writeFileSync(new URL(`design-${n}.png`, dir), b));
  picks[id] = { ...(picks[id] || {}), seed }; savePicks();
  console.log(`${id}: ${imgs.length} designs`);
}

// Box-filter down to game pixels, a shared-ish grade, then RGB565 with an ordered dither like the portraits.
function pixelate(im) {
  const out = blank(OW, OH);
  for (let by = 0; by < OH; by++) for (let bx = 0; bx < OW; bx++) {
    const acc = [0, 0, 0];
    for (let y = 0; y < SCALE; y++) for (let x = 0; x < SCALE; x++) { const i = ((by * SCALE + y) * im.width + bx * SCALE + x) * 4; for (let k = 0; k < 3; k++) acc[k] += im.data[i + k]; }
    let c = acc.map((v) => v / (SCALE * SCALE));
    const l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    c = c.map((v) => (v + (l - v) * 0.1) * 0.92);
    const d = bayer(bx, by) - 0.5, o = (by * OW + bx) * 4;
    c.forEach((v, k) => { const lv = k === 1 ? 4 : 8; out.data[o + k] = Math.max(0, Math.min(255, Math.round((v + d * lv) / lv) * lv)); });
    out.data[o + 3] = 255;
  }
  return out;
}

function pack(id, pick) {
  const p = picks[id] || {};
  if (pick !== undefined) p.pick = +pick;
  p.pick ??= 0;
  const im = decodePng(readFileSync(new URL(`${id}/design-${p.pick}.png`, RAW)));
  mkdirSync(OUT, { recursive: true });
  writeFileSync(new URL(`${id}.png`, OUT), encodePng(pixelate(im)));
  picks[id] = p; savePicks();
  console.log(`${id}: packed design ${p.pick}`);
}

// All candidates, pixelated, one row per venue (4 across), for picking.
function sheet() {
  const ids = Object.keys(VENUES).filter((id) => existsSync(new URL(`${id}/design-0.png`, RAW)));
  const G = 4, cw = OW + 4, ch = OH + 4, s = blank(cw * G, ch * ids.length);
  ids.forEach((id, r) => { for (let n = 0; n < G; n++) {
    const f = new URL(`${id}/design-${n}.png`, RAW); if (!existsSync(f)) continue;
    const px = pixelate(decodePng(readFileSync(f)));
    for (let y = 0; y < OH; y++) s.data.set(px.data.subarray(y * OW * 4, (y + 1) * OW * 4), ((r * ch + y + 2) * s.width + n * cw + 2) * 4);
  } });
  writeFileSync(new URL('candidates.png', RAW), encodePng(s));
  console.log(`sheet: ${ids.join(' ')}`);
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'pack') pack(args[0], args[1]);
else if (cmd === 'sheet') sheet();
else if (cmd === 'design') {
  if (!(await alive())) { console.error('ComfyUI is not reachable; start it first'); process.exit(1); }
  for (const id of args.length ? args : Object.keys(VENUES)) await design(id);
} else console.log('usage: design [id...] | pack <id> [pick] | sheet');
