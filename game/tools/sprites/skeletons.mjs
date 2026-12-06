// OpenPose skeletons (COCO-18) for each battle animation frame, 1024×1024, figure facing right in
// three-quarter view. These drive ControlNet so every crew strikes the same poses.
// Keypoints: 0 nose, 1 neck, 2 R shoulder, 3 R elbow, 4 R wrist, 5 L shoulder, 6 L elbow, 7 L wrist,
// 8 R hip, 9 R knee, 10 R ankle, 11 L hip, 12 L knee, 13 L ankle, 14 R eye, 15 L eye, 16 R ear, 17 L ear.
// Facing right, the figure's right side is nearer the viewer.
import { writeFileSync, mkdirSync } from 'node:fs';
import { png } from '../pixel.mjs';

const LIMBS = [[1, 2], [1, 5], [2, 3], [3, 4], [5, 6], [6, 7], [1, 8], [8, 9], [9, 10], [1, 11], [11, 12], [12, 13], [1, 0], [0, 14], [14, 16], [0, 15], [15, 17]];
const COLORS = [[255, 0, 0], [255, 85, 0], [255, 170, 0], [255, 255, 0], [170, 255, 0], [85, 255, 0], [0, 255, 0], [0, 255, 85], [0, 255, 170], [0, 255, 255], [0, 170, 255], [0, 85, 255], [0, 0, 255], [85, 0, 255], [170, 0, 255], [255, 0, 255], [255, 0, 170], [255, 0, 85]];

// Base standing pose; frames override joints. null = hidden.
const BASE = {
  0: [585, 205], 1: [530, 290], 2: [462, 300], 3: [440, 440], 4: [468, 560], 5: [596, 296], 6: [618, 430], 7: [604, 548],
  8: [488, 565], 9: [474, 752], 10: [456, 945], 11: [576, 562], 12: [596, 752], 13: [618, 945],
  14: [570, 188], 15: [604, 190], 16: [532, 196], 17: null,
};
const shift = (pts, dx, dy, ids) => Object.fromEntries(ids.map((i) => [i, pts[i] && [pts[i][0] + dx, pts[i][1] + dy]]));
const head = (dx, dy) => shift(BASE, dx, dy, [0, 14, 15, 16]);

export const FRAMES = {
  idle: {},
  // gun: arm out and aimed, then recoil kicks the hands up
  'gun-1': { 3: [640, 305], 4: [800, 300], 6: [660, 360], 7: [770, 318], 10: [420, 945], 13: [650, 945] },
  'gun-2': { ...head(-14, -4), 3: [625, 285], 4: [775, 240], 6: [650, 340], 7: [748, 262], 10: [420, 945], 13: [650, 945] },
  // melee: wind-up over the head, then a swing down and across
  'melee-1': { ...head(-20, 0), 1: [515, 290], 3: [420, 190], 4: [380, 90], 6: [655, 380], 7: [705, 455], 10: [420, 945], 13: [660, 945] },
  'melee-2': { ...head(40, 18), 1: [560, 300], 2: [495, 312], 5: [625, 305], 3: [650, 370], 4: [790, 470], 6: [610, 450], 7: [560, 540], 10: [400, 945], 12: [640, 760], 13: [690, 945] },
  // fist: chamber, then a straight punch
  'fist-1': { 3: [420, 400], 4: [490, 335], 6: [650, 360], 7: [672, 270], 10: [430, 945], 13: [650, 945] },
  'fist-2': { ...head(30, 10), 1: [555, 296], 2: [500, 305], 5: [620, 300], 3: [670, 300], 4: [830, 295], 6: [560, 420], 7: [520, 360], 10: [410, 945], 13: [680, 945] },
  // magic: gather power at the chest, then thrust the leading hand forward with the trailing arm swept back.
  // (Both hands forward made the trailing arm cross the chest, which the model drew as two arms on the near side.)
  'magic-1': { 3: [430, 420], 4: [540, 410], 6: [650, 420], 7: [565, 400], 10: [440, 945], 13: [640, 945] },
  'magic-2': { ...head(20, 4), 3: [395, 400], 4: [340, 480], 6: [720, 295], 7: [840, 285], 10: [420, 945], 13: [660, 945] },
  // hit: knocked back, then stagger hunched over
  'hit-1': { 0: [500, 215], 14: [492, 196], 15: [528, 196], 16: [452, 210], 1: [478, 296], 2: [415, 308], 5: [545, 302], 3: [470, 430], 4: [560, 480], 6: [610, 410], 7: [680, 450], 8: [480, 570], 11: [565, 566], 9: [440, 755], 10: [380, 945], 12: [610, 755], 13: [625, 945] },
  'hit-2': { 0: [600, 290], 14: [585, 272], 15: [618, 274], 16: [548, 280], 1: [535, 350], 2: [470, 365], 5: [598, 360], 3: [470, 480], 4: [540, 540], 6: [620, 480], 7: [575, 545], 8: [485, 590], 11: [570, 588], 9: [500, 770], 12: [615, 770], 10: [440, 945], 13: [640, 945] },
};
export const ANIMS = { idle: ['idle'], gun: ['gun-1', 'gun-2'], melee: ['melee-1', 'melee-2'], fist: ['fist-1', 'fist-2'], magic: ['magic-1', 'magic-2'], hit: ['hit-2'] };   // the knock-back is the idle frame tilted in-engine

export function renderSkeleton(frame, size = 1024, stick = 9) {
  const pts = { ...BASE, ...FRAMES[frame] };
  const img = new Float32Array(size * size * 3);
  const blend = (x, y, col, a) => { const i = (y * size + x) * 3; for (let k = 0; k < 3; k++) img[i + k] = img[i + k] * (1 - a) + col[k] * a; };
  LIMBS.forEach(([a, b], n) => {
    const p = pts[a], q = pts[b]; if (!p || !q) return;
    const col = COLORS[n], x0 = Math.floor(Math.min(p[0], q[0]) - stick), x1 = Math.ceil(Math.max(p[0], q[0]) + stick), y0 = Math.floor(Math.min(p[1], q[1]) - stick), y1 = Math.ceil(Math.max(p[1], q[1]) + stick);
    const dx = q[0] - p[0], dy = q[1] - p[1], L2 = dx * dx + dy * dy || 1;
    for (let y = Math.max(0, y0); y < Math.min(size, y1); y++) for (let x = Math.max(0, x0); x < Math.min(size, x1); x++) {
      const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / L2)), ex = p[0] + t * dx - x, ey = p[1] + t * dy - y;
      if (ex * ex + ey * ey <= stick * stick) blend(x, y, col, 0.6);
    }
  });
  Object.entries(pts).forEach(([k, p]) => {
    if (!p) return; const r = stick * 0.9;
    for (let y = Math.floor(p[1] - r); y <= p[1] + r; y++) for (let x = Math.floor(p[0] - r); x <= p[0] + r; x++) if ((x - p[0]) ** 2 + (y - p[1]) ** 2 <= r * r && x >= 0 && y >= 0 && x < size && y < size) blend(x, y, COLORS[k], 1);
  });
  const out = new Array(size * size);
  for (let i = 0; i < size * size; i++) out[i] = [img[i * 3] | 0, img[i * 3 + 1] | 0, img[i * 3 + 2] | 0];
  return png(out, size, size);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = new URL('./poses/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  for (const f of Object.keys(FRAMES)) writeFileSync(new URL(`${f}.png`, dir), renderSkeleton(f));
  console.log(`${Object.keys(FRAMES).length} skeletons`);
}
