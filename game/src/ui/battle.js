// Animated street-fight view, after the classic "Detail" combat panel: your crews on the left
// facing right, the opposition mirrored on the right. It replays a combat record from the turn
// report. A strike and its return fire play together, and exchanges that share no fighters
// overlap. Damage is simultaneous in the rules, so crews knocked to zero keep fighting until
// the fight ends and then fall together.
import { CREW_BY_ID } from '../engine/data.js';
import { sfx, hashStr, rngFrom } from './art.js';

const W = 640, H = 300, FRAME = 128, FEET = 118, MAX_PIPS = 10;
const INTRO = 600, EX = 1000, STAGGER = 320, IMPACT = 480, FALL = 700, OUTRO = 1100;
const STEP = 22;   // how far a striker lunges toward the enemy
// Where effects come from and land, in unmirrored frame pixels.
const HAND = { gun: [110, 29], melee: [100, 58], fist: [106, 37], magic: [102, 37] };
const CHEST = [62, 52];
const SOUND = { gun: 'shot', melee: 'slash', fist: 'punch', magic: 'zap' };

// ---------------------------------------------------------------- sprite sheets
let manifest = null;
const sheets = new Map();
async function loadManifest() {
  manifest ||= await fetch('src/ui/sprites/sprites.json').then((r) => r.json()).catch(() => ({}));
  return manifest;
}
const sheetKey = (type) => (manifest[type] ? type : 'generic');
function loadSheet(key) {
  if (!sheets.has(key)) sheets.set(key, new Promise((res) => {
    const im = new Image();
    im.onload = () => res({ img: im, white: whiteCopy(im) });
    im.onerror = () => res(null);
    im.src = `src/ui/sprites/${key}.png`;
  }));
  return sheets.get(key);
}
// Solid white silhouette of a sheet, for the hit flash.
function whiteCopy(im) {
  const c = document.createElement('canvas');
  c.width = im.width; c.height = im.height;
  const x = c.getContext('2d');
  x.drawImage(im, 0, 0);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  return c;
}

// ---------------------------------------------------------------- fight model
function build(rec, me) {
  const fighters = new Map(), exchanges = [];
  const leftOwner = me ?? rec.hits[0]?.fromOwner;
  const add = (id, type, owner, force) => {
    let f = fighters.get(id);
    if (!f) fighters.set(id, f = { id, type, owner, side: owner === leftOwner ? 0 : 1, hp0: null });
    if (f.hp0 == null && force != null) f.hp0 = force;
  };
  for (const h of rec.hits) {
    add(h.from, h.fromType, h.fromOwner, h.fromForce);
    add(h.to, h.toType, h.toOwner, h.toForce);
    const s = { a: h.from, t: h.to, dmg: h.dmg, evaded: !!h.evaded, left: h.left };
    if (h.retaliation && exchanges.length) exchanges.at(-1).strikes.push(s);
    else exchanges.push({ strikes: [s] });
  }
  // Schedule: each exchange starts as soon as its fighters are free, a little after the previous one.
  const busy = new Map();
  let prev = INTRO - STAGGER;
  for (const ex of exchanges) {
    const ids = ex.strikes.flatMap((s) => [s.a, s.t]);
    ex.start = Math.max(prev + STAGGER, ...ids.map((id) => busy.get(id) ?? 0));
    for (const id of ids) busy.set(id, ex.start + EX);
    prev = ex.start;
  }
  const fightEnd = Math.max(INTRO, ...exchanges.map((e) => e.start + EX));
  for (const f of fighters.values()) {
    const last = exchanges.flatMap((e) => e.strikes).filter((s) => s.t === f.id && s.left != null).at(-1);
    f.dies = last ? last.left <= 0 : false;
  }
  layout([...fighters.values()]);
  return { fighters, exchanges, fightEnd, total: fightEnd + FALL + OUTRO };
}

// Three depth lanes per side; bigger groups shrink (3/4 size up to six, half beyond) and spread out.
function layout(all) {
  for (const side of [0, 1]) {
    const fs = all.filter((f) => f.side === side), n = fs.length;
    fs.forEach((f, i) => {
      const lane = i % 3, col = Math.floor(i / 3);
      f.s = n <= 3 ? 1 : n <= 6 ? 0.75 : 0.5;
      f.y = n <= 3 ? [290, 236, 262][lane] : n <= 6 ? [290, 246, 268][lane] : [286, 250, 268][lane];
      const x = n <= 3 ? 226 - lane * 58 : n <= 6 ? 250 - col * 100 - lane * 34 : 262 - col * 58 - lane * 16;
      f.x = side === 0 ? x : W - x;
      f.dir = side === 0 ? 1 : -1;
    });
  }
}

