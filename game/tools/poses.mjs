// Poses: shaded arms and hands, held weapons and gear, and foreground vehicles.
// Everything is drawn in figure space through the canvas transform, so poses follow lean and scale.
import { W, H, ell, rect, poly, or, and, stroke, bez, sphere, flat, clamp, noise, hex, mix } from './pixel.mjs';

const LV = (() => { const v = [-0.52, -0.62, 0.58]; const n = Math.hypot(...v); return v.map((c) => c / n); })();
const toHex = (a) => '#' + a.map((n) => n.toString(16).padStart(2, '0')).join('');
const mixH = (a, b, t) => toHex(mix(hex(a), hex(b), t));

// Lambert shading across a chain of capsules: the normal swings across the limb's width.
export function limbS(pts, r, amb = 0.2) {
  return (x, y) => {
    let best = 1e9, o = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1, L = Math.sqrt(L2);
      const t = clamp(((x - ax) * dx + (y - ay) * dy) / L2), qx = ax + t * dx - x, qy = ay + t * dy - y, d = qx * qx + qy * qy;
      if (d < best) { best = d; o = clamp(((x - ax) * -dy + (y - ay) * dx) / L / r, -0.98, 0.98); var px = -dy / L, py = dx / L; }
    }
    const nz = Math.sqrt(1 - o * o), nx = px * o, ny = py * o;
    return amb + (1 - amb) * Math.max(0, nx * LV[0] + ny * LV[1] + nz * LV[2]);
  };
}

export function drawPose(P) {
  const { c, s, cx, cy, rx, ry, ey, my, tt, b } = P;
  const pose = s.pose; if (!pose) return;
  const side = s.side || 1;
  const S = (sd) => [cx + sd * 24 * b, tt + 7];
  const kit = makeKit(P);
  const { arm, hand, item } = kit;
  const f = POSES[pose];
  if (f) f({ ...P, side, S, arm, hand, item, kit });
}

