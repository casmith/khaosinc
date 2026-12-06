// Renders every crew portrait to src/ui/portraits/<id>.png and a contact sheet to docs/portraits.png.
// Usage: node tools/make-portraits.mjs [id ...]
// Crews with their own battle sprite get a portrait cropped from it (tools/sprites/make-sprites.mjs
// portrait) and are skipped here unless FORCE=1; the contact sheet still shows every crew.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { CREWS } from '../src/engine/data.js';
import { SPECS } from './portrait-specs.mjs';
import { drawPortrait } from './portrait.mjs';
import { W, H, png } from './pixel.mjs';
import { decodePng } from './sprites/pngio.mjs';

const fromPng = (buf) => { const { data } = decodePng(buf); return Array.from({ length: W * H }, (_, i) => [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]); };

const out = new URL('../src/ui/portraits/', import.meta.url);
mkdirSync(out, { recursive: true });
const only = process.argv.slice(2);
const manifest = new URL('../src/ui/sprites/sprites.json', import.meta.url);
const fromSprite = new Set(existsSync(manifest) && !process.env.FORCE ? Object.keys(JSON.parse(readFileSync(manifest, 'utf8'))) : []);
const rendered = [];
for (const crew of CREWS) {
  if (only.length && !only.includes(crew.id)) continue;
  const spec = SPECS[crew.id];
  if (!spec) { console.warn(`no spec for ${crew.id}`); continue; }
  const file = new URL(`${crew.id}.png`, out);
  let px;
  if (fromSprite.has(crew.id) && existsSync(file)) px = fromPng(readFileSync(file));
  else { px = drawPortrait({ id: crew.id, ...spec }); writeFileSync(file, png(px, W, H)); }
  rendered.push(px);
}

// contact sheet at 2x
const cols = 10, S = 2, gap = 4, rows = Math.ceil(rendered.length / cols);
const SW = cols * (W * S + gap) + gap, SH = rows * (H * S + gap) + gap;
const sheet = Array.from({ length: SW * SH }, () => [16, 18, 24]);
rendered.forEach((px, n) => {
  const ox = gap + (n % cols) * (W * S + gap), oy = gap + Math.floor(n / cols) * (H * S + gap);
  for (let y = 0; y < H * S; y++) for (let x = 0; x < W * S; x++) sheet[(oy + y) * SW + ox + x] = px[Math.floor(y / S) * W + Math.floor(x / S)];
});
const sheetPath = process.env.SHEET || new URL('../docs/portraits.png', import.meta.url);
writeFileSync(sheetPath, png(sheet, SW, SH));
console.log(`${rendered.length} portraits`);