const clamp = (v) => Math.max(0, Math.min(1, v));
const ease = (v) => 0.5 - Math.cos(Math.PI * clamp(v)) / 2;

function hpAt(model, f, t) {
  let hp = f.hp0;
  for (const ex of model.exchanges) for (const s of ex.strikes) if (s.t === f.id && s.left != null && t >= ex.start + IMPACT) hp = s.left;
  return hp;
}

function pose(model, f, t) {
  const p = { frame: 0, dx: 0, tilt: 0, flash: 0, alpha: 1 };
  for (const ex of model.exchanges) {
    const lt = t - ex.start;
    if (lt < 0 || lt > EX) continue;
    for (const s of ex.strikes) {
      if (s.a === f.id) {
        if (lt < 200) p.dx = ease(lt / 200) * STEP;
        else if (lt < 700) { p.frame = lt < 420 ? 1 : 2; p.dx = STEP; }
        else p.dx = STEP * (1 - ease((lt - 700) / 220));
      }
    }
    for (const s of ex.strikes) {
      const r = lt - IMPACT;
      if (s.t !== f.id || r < 0) continue;
      if (s.evaded) { if (r < 420) { p.dx -= 14 * Math.sin(Math.PI * r / 420); p.alpha = 0.45 + 0.25 * Math.cos(r / 25); } }
      else if (s.dmg > 0) {
        if (r < 130) { p.tilt = -0.2; p.flash = 1 - r / 130; p.dx -= 10; }
        else if (r < 500) { p.frame = 3; p.dx -= 10 * (1 - (r - 130) / 370); }
      } else if (r < 140) p.dx -= 4;
    }
  }
  if (f.dies && t > model.fightEnd) {
    const k = clamp((t - model.fightEnd) / FALL);
    p.frame = 3; p.tilt = -1.35 * ease(k); p.alpha = 1 - clamp((k - 0.4) / 0.6); p.dx -= 12 * k;
  }
  return p;
}

// ---------------------------------------------------------------- backdrop
function backdrop(seed) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d'), r = rngFrom(hashStr(`fight-${seed}`));
  const sky = x.createLinearGradient(0, 0, 0, 200);
  sky.addColorStop(0, '#05060a'); sky.addColorStop(1, '#161a26');
  x.fillStyle = sky; x.fillRect(0, 0, W, 200);
  // two rows of towers, far ones lighter through the smog
  for (const [col, lo, hi, win] of [['#10141e', 40, 140, 0.05], ['#0a0c12', 70, 175, 0.09]]) {
    for (let bx = -10; bx < W;) {
      const bw = 34 + r() * 60, top = lo + r() * (hi - lo);
      x.fillStyle = col; x.fillRect(bx, top, bw, 200 - top);
      for (let wy = top + 6; wy < 196; wy += 7) for (let wx = bx + 4; wx < bx + bw - 4; wx += 6) {
        if (r() < win) { x.fillStyle = r() < 0.7 ? '#b8893a' : '#3fa6b8'; x.globalAlpha = 0.35 + r() * 0.4; x.fillRect(wx, wy, 2, 3); x.globalAlpha = 1; }
      }
      bx += bw + r() * 6;
    }
  }
  // a couple of neon signs
  for (let i = 0; i < 3; i++) {
    const nx = 40 + r() * (W - 120), ny = 110 + r() * 50, nw = 18 + r() * 30, hue = ['#ff3fa4', '#3ff0ff', '#ffb03f', '#9dff3f'][Math.floor(r() * 4)];
    x.shadowColor = hue; x.shadowBlur = 10; x.fillStyle = hue; x.globalAlpha = 0.8;
    x.fillRect(nx, ny, nw, 4); x.fillRect(nx, ny + 7, nw * 0.6, 2);
    x.shadowBlur = 0; x.globalAlpha = 1;
  }
  // wet street with smeared reflections of the skyline
  x.fillStyle = '#090b10'; x.fillRect(0, 200, W, 100);
  x.save(); x.globalAlpha = 0.18; x.translate(0, 400); x.scale(1, -1);
  x.drawImage(c, 0, 100, W, 100, 0, 100, W, 100);
  x.restore();
  for (let y = 200; y < H; y += 2) { x.fillStyle = `rgba(0,0,0,${0.25 + 0.5 * (y - 200) / 100 * 0.3})`; x.fillRect(0, y, W, 1); }
  x.fillStyle = '#1c2230'; x.fillRect(0, 200, W, 1);
  // vignette
  const v = x.createRadialGradient(W / 2, H / 2, 120, W / 2, H / 2, 380);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.7)');
  x.fillStyle = v; x.fillRect(0, 0, W, H);
  return c;
}

