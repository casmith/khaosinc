// Renders every crew portrait to src/ui/portraits/<id>.png and a contact sheet to docs/portraits.png.
// Usage: node tools/make-portraits.mjs [id ...]
import { mkdirSync, writeFileSync } from 'node:fs';
import { CREWS } from '../src/engine/data.js';
import { SPECS } from './portrait-specs.mjs';
import { drawPortrait } from './portrait.mjs';
import { W, H, png } from './pixel.mjs';

const out = new URL('../src/ui/portraits/', import.meta.url);
mkdirSync(out, { recursive: true });
const only = process.argv.slice(2);
const rendered = [];
for (const crew of CREWS) {
  if (only.length && !only.includes(crew.id)) continue;
  const spec = SPECS[crew.id];
  if (!spec) { console.warn(`no spec for ${crew.id}`); continue; }
  const px = drawPortrait({ id: crew.id, ...spec });
  writeFileSync(new URL(`${crew.id}.png`, out), png(px, W, H));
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
