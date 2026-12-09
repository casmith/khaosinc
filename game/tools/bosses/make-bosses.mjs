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
  medic: 'human woman street doctor, surgical mask pulled down under her chin, grey-streaked short hair, blood-flecked white coat, cybernetic monocle',
  preacher: 'gaunt human man street preacher, wide-brimmed black hat, clerical collar, burning intense eyes, tattered long coat',
  diva: 'elf woman nightclub owner, platinum bob haircut, glittering sequined jacket, dark lipstick, holographic earrings',
  bouncer: 'troll woman boss, short curved horns, broad shoulders, buzzcut, bomber jacket, scarred knuckles',
  patriarch: 'old ork man patriarch, white beard, chipped tusks, wool cardigan over a shoulder holster, reading glasses',
  courier: 'young dwarf man courier, cycling cap, messenger bag strap across his chest, earpiece, cheeky grin',
  sniper: 'human woman sniper, long dark braid, camouflage hood, glowing green targeting eyepiece',
  chemist: 'nervous human man chemist, thick round glasses, wild hair, stained lab apron, gas mask hanging at his neck',
  duchess: 'elegant elf woman aristocrat, tall feathered hat, black lace veil, pearl necklace, faint knowing smile',
  biker: 'grizzled human man biker boss, long grey moustache, grey ponytail, goggles, worn leather vest',
  witch: 'middle-aged woman street witch, curly black hair with silver streaks, many charm necklaces, glowing green eyes',
  netghost: 'pale young man netrunner, hollow cheeks, chrome data ports along his jaw, hood up, blue screen glow on his face',
  pitboss: 'troll man casino boss, gold-capped horns, waistcoat and bow tie, cigar, holding a poker chip',
  bounty: 'dwarf woman bounty hunter, eyepatch, short dark hair, ammunition bandolier, crossbow over her shoulder',
  monk: 'bald human woman warrior monk, tattooed scalp, prayer beads, calm stern face, grey and orange robes',
  tycoon: 'elderly human man tycoon, white hair, monocle, fur-collared coat, gold-topped cane',
  punk: 'teenage elf girl punk, green spiked hair, safety-pin earrings, ripped jacket covered in patches, sneer',
  smuggler: 'ork man river smuggler, bandana, gold hoop earrings, stubble, tusks, rain-soaked oilskin coat',
  cyborg: 'human man heavy cyborg, half his face replaced with steel plating, glowing red optic, military jacket',
  ronin: 'old human man swordsman, grey topknot, grey stubble, sword hilt over his shoulder, weary eyes, rain',
  queen: 'black woman crime queen, tall natural hair, gold earrings, fur coat, commanding gaze',
  dealer: 'elf man arms dealer, slicked-back white hair, aviator sunglasses, snakeskin leather jacket, smirk',
  mechanic: 'troll woman mechanic, small tusks, overalls, bandana, oil smudges on her face, wrench over her shoulder',
  oracle: 'blind old elf woman seer, milky white eyes, hooded shawl, glowing crystal pendant',
  hitman: 'human man hitman, clean-shaven, thin black tie, cold grey eyes, raincoat, rain dripping from his hair',
  idol: 'young woman pop idol turned gang boss, neon pink hair in twin buns, sharp eyeliner, glowing heart hologram, choker',
  shark: 'heavyset ork man loan shark, tusks, slicked hair, open shirt with gold chains, toothpick, shark tattoo on his neck',
  ghoul: 'pale ghoul crime boss, grey skin, sunken black eyes, sharp teeth, tattered but fine old suit',
  scaled: 'woman with reptilian scales along her cheeks and neck, slit golden eyes, high-collared red coat, jade earrings',
  drifter: 'human man drifter, battered wide-brimmed hat, poncho, sun-wrinkled face, chrome cybernetic hand',
  veteran: 'elderly black man war veteran, grey beard, beret with insignia, medals on his jacket, cybernetic arm',
  prophet: 'serene woman cult leader, white robes, golden circlet, soft unsettling smile, softly glowing eyes',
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