// ---------------------------------------------------------------- drawing
function world(f, p, [lx, ly]) {
  return [f.x + p.dx * f.dir * f.s + (lx - FRAME / 2) * f.s * f.dir, f.y + (ly - FEET) * f.s];
}

function drawFighter(x, f, p, sheet) {
  x.save();
  x.globalAlpha = 0.5 * p.alpha;
  x.fillStyle = '#000';
  x.beginPath(); x.ellipse(f.x + p.dx * f.dir * f.s, f.y, 26 * f.s, 5 * f.s, 0, 0, Math.PI * 2); x.fill();
  x.translate(f.x + p.dx * f.dir * f.s, f.y);
  x.rotate(p.tilt * f.dir);
  x.scale(f.dir * f.s, f.s);
  x.globalAlpha = p.alpha;
  if (sheet) {
    x.drawImage(sheet.img, p.frame * FRAME, 0, FRAME, FRAME, -FRAME / 2, -FEET, FRAME, FRAME);
    if (p.flash > 0) { x.globalAlpha = p.flash * p.alpha; x.drawImage(sheet.white, p.frame * FRAME, 0, FRAME, FRAME, -FRAME / 2, -FEET, FRAME, FRAME); }
  } else {
    x.fillStyle = '#334'; x.fillRect(-14, -100, 28, 100);
  }
  x.restore();
}

function drawPips(x, f, p, hp, alpha) {
  if (hp == null || alpha <= 0) return;
  const n = Math.min(MAX_PIPS, Math.max(hp, f.hp0 ?? 0)), w = n * 4 - 1;
  const bx = Math.round(f.x + p.dx * f.dir * f.s - w / 2), by = Math.round(f.y - 112 * f.s - 8);
  x.globalAlpha = alpha;
  x.fillStyle = 'rgba(0,0,0,0.6)'; x.fillRect(bx - 1, by - 1, w + 2, 6);
  for (let i = 0; i < n; i++) { x.fillStyle = i < hp ? (hp <= 2 ? '#e0443a' : hp <= 4 ? '#e0b43a' : '#5fd068') : '#2a2f3a'; x.fillRect(bx + i * 4, by, 3, 4); }
  x.globalAlpha = 1;
}

function star(x, cx, cy, r, color) {
  x.fillStyle = color; x.beginPath();
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, rr = i % 2 ? r * 0.35 : r; x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
  x.fill();
}