// ---------------------------------------------------------------- kit
function makeKit(P) {
  const { c, s, b } = P;
  const bareOutfit = ['tank', 'vest'].includes(s.outfit) || s.arms === 'bare';
  const ocL = hex(s.oc || '#3a4050').reduce((a, v) => a + v, 0) / 765;
  const sleeveHex = s.sleeve || P.shadeHex(s.oc || '#3a4050', ocL > 0.55 ? -0.12 : 0.09);
  const gloveHex = s.glove || (s.outfit === 'armor' ? '#2a2e36' : s.outfit === 'firesuit' ? '#8a6a40' : null);
  const chrome = c.m('#9aa8b6');
  const mats = {
    sleeve: c.m(sleeveHex),
    skin: P.skin,
    hand: gloveHex ? c.m(gloveHex) : P.skin,
    dark: c.m('#22262c'),
    gun: c.m('#4a525c'),
    steel: c.m('#dfe6ee'),
    wood: c.m('#7a5430'),
    chrome,
  };
  const det = P.det;
  const hs = Math.max(1.3, b * 1.2);

  // shoulder -> elbow -> wrist. The upper arm wears the sleeve; bare outfits show skin; side +1 may be chrome.
  function arm(pts, sd = 1, o = {}) {
    const cyber = P.has('cyberarm') && sd === 1;
    const ru = 5.6 * b, rf = 4.4 * b;
    const upper = cyber ? chrome : bareOutfit ? mats.skin : mats.sleeve;
    const fore = cyber ? chrome : bareOutfit || o.rolled ? mats.skin : mats.sleeve;
    c.fill(stroke(pts.slice(0, 2), ru, rf + 0.6), upper, limbS(pts.slice(0, 2), ru));
    c.fill(stroke(pts.slice(1), rf + 0.6, rf - 0.4), fore, limbS(pts.slice(1), rf));
    if (!bareOutfit && !cyber && !o.rolled) { // cuff
      const [ex, ey] = pts[1], [wx, wy] = pts[2], L = Math.hypot(wx - ex, wy - ey) || 1, k = Math.max(0, 1 - 2.5 / L);
      c.fill(stroke([[ex + (wx - ex) * k, ey + (wy - ey) * k], [wx, wy]], rf - 0.2), c.m(P.shadeHex(sleeveHex, -0.06)), flat(0.35));
    }
    if (cyber) for (let k = 0.25; k < 1; k += 0.25) { const [a, bb] = [pts[1], pts[2]]; c.px(a[0] + (bb[0] - a[0]) * k, a[1] + (bb[1] - a[1]) * k, det('#2a3038'), 0.2); }
  }
  // hand at (x, y), pointing along `ang` (radians, 0 = viewer's right). kinds: fist, grip, open, point, cup
  function hand(x, y, ang, kind = 'fist', scale = 1) {
    const k = hs * scale, m = P.has('cyberarm') && P.handSide === 1 ? chrome : mats.hand;
    c.pushXf({ ox: x, oy: y, rot: ang });
    if (kind === 'open') {
      c.fill(ell(x + 1, y, 3.4 * k, 3 * k), m, sphere(x, y - 1, 4 * k, 4 * k));
      for (let f = -1.5; f <= 1.5; f += 1) c.fill(stroke([[x + 3 * k, y + f * 1.5 * k], [x + 6.5 * k, y + f * 1.9 * k]], 0.75 * k), m, flat(0.62 - f * 0.05));
      c.fill(stroke([[x, y - 2.5 * k], [x + 3 * k, y - 4.5 * k]], 0.8 * k), m, flat(0.7));
    } else if (kind === 'point') {
      c.fill(ell(x + 1, y, 3.2 * k, 2.8 * k), m, sphere(x, y - 1, 4 * k, 4 * k));
      c.fill(stroke([[x + 3 * k, y - 1 * k], [x + 7 * k, y - 1.2 * k]], 0.8 * k), m, flat(0.7));
    } else {
      c.fill(ell(x + 1, y, 3.3 * k, 3 * k), m, sphere(x, y - 1.2, 4 * k, 4 * k));
      for (let f = -1; f <= 1; f++) c.px(x + 2.6 * k, y + f * 1.1 * k, m, 0.3);   // finger grooves
      c.px(x + 3 * k, y - 2 * k, m, 0.95);
    }
    c.popXf();
  }
  // held objects, in local space: +x along `ang`.
  function item(kind, x, y, ang, o = {}) {
    const acc = o.color || P.accent;
    c.pushXf({ ox: x, oy: y, rot: ang, scale: o.scale ?? ITEM_SCALE[kind] ?? 1.3 });
    const glint = (gx, gy) => c.px(gx, gy, det('#ffffff'), 0.95);
    switch (kind) {
      case 'pistol': {
        c.fill(rect(x - 1.5, y - 1.5, x + 9, y + 1.2), mats.gun, (X, Y) => (Y < y - 0.5 ? 0.85 : 0.35));
        c.fill(rect(x + 9, y - 1, x + (o.silencer ? 15 : 9.5), y + 0.8), mats.dark, flat(0.4));
        c.fill(rect(x - 1, y - 1.5, x + 9, y - 0.7), mats.steel, flat(0.75));
        c.px(x + 7, y - 2, mats.gun, 0.7);
        if (o.laser) { c.px(x + 9, y + 1, c.e('#ff3030')); c.glow(x + 9, y + 1, 4, '#ff3030', 0.4); }
        glint(x + 2, y - 1.5);
        break;
      }
      case 'smg': {
        c.fill(rect(x - 2, y - 2, x + 11, y + 1.5), mats.gun, (X, Y) => (Y < y - 1 ? 0.8 : 0.35));
        c.fill(rect(x + 3, y + 1.5, x + 5, y + 7), mats.dark, flat(0.3));
        c.fill(rect(x + 11, y - 1, x + 14, y + 0.5), mats.dark, flat(0.5));
        glint(x + 4, y - 2);
        break;
      }
      case 'knife': {
        c.fill(rect(x - 3, y - 1, x + 1.5, y + 1), mats.dark, flat(0.4));
        c.fill(poly([[x + 1.5, y - 1.4], [x + 11, y - 0.4], [x + 1.5, y + 1.2]]), mats.steel, (X, Y) => (Y < y ? 0.98 : 0.55));
        break;
      }
      case 'katana': {
        c.fill(rect(x - 6, y - 1, x + 2, y + 1), c.m('#3a2a5a'), (X) => (Math.floor(X) % 2 ? 0.25 : 0.55));
        c.fill(ell(x + 2.5, y, 1, 3), c.m('#c8a040'), flat(0.6));
        c.fill(poly([[x + 3.5, y - 1.5], [x + 40, y - 1], [x + 43, y + 0.9], [x + 3.5, y + 1.4]]), mats.steel, (X, Y) => (Y < y - 0.2 ? 0.98 : 0.55));
        break;
      }
      case 'bat': c.fill(stroke([[x - 4, y], [x + 26, y]], 1.3, 2.8), c.m(o.color || '#8a6438'), sphere(x + 12, y - 2, 18, 4)); break;
      case 'molotov': {
        c.fill(or(rect(x - 2, y - 2.6, x + 5, y + 2.6), rect(x + 5, y - 1, x + 9, y + 1)), c.m('#2a5a2a'), sphere(x + 1, y - 1.5, 5, 3));
        c.fill(rect(x + 9, y - 1.2, x + 11, y + 1.2), c.m('#d8c8a0'), flat(0.6));
        for (let k = 0; k < 9; k++) c.px(x + 11 + k * 0.7, y + Math.sin(k * 1.7) * (k * 0.25), c.e(k < 4 ? '#ffd040' : '#ff5a10'));
        c.glow(x + 13, y, 14, '#ff8a20', 0.55);
        break;
      }
      case 'sign': {
        c.fill(rect(x - 6, y - 0.9, x + 12, y + 0.9), c.m('#8a929a'), flat(0.6));
        const ox = x + 17, R = 7.5, oct = Array.from({ length: 8 }, (_, i) => [ox + Math.cos((i + 0.5) * Math.PI / 4) * R, y + Math.sin((i + 0.5) * Math.PI / 4) * R]);
        c.fill(poly(oct), c.m('#e8e8e0'), flat(0.8));
        c.fill(poly(oct.map(([px, py]) => [ox + (px - ox) * 0.82, y + (py - y) * 0.82])), c.m('#b01818'), (X, Y) => 0.7 - (noise(X, Y, 3) < 0.2 ? 0.25 : 0));
        c.fill(rect(ox - 4, y - 1, ox + 4, y + 1), c.m('#e8e8e0', { line: false }), flat(0.8));
        break;
      }
      case 'pick': c.fill(rect(x - 4, y - 1.2, x + 24, y + 1.2), mats.wood, flat(0.55)); c.fill(poly([[x + 22, y - 10], [x + 26, y - 1], [x + 22, y + 10], [x + 24.5, y]]), mats.steel, sphere(x + 23, y - 3, 4, 10)); break;
      case 'grenade': c.fill(ell(x + 3, y, 3.2, 2.6), c.m('#4a5a2a'), sphere(x + 2, y - 1, 3.5, 3)); c.fill(rect(x + 5.5, y - 1, x + 7.5, y + 1), mats.gun, flat(0.6)); c.px(x + 7.5, y - 2, mats.steel, 0.9); break;
      case 'spray': {
        c.fill(rect(x - 1, y - 2.2, x + 8, y + 2.2), c.m(acc), sphere(x + 2, y - 1, 6, 3));
        c.fill(rect(x + 8, y - 1, x + 10, y + 1), c.m('#e0e0e0'), flat(0.7));
        for (let k = 0; k < 14; k++) c.px(x + 11 + k * 0.8, y + (noise(k, 1, 4) - 0.5) * k * 0.8, c.e(k % 2 ? acc : '#ffffff'));
        break;
      }
      case 'flamer': {
        c.fill(rect(x - 6, y - 2.2, x + 16, y + 2.2), c.m('#5a4a3a'), (X, Y) => (Y < y - 1 ? 0.75 : 0.35));
        c.fill(rect(x + 16, y - 1.4, x + 20, y + 1.4), mats.gun, flat(0.4));
        c.fill(ell(x + 22, y, 2.2, 1.6), c.e('#5ab0ff')); c.glow(x + 22, y, 8, '#ff8a20', 0.5);
        break;
      }
      case 'rifle': {
        c.fill(poly([[x - 16, y - 1], [x - 4, y - 2.2], [x + 30, y - 1.6], [x + 30, y + 1], [x - 4, y + 2], [x - 16, y + 3.5]]), mats.gun, (X, Y) => (Y < y - 0.6 ? 0.8 : 0.35));
        c.fill(rect(x + 4, y + 1.5, x + 7, y + 7), mats.dark, flat(0.3));              // magazine
        c.fill(rect(x - 2, y - 4.5, x + 9, y - 2.2), mats.dark, flat(0.45));           // scope
        c.px(x + 9, y - 3.5, c.e(o.lens || '#ff3a3a'));
        c.fill(rect(x + 30, y - 0.8, x + 36, y + 0.6), mats.dark, flat(0.5));
        glint(x + 12, y - 2);
        break;
      }
      case 'mic': c.fill(rect(x - 2, y - 1, x + 7, y + 1), mats.dark, flat(0.4)); c.fill(rect(x + 3, y - 2.5, x + 7, y + 2.5), c.m(acc), flat(0.6)); c.fill(ell(x + 9, y, 2.6, 2.6), c.m('#3a3e46'), sphere(x + 8, y - 1, 3, 3)); break;
      case 'phone': c.fill(rect(x - 1, y - 3, x + 7, y + 3), mats.dark, flat(0.35)); c.fill(rect(x, y - 2, x + 6, y + 2), c.e(mixH(acc, '#000000', 0.3))); break;
      case 'cred': c.fill(rect(x + 1, y - 2, x + 9, y + 2), c.m('#d8b040'), (X, Y) => (Y < y - 1 ? 0.95 : 0.6)); c.fill(rect(x + 2, y - 1, x + 4, y + 1), c.e(acc)); break;
      case 'chrome': c.fill(ell(x + 4, y, 3.2, 3.2), mats.chrome, sphere(x + 3, y - 1, 3.5, 3.5, 0.3)); c.fill(ell(x + 4.5, y, 1.4, 1.4), c.e('#ff3030')); c.glow(x + 4.5, y, 5, '#ff3030', 0.4); break;
      case 'glass': {
        c.fill(rect(x + 2, y - 0.5, x + 6, y + 0.5), c.m('#c8d0d8', { line: false }), flat(0.8));
        c.fill(ell(x + 9, y, 3.5, 3), c.m('#d8e0e8'), flat(0.85));
        c.fill(and(ell(x + 9, y, 3, 2.5), (X) => X < x + 9.5), c.m('#6a0a14'), flat(0.5));
        break;
      }
      case 'cards': for (let k = -1; k <= 1; k++) { c.pushXf({ ox: x, oy: y, rot: k * 0.35 }); c.fill(rect(x + 2, y - 2, x + 9, y + 2), c.m('#ece8e0'), flat(0.8 - k * 0.05)); c.px(x + 7, y, c.m(k ? '#c01818' : '#181818', { line: false }), 0.5); c.popXf(); } break;
      case 'pad': c.fill(rect(x - 1, y - 5, x + 10, y + 5), mats.dark, flat(0.35)); c.fill(rect(x, y - 4, x + 9, y + 4), c.e(mixH(acc, '#001010', 0.45))); for (let k = 0; k < 3; k++) c.fill(rect(x + 1, y - 3 + k * 2.5, x + 6 + k, y - 2.4 + k * 2.5), c.e(acc)); c.glow(x + 4, y, 12, acc, 0.35); break;
      case 'chip': c.fill(rect(x, y - 1.5, x + 5, y + 1.5), c.m('#2a8a4a'), flat(0.6)); c.px(x + 4, y, c.e('#ffe040')); break;
      case 'cig': {
        c.fill(rect(x, y - 0.5, x + 5, y + 0.5), c.m('#e8e4d8', { line: false }), flat(0.8));
        c.px(x + 5, y, c.e('#ff6a1a')); c.glow(x + 5.5, y, 4, '#ff6a1a', 0.5);
        break;
      }
    }
    c.popXf();
  }
  return { arm, hand, item, mats, hs };
}

const ITEM_SCALE = { pistol: 1.45, smg: 1.3, knife: 1.4, katana: 1.15, bat: 1.1, molotov: 1.4, sign: 1.1, pick: 1.1, grenade: 1.5, spray: 1.3, flamer: 1.15, rifle: 1.2, mic: 1.4, phone: 1.3, cred: 1.4, chrome: 1.4, glass: 1.4, cards: 1.5, pad: 1.3, chip: 1.4, cig: 1.2 };
const ang = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
function smoke(c, x, y, seed) {
  const m = c.m('#8a929c', { line: false });
  for (let k = 0; k < 26; k++) {
    const t = k / 26, px = x + Math.sin(t * 7 + seed) * (2 + t * 4) + t * 3, py = y - t * 22;
    if (noise(k, 3, seed) < 0.75 - t * 0.4) c.px(px, py, m, 0.75 - t * 0.3);
  }
}

// ---------------------------------------------------------------- poses
const POSES = {
  // pistol raised beside the head, barrel up
  'gun-up'({ c, s, cx, cy, rx, b, side, S, arm, hand, item }) {
    const w = [cx + side * (rx + 8), cy + 14], e = [cx + side * 31 * b, 90];
    arm([S(side), e, w], side);
    item(s.weapon || 'pistol', w[0] - side * 0.5, w[1] - 2, -Math.PI / 2 + side * 0.12, { silencer: s.silencer, laser: s.laser });
    hand(w[0], w[1], ang(e, w), 'grip');
  },
  // arm extended across the body, pistol in profile pointing off-frame
  aim({ c, s, cx, tt, cy, ry, b, side, S, arm, hand, item }) {
    const e = [cx + side * 12, tt + 12], w = [cx - side * 13, tt + 3];
    arm([S(side), e, w], side);
    item(s.weapon || 'pistol', w[0] - side * 1, w[1] - 1, side > 0 ? Math.PI : 0, { silencer: s.silencer, laser: s.laser });
    hand(w[0], w[1], ang(e, w), 'grip');
  },
  // weapon (drawn behind as an extra) resting on the shoulder, hand at the grip
  shoulder({ cx, tt, b, S, arm, hand }) {
    const w = [cx - 13, 65], e = [cx - 29 * b, 92];
    arm([S(-1), e, w], -1);
    hand(w[0], w[1], -2.05, 'grip');
  },
  // hand reaching over the shoulder for a sword hilt
  draw({ cx, tt, b, S, arm, hand }) {
    const w = [cx + 21, 45], e = [cx + 34 * b, 58];
    arm([S(1), e, w], 1);
    hand(w[0], w[1], ang(e, w), 'grip');
  },
  // weapon raised high
  raise({ c, s, cx, cy, b, side, S, arm, hand, item }) {
    const k = s.weapon || 'knife', low = k === 'sign';
    const w = low ? [cx + side * 27, cy + 4] : [cx + side * 25, cy - 10], e = [cx + side * 35 * b, low ? cy + 22 : cy + 10];
    arm([S(side), e, w], side);
    const a = { sign: -Math.PI / 2 - side * 0.45, knife: -Math.PI / 2 - side * 0.5, katana: -Math.PI / 2 - side * 0.7, bat: -Math.PI / 2 - side * 0.6, molotov: -Math.PI / 2 - side * 0.2, grenade: -Math.PI / 2, pistol: -Math.PI / 2, none: 0 }[k] ?? -Math.PI / 2;
    if (k === 'whip') {
      const pts = bez([w[0], w[1] - 3], [cx - side * 30, -10], [cx - side * 34, 76], 30);
      for (const [x, y] of pts) c.px(x, y, c.e(s.whipc || P_accent(s)));
      c.glow(cx - side * 20, 30, 20, s.whipc || P_accent(s), 0.2);
    } else if (k !== 'none') item(k, w[0], w[1], a);
    hand(w[0], w[1], ang(e, w), k === 'none' ? 'point' : 'grip');
  },
  // arms folded across the chest
  cross({ cx, tt, b, S, arm, hand }) {
    const eL = [cx - 31 * b, tt + 23], wL = [cx + 15 * b, tt + 15];
    const eR = [cx + 31 * b, tt + 24], wR = [cx - 15 * b, tt + 16];
    arm([S(-1), eL, wL], -1); hand(wL[0], wL[1], ang(eL, wL), 'fist');
    arm([S(1), eR, wR], 1); hand(wR[0], wR[1], ang(eR, wR), 'fist');
  },
  // cigarette between two fingers near the chin
  smoke({ c, s, cx, my, b, side, S, arm, hand, item }) {
    const w = [cx + side * 9, my + 9], e = [cx + side * 27 * b, 90];
    arm([S(side), e, w], side);
    hand(w[0], w[1], ang(e, w), 'point');
    const tip = [w[0] + side * 1, w[1] - 6];
    item('cig', tip[0], tip[1], side > 0 ? -0.5 : Math.PI + 0.5);
    smoke(c, tip[0] + side * 4, tip[1] - 3, c.seed % 7);
  },
  // cyberdeck or rig controller in the lower foreground, screen light on the face
  deck({ c, s, cx, tt, b, S, arm, hand, kit }) {
    const top = 68, acc = s.screen || P_accent(s);
    for (const sd of [-1, 1]) arm([S(sd), [cx + sd * 30 * b, 88], [cx + sd * 10, top + 3]], sd);
    if (s.weapon === 'remote') {
      c.fill(or(rect(cx - 13, top - 1, cx + 13, top + 8), ell(cx - 13, top + 6, 5, 6), ell(cx + 13, top + 6, 5, 6)), kit.mats.gun, sphere(cx - 6, top, 20, 10, 0.3));
      c.fill(rect(cx - 7, top, cx + 7, top + 6), c.e(acc));
      for (const sd of [-1, 1]) c.fill(ell(cx + sd * 12, top + 2, 1.8, 1.8), kit.mats.dark, flat(0.2));
    } else {
      c.fill(poly([[cx - 18, top], [cx + 18, top], [cx + 22, 80], [cx - 22, 80]]), kit.mats.gun, (x, y) => 0.55 - (y - top) / 40);
      for (let y = top + 3; y < 80; y += 2) for (let x = cx - 16 + (y - top) * 0.2; x < cx + 16 - (y - top) * 0.2; x += 2) c.px(x, y, c.m('#4a505a', { line: false }), 0.6);
      c.fill(rect(cx - 15, top + 0.5, cx + 15, top + 2), c.e(acc));
    }
    c.glow(cx, top - 4, 28, acc, 0.35);
    for (const sd of [-1, 1]) hand(cx + sd * 10, top + 3, sd > 0 ? -2.2 : -0.9, 'fist');
  },
  // raised fist in the foreground; spurs or flames optional
  fist({ c, s, cx, tt, b, side, S, arm, hand, kit }) {
    const sd = -side, w = [cx + sd * 17, tt + 9], e = [cx + sd * 26 * b, 96];
    arm([S(sd), e, w], sd);
    const f = s.fistfx;
    if (f === 'spurs') for (let k = -1; k <= 1; k++) c.fill(poly([[w[0] + k * 2.2 - 0.6, w[1] - 3], [w[0] + k * 3.2, w[1] - 15], [w[0] + k * 2.2 + 0.6, w[1] - 3]]), kit.mats.steel, (X) => (X < w[0] + k * 2.6 ? 0.98 : 0.6));
    hand(w[0], w[1], -Math.PI / 2, 'fist', 1.25);
    if (f === 'fire' || f === 'glow') { c.glow(w[0], w[1] - 2, 14, s.magicc || (f === 'fire' ? '#ff7a20' : P_accent(s)), 0.6); for (let k = 0; k < 10; k++) c.px(w[0] - 4 + c.r() * 8, w[1] - 5 - c.r() * 8, c.e(k % 2 ? '#ffd040' : (s.magicc || '#ff5a10'))); }
  },
  // palm up with a spell
  cast({ c, s, cx, tt, b, side, S, arm, hand }) {
    const sd = s.side || -1, w = [cx + sd * 22, tt + 4], e = [cx + sd * 32 * b, 92], col = s.magicc || P_accent(s);
    arm([S(sd), e, w], sd);
    hand(w[0], w[1], -Math.PI / 2 + sd * 0.25, 'open', 1.1);
    const ox = w[0] + sd * 1, oy = w[1] - 11;
    c.fill(ell(ox, oy, 3.8, 3.8), c.e(col)); c.fill(ell(ox - 0.6, oy - 0.6, 1.6, 1.6), c.e('#ffffff'));
    c.glow(ox, oy, 18, col, 0.65);
    for (let k = 0; k < 10; k++) { const a = c.r() * Math.PI * 2, r = 5 + c.r() * 7; c.px(ox + Math.cos(a) * r, oy + Math.sin(a) * r, c.e(k % 2 ? '#ffffff' : col)); }
  },
  // rifle carried diagonally across the chest
  port({ c, s, cx, tt, b, S, arm, hand, item }) {
    const g = [cx - 9, tt + 17], fg = [cx + 13, tt + 5];
    arm([S(-1), [cx - 30 * b, 90], g], -1);
    arm([S(1), [cx + 30 * b, tt + 26], fg], 1);
    item(s.weapon || 'rifle', g[0] + 3, g[1] - 2, ang(g, fg), { lens: s.lens });
    hand(g[0], g[1], -0.9, 'grip'); hand(fg[0], fg[1], -1.4, 'grip');
  },
  // rifle shouldered and aimed off to the side, cheek on the stock
  'rifle-aim'({ c, s, cx, my, b, side, S, arm, hand, item }) {
    const sd = side, stock = [cx + sd * 10, my + 8];
    arm([S(sd), [cx + sd * 30 * b, 90], [cx + sd * 6, my + 12]], sd);
    arm([S(-sd), [cx - sd * 20, 92], [cx - sd * 22, my + 9]], -sd);
    item('rifle', stock[0], stock[1], sd > 0 ? Math.PI - 0.06 : 0.06, { lens: s.lens });
    hand(cx + sd * 6, my + 12, sd > 0 ? -2.4 : -0.7, 'grip'); hand(cx - sd * 22, my + 9, -Math.PI / 2, 'grip');
  },
  // sword held upright before the face
  guard({ c, cx, tt, b, side, S, arm, hand, item }) {
    const w = [cx + side * 9, tt + 13];
    arm([S(-side), [cx - side * 26 * b, 90], [w[0] - side * 2, w[1] + 3]], -side);
    arm([S(side), [cx + side * 30 * b, 90], w], side);
    item('katana', w[0], w[1] + 4, -Math.PI / 2 - side * 0.04);
    hand(w[0] - side * 2, w[1] + 3, -Math.PI / 2, 'grip'); hand(w[0], w[1] - 1, -Math.PI / 2, 'grip');
  },
  // fighting stance: both fists up
  box({ c, s, cx, my, tt, b, S, arm, hand }) {
    const L = [cx - 13, my + 5], R = [cx + 14, my + 2];
    arm([S(-1), [cx - 26 * b, 92], L], -1); arm([S(1), [cx + 27 * b, 92], R], 1);
    hand(L[0], L[1], -1.75, 'fist', 1.35); hand(R[0], R[1], -1.4, 'fist', 1.35);
    if (s.fistfx === 'glow') for (const p of [L, R]) c.glow(p[0], p[1], 10, s.magicc || P_accent(s), 0.5);
  },
  // commlink to the ear
  phone({ cx, ey, rx, b, side, S, arm, hand, item }) {
    const w = [cx + side * (rx + 3), ey + 7], e = [cx + side * 31 * b, 88];
    arm([S(side), e, w], side);
    item('phone', w[0] - side * 3, w[1] - 4, -Math.PI / 2);
    hand(w[0], w[1], ang(e, w), 'grip');
  },
  // presenting a small object at chest height
  hold({ s, cx, tt, b, side, S, arm, hand, item }) {
    const w = [cx + side * 13, tt + 5], e = [cx + side * 29 * b, 90];
    arm([S(side), e, w], side);
    const k = s.weapon || 'cred';
    item(k, w[0], w[1] - 3, k === 'mic' ? -Math.PI / 2 - side * 0.5 : k === 'spray' ? -Math.PI / 2 - side * 0.7 : -Math.PI / 2 + side * 0.15);
    hand(w[0], w[1], ang(e, w), 'grip');
  },
  // slotting a chip into a temple datajack
  jack({ cx, ey, rx, tt, b, S, arm, hand, item }) {
    const w = [cx - rx - 4, ey + 5], e = [cx - 33 * b, tt + 6];
    arm([S(-1), e, w], -1);
    item('chip', w[0] + 2, w[1] - 4, -0.6);
    hand(w[0], w[1], ang(e, w), 'point');
  },
};
const P_accent = (s) => s.accent || '#3ee6c1';