function drawEffects(x, model, t, sheets) {
  for (const ex of model.exchanges) {
    const lt = t - ex.start;
    if (lt < 400 || lt > 1000) continue;
    for (const s of ex.strikes) {
      const a = model.fighters.get(s.a), tg = model.fighters.get(s.t);
      const kind = sheets.get(a.id)?.attack || 'gun';
      const pa = pose(model, a, t), pt = pose(model, tg, t);
      const [hx, hy] = world(a, pa, HAND[kind]), [tx, ty] = world(tg, pt, CHEST);
      x.save();
      x.globalCompositeOperation = 'lighter';
      if (kind === 'gun' && lt >= 420 && lt < 500) {
        star(x, hx, hy, (lt < 460 ? 11 : 7) * a.s, lt < 460 ? '#fff4c0' : '#ffb040');
        if (lt < 470) { x.strokeStyle = 'rgba(255,240,180,0.9)'; x.lineWidth = 2 * a.s; x.beginPath(); x.moveTo(hx, hy); x.lineTo(tx, ty); x.stroke(); }
      } else if (kind === 'melee' && lt >= 420 && lt < 580) {
        const k = (lt - 420) / 160, [cx, cy] = world(a, pa, [70, 52]);
        x.strokeStyle = `rgba(255,255,255,${1 - k})`; x.lineWidth = (5 - 4 * k) * a.s;
        x.beginPath();
        const r0 = 54 * a.s;
        if (a.dir > 0) x.arc(cx, cy, r0, -1.2, -1.2 + 2.2 * Math.min(1, k * 2));
        else x.arc(cx, cy, r0, Math.PI + 1.2, Math.PI + 1.2 - 2.2 * Math.min(1, k * 2), true);
        x.stroke();
      } else if (kind === 'magic' && lt >= 420 && lt < 560) {
        const k = clamp((lt - 420) / 80), col = colorOf(a);
        x.shadowColor = col; x.shadowBlur = 14;
        if (k < 1) { x.fillStyle = col; x.beginPath(); x.arc(hx + (tx - hx) * k, hy + (ty - hy) * k, 7 * a.s, 0, Math.PI * 2); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(hx + (tx - hx) * k, hy + (ty - hy) * k, 3 * a.s, 0, Math.PI * 2); x.fill(); }
        else star(x, tx, ty, 18 * tg.s * (1 - (lt - 500) / 60), col);
      }
      // impact sparks on whoever took damage
      const r = lt - IMPACT;
      if (!s.evaded && s.dmg > 0 && r >= 0 && r < 110) {
        x.strokeStyle = kind === 'magic' ? colorOf(a) : '#ffd890'; x.lineWidth = 2;
        for (let i = 0; i < 7; i++) {
          const ang = (i / 7) * Math.PI * 2 + s.dmg, d0 = 4 + r * 0.1, d1 = d0 + 6 + r * 0.12;
          x.beginPath(); x.moveTo(tx + Math.cos(ang) * d0, ty + Math.sin(ang) * d0); x.lineTo(tx + Math.cos(ang) * d1, ty + Math.sin(ang) * d1); x.stroke();
        }
      }
      x.restore();
      // floating result
      if (r >= 0 && r < 700) {
        const label = s.evaded ? 'EVADED' : s.dmg > 0 ? `-${s.dmg}` : 'NO DMG', col = s.evaded ? '#9fc7ff' : s.dmg > 0 ? '#ff5a4a' : '#b0b4bc';
        x.globalAlpha = 1 - clamp((r - 450) / 250);
        x.font = `bold ${s.dmg > 0 ? 16 : 11}px monospace`; x.textAlign = 'center';
        const ly = tg.y - 112 * tg.s - 14 - r * 0.03;
        x.fillStyle = '#000'; x.fillText(label, tg.x + 1, ly + 1);
        x.fillStyle = col; x.fillText(label, tg.x, ly);
        x.globalAlpha = 1;
      }
    }
  }
}

let colorOf = () => '#7fffd4';

function rain(x, t) {
  x.strokeStyle = 'rgba(150,170,205,0.22)'; x.lineWidth = 1; x.beginPath();
  for (let i = 0; i < 90; i++) {
    const y = ((i * 53 + t * 0.55) % (H + 20)) - 20, rx = ((i * 97 + 31) % W) - y * 0.15;
    x.moveTo(rx, y); x.lineTo(rx - 1.5, y + 8);
  }
  x.stroke();
}

// ---------------------------------------------------------------- panel
function nameOf(f, players) {
  const name = CREW_BY_ID[f.type]?.name || '(unknown)', col = players[f.owner]?.color || '#ccc';
  return `<span style="color:${col}">${name.replace(/[&<>]/g, '')}</span>`;
}