// ---------------------------------------------------------------- vehicles
// stage 'bg' runs before the figure, 'front' after it (with access to figure-space shoulders).
export function drawVehicle(P, stage) {
  const v = P.s.vehicle; if (!v) return;
  const f = VEHICLES[v]?.[stage]; if (f) f(P);
}
export const VEHICLE_FIG = {
  bike: { scale: 0.9, dy: -3 },
  car: { scale: 0.9, dx: 3, dy: 3 },
  boat: { scale: 0.95, dy: -2 },
  cockpit: { scale: 0.88, dy: 1 },
};

const VEHICLES = {
  bike: {
    bg(P) { P.c.bgFill((x, y, p) => (noise(0, y, 41) < 0.25 && noise(x >> 3, y, 42) < 0.6 ? mix(p, [140, 150, 170], 0.18) : p)); },
    front(P) {
      const { c, s } = P, paint = c.m(s.vc || '#2a2a30'), metal = c.m('#a8b2bc'), dark = c.m('#14161a'), kit = makeKit(P);
      const gl = [9, 67], gr = [71, 67];
      const sh = (sd) => P.fdst(P.cx + sd * 24 * P.b, P.tt + 7);
      // tank and tinted windscreen behind the bars
      c.fill(poly([[27, 80], [31, 71], [49, 71], [53, 80]]), paint, sphere(36, 70, 20, 12, 0.2));
      c.fill(rect(39, 71, 41, 80), c.m(s.vglow || '#c8d0d8', { line: false }), flat(0.6));
      c.fill(poly([[30, 72], [50, 72], [47, 61], [33, 61]]), c.m('#3a4a5a'), (x, y) => 0.3 + (x < 36 && y < 68 ? 0.3 : 0));
      // bars, risers and mirrors
      c.fill(stroke([gl, [20, 69], [33, 67.5], [47, 67.5], [60, 69], gr], 1.5), c.m('#d0d8e0'), (x, y) => (y < 68 ? 0.95 : 0.6));
      for (const sd of [-1, 1]) {
        const g = sd < 0 ? gl : gr;
        c.fill(stroke([[g[0] + sd * 6, 69], [g[0] + sd * 3, 52]], 0.6), metal, flat(0.6));
        c.fill(ell(g[0] + sd * 3, 50.5, 3.4, 2.4), dark, flat(0.5)); c.px(g[0] + sd * 2.5, 49.5, c.m('#c8d8e8', { line: false }), 0.9);
      }
      // front tyre and forks below a compact headlight nacelle
      c.fill(ell(40, 84, 5.5, 11), c.m('#1a1a1c'), (x, y) => 0.25 + (Math.floor(y) % 2 ? 0.1 : 0) + (x < 39 ? 0.2 : 0));
      c.fill(poly([[33, 77], [47, 77], [45, 80], [35, 80]]), paint, flat(0.55));
      for (const sd of [-1, 1]) c.fill(stroke([[40 + sd * 6.5, 71], [40 + sd * 7, 80]], 1.2), c.m('#d0d8e0'), flat(0.85));
      c.fill(ell(40, 73, 7.5, 5), paint, sphere(37, 71, 8, 6, 0.25));
      c.fill(ell(40, 73, 4, 3.4), c.e('#fff4d0')); c.fill(ell(39, 72, 1.6, 1.3), c.e('#ffffff'));
      c.glow(40, 73, 24, '#fff0c8', 0.4);
      for (const [x, col] of [[35, '#ff4040'], [45, s.vglow || '#4aff9a']]) { c.px(x, 70, c.e(col)); c.glow(x, 70, 3, col, 0.5); }
      for (const sd of [-1, 1]) {
        const S0 = sh(sd), g = sd < 0 ? gl : gr, e = [S0[0] + sd * 6, (S0[1] + g[1]) / 2 + 4];
        kit.arm([S0, e, g], sd);
        kit.hand(g[0], g[1], sd < 0 ? Math.PI * 0.75 : Math.PI * 0.25, 'fist');
      }
    },
  },
  car: {
    bg(P) { P.c.bgFill((x, y, p) => (y > 3 && y < 66 && x < 73 && x > 3 + (66 - y) * 0.16 ? mix(p, [8, 10, 14], y < 26 && x > 44 ? 0.35 : 0.72) : p)); },
    front(P) {
      const { c, s } = P, paint = c.m(s.vc || '#3a404a'), chromeM = c.m('#9aa6b2'), dark = c.m('#0c0e12'), kit = makeKit(P);
      c.fill(rect(0, 0, 80, 3), paint, flat(0.35));                                                   // roof edge
      c.fill(poly([[0, 0], [5, 0], [14, 66], [0, 66]]), paint, (x, y) => 0.3 + (x > 10 ? 0.25 : 0));   // raked A-pillar
      c.fill(poly([[73, 0], [80, 0], [80, 80], [75, 80]]), paint, (x) => 0.3 + (x < 75 ? 0.2 : 0));     // B-pillar
      c.fill(rect(0, 64, 80, 66), dark, flat(0.2));                                                   // glass channel
      c.fill(rect(0, 66, 80, 80), paint, (x, y) => (y < 67.5 ? 0.85 : 0.5 - (y - 67) / 40));           // door
      c.fill(rect(0, 74, 80, 74.8), chromeM, flat(0.8));
      if (s.doorText) c.fill(rect(30, 70, 58, 72), c.m(s.doorText, { line: false }), flat(0.7));
      c.fill(poly([[0, 50], [9, 47], [11, 57], [0, 60]]), paint, flat(0.5)); c.fill(poly([[1, 51], [8, 49], [9, 55], [1, 57]]), c.m('#5a6878', { line: false }), flat(0.7));
      const S0 = P.fdst(P.cx - 24 * P.b, P.tt + 7);
      kit.arm([S0, [16, 63], [12, 82]], -1);
      if (s.lightbar) for (const [x, col] of [[24, '#ff2a2a'], [31, '#ff2a2a'], [49, '#2a6aff'], [56, '#2a6aff']]) { c.fill(rect(x - 3, 0, x + 3, 2.5), c.e(col)); c.glow(x, 1, 14, col, 0.55); }
    },
  },
  boat: {
    front(P) {
      const { c, s } = P, hull = c.m(s.vc || '#4a5a4a'), trim = c.m('#7a6a50');
      c.fill(poly([[0, 66], [40, 70], [80, 63], [80, 80], [0, 80]]), hull, (x, y) => 0.6 - (y - 66) / 30 - (noise(x >> 1, y >> 1, 7) < 0.15 ? 0.15 : 0));
      c.fill(stroke([[0, 66], [40, 70], [80, 63]], 1.4), trim, flat(0.7));
      c.fill(rect(54, 63, 62, 66), c.m('#9aa4ae'), flat(0.7));
      for (let k = 0; k < 30; k++) { const x = c.r() * 80, y = 70 + c.r() * 10; c.px(x, y, c.e(k % 3 ? '#a8c8d8' : '#ffffff')); }
    },
  },
  cockpit: {
    front(P) {
      const { c, s } = P, frame = c.m('#24282e'), panel = c.m('#1a1d22');
      c.fill(stroke(bez([-4, 30], [40, -14], [84, 30], 20), 2.2), frame, flat(0.45));
      for (const sd of [-1, 1]) c.fill(stroke([[40 + sd * 44, 26], [40 + sd * 34, 80]], 2.4), frame, flat(0.4));
      c.fill(poly([[0, 68], [80, 68], [80, 80], [0, 80]]), panel, (x, y) => 0.4 - (y - 68) / 40);
      const cols = ['#4aff7a', '#ffb030', '#4ad8ff'];
      [[10, 70], [28, 71], [46, 71], [62, 70]].forEach(([x, y], i) => { const col = cols[i % 3]; c.fill(rect(x, y, x + 9, y + 6), c.e(mixH(col, '#000000', 0.55))); for (let k = 0; k < 3; k++) c.fill(rect(x + 1, y + 1 + k * 2, x + 3 + ((i + k) * 3) % 6, y + 1.6 + k * 2), c.e(col)); c.glow(x + 4, y + 3, 10, col, 0.3); });
      c.glow(40, 70, 34, s.accent || '#4aff7a', 0.25);
    },
  },
};