// Plays the fights one after another. Resolves when the player closes the panel.
export async function watchFights(recs, { me = null, players, districtName = (d) => `District ${d}` }) {
  await loadManifest();
  colorOf = (f) => players[f.owner]?.color || '#7fffd4';
  const bg = document.createElement('div');
  bg.className = 'battle-bg';
  bg.innerHTML = `<div class="battle">
    <div class="battle-head"><b data-title></b><span class="dim" data-count></span></div>
    <canvas width="${W}" height="${H}"></canvas>
    <div class="battle-roster"><div data-left></div><div data-right></div></div>
    <div class="row battle-foot"><span class="dim" data-result></span>
      <button data-replay>Replay</button><button data-skip>Skip</button><button class="primary" data-cancel>Cancel</button></div>
  </div>`;
  document.body.appendChild(bg);
  const cv = bg.querySelector('canvas'), x = cv.getContext('2d');
  x.imageSmoothingEnabled = false;
  let idx = 0, model, start, sheetsById, bgImg, raf = 0, played, autoNext = 0, finish;
  const done = new Promise((res) => (finish = res));

  async function load(i) {
    const rec = recs[i];
    model = build(rec, me);
    sheetsById = new Map();
    await Promise.all([...model.fighters.values()].map(async (f) => {
      const key = sheetKey(f.type), sh = await loadSheet(key);
      sheetsById.set(f.id, { ...sh, attack: manifest[key]?.attack || 'gun' });
    }));
    bgImg = backdrop(rec.d);
    bg.querySelector('[data-title]').textContent = `Street fight: ${districtName(rec.d)}`;
    bg.querySelector('[data-count]').textContent = recs.length > 1 ? `${i + 1} / ${recs.length}` : '';
    const fs = [...model.fighters.values()];
    bg.querySelector('[data-left]').innerHTML = fs.filter((f) => f.side === 0).map((f) => nameOf(f, players)).join('<br>');
    bg.querySelector('[data-right]').innerHTML = fs.filter((f) => f.side === 1).map((f) => nameOf(f, players)).join('<br>');
    bg.querySelector('[data-skip]').textContent = i < recs.length - 1 ? 'Next fight' : 'Skip';
    restart();
  }
  function restart() {
    bg.querySelector('[data-result]').textContent = '';
    clearTimeout(autoNext);
    start = performance.now(); played = new Set();
    cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
  }
  function sounds(t) {
    for (const [k, ex] of model.exchanges.entries()) {
      if (t >= ex.start + 420 && !played.has(`a${k}`)) {
        played.add(`a${k}`);
        const kinds = new Set(ex.strikes.map((s) => sheetsById.get(s.a)?.attack || 'gun'));
        for (const kind of kinds) sfx[SOUND[kind]]?.();
      }
    }
    if (t >= model.fightEnd && !played.has('fall') && [...model.fighters.values()].some((f) => f.dies)) { played.add('fall'); sfx.fall(); }
  }
  function frame(now) {
    const t = Math.min(now - start, model.total);
    sounds(t);
    // brief shake on heavy hits
    let sx = 0;
    for (const ex of model.exchanges) for (const s of ex.strikes) { const r = t - ex.start - IMPACT; if (s.dmg >= 4 && r >= 0 && r < 140) sx = ((r / 20) | 0) % 2 ? 2 : -2; }
    x.setTransform(1, 0, 0, 1, sx, 0);
    x.drawImage(bgImg, 0, 0);
    const fs = [...model.fighters.values()].sort((a, b) => a.y - b.y);
    const fade = clamp(t / INTRO);
    for (const f of fs) { const p = pose(model, f, t); p.alpha *= fade; drawFighter(x, f, p, sheetsById.get(f.id)); }
    for (const f of fs) { const p = pose(model, f, t); drawPips(x, f, p, hpAt(model, f, t), p.alpha * fade); }
    drawEffects(x, model, t, sheetsById);
    rain(x, now);
    if (t >= model.total) {
      if (!bg.querySelector('[data-result]').textContent) {
        const dead = [...model.fighters.values()].filter((f) => f.dies);
        bg.querySelector('[data-result]').innerHTML = dead.length ? `Wiped out: ${dead.map((f) => nameOf(f, players)).join(', ')}` : 'Everyone walked away.';
        if (idx < recs.length - 1) autoNext = setTimeout(() => load(++idx), 1600);
      }
    }
    raf = requestAnimationFrame(frame);
  }
  function close() {
    cancelAnimationFrame(raf); clearTimeout(autoNext);
    document.removeEventListener('keydown', onKey);
    bg.remove(); finish();
  }
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey);
  bg.querySelector('[data-cancel]').onclick = close;
  bg.querySelector('[data-replay]').onclick = restart;
  bg.querySelector('[data-skip]').onclick = () => (idx < recs.length - 1 ? load(++idx) : close());
  await load(0);
  return done;
}

// A made-up fight with the pilot sprites, for #battle-demo.
export function demoFight() {
  const players = [{ color: '#4fc3f7' }, { color: '#ef5350' }, { color: '#ffca28' }];
  const C = (id, type, owner, force) => ({ id, type, owner, force });
  const a = C(1, 'prime-runners', 0, 8), b = C(2, 'wiccan-coven', 0, 5), c = C(3, 'road-trolls', 1, 9), d = C(4, 'razorgirl-sisterhood', 1, 6), e = C(5, 'ghoul-sideshow', 2, 3);
  const left = new Map([[1, 8], [2, 5], [3, 9], [4, 6], [5, 3]]);
  const hit = (f, t, dmg, extra = {}) => {
    const before = left.get(t.id), after = Math.max(0, before - dmg); left.set(t.id, after);
    return { from: f.id, to: t.id, dmg, fromType: f.type, fromOwner: f.owner, fromForce: f.force, toType: t.type, toOwner: t.owner, toForce: before, left: after, ...extra };
  };
  const hits = [hit(a, c, 3), hit(c, a, 2, { retaliation: true }), hit(b, d, 4), hit(d, b, 1, { retaliation: true }), hit(a, e, 3), hit(e, a, 0, { retaliation: true }), hit(c, b, 0, { evaded: true })];
  return { players, recs: [{ d: 7, hits }] };
}
