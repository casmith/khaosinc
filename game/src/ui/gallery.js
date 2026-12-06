// Crew gallery (/#crews): every crew with its portrait and battle sprite, and a stage that previews
// its attack and defence animations against an identical twin, with that crew's sounds.
import { CREWS, CREW_BY_ID } from '../engine/data.js';
import { createStage, makeRecord, loadManifest, sheetKey, W, H } from './battle.js';
import { soundsFor, playSound, EVENTS, CREW_SOUNDS } from './crew-sounds.js';
import { sfx } from './art.js';

const PLAYERS = [{ color: '#3ee6c1' }, { color: '#ff5d73' }];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Scenarios: crew 1 is the selected crew (left), crew 2 its twin (right).
const SCENES = {
  preview: { label: '▶ Attack & defend', strikes: [[1, 2, 3], [2, 1, 2]] },
  attack: { label: 'Attack', strikes: [[1, 2, 3]] },
  defend: { label: 'Defend', strikes: [[2, 1, 3]] },
  dodge: { label: 'Dodge', strikes: [[2, 1, 0, { evaded: true }]] },
  shrug: { label: 'No damage', strikes: [[2, 1, 0]] },
  wipe: { label: 'Wiped out', strikes: [[1, 2, 2], [2, 1, 6]] },
};

export async function openGallery(app) {
  const manifest = await loadManifest();
  const own = (id) => !!manifest[id];
  const ui = { sel: CREWS.find((c) => own(c.id))?.id || CREWS[0].id, q: '', ownOnly: false, scene: 'preview' };

  app.innerHTML = `<div class="gallery">
    <div class="gal-top"><a href="./" class="dim">← Khaos, Inc.</a><h1>Crews</h1><span class="dim" data-count></span></div>
    <div class="gal-stage">
      <div class="gal-head"><img class="portrait crew-face crisp" data-face width="120" height="120" alt=""><div><h2 data-name></h2><div class="dim" data-desc></div><div data-tags></div></div></div>
      <canvas width="${W}" height="${H}"></canvas>
      <div class="row gal-scenes">${Object.entries(SCENES).map(([k, s]) => `<button data-scene="${k}" class="${k === 'preview' ? 'primary' : ''}">${s.label}</button>`).join('')}<button data-replay>Replay</button></div>
      <div class="gal-detail"><div><h3>Frames</h3><div class="gal-frames" data-frames></div></div><div><h3>Sounds</h3><div class="gal-sounds" data-sounds></div>
        <div class="dim gal-note">Change these in <code>src/ui/crew-sounds.js</code>: a synth effect name or an audio file in <code>src/ui/sounds/</code>.</div></div></div>
    </div>
    <div class="row gal-tools"><input data-q placeholder="Search crews…"><label><input type="checkbox" data-own> Own sprite only</label></div>
    <div class="gal-grid" data-grid></div>
  </div>`;
  const $ = (q) => app.querySelector(q);
  const stage = await createStage($('canvas'), { players: PLAYERS });

  const sheetInfo = (id) => { const key = sheetKey(id); return { key, ...manifest[key] }; };
  const idleStyle = (id, px) => { const s = sheetInfo(id); return `background-image:url(src/ui/sprites/${s.key}.png);background-size:${s.frames.length * 100}% 100%;width:${px}px;height:${px}px`; };

  function grid() {
    const q = ui.q.toLowerCase();
    const list = CREWS.filter((c) => (!ui.ownOnly || own(c.id)) && (!q || c.name.toLowerCase().includes(q) || c.id.includes(q)));
    $('[data-count]').textContent = `${CREWS.filter((c) => own(c.id)).length} of ${CREWS.length} crews have their own sprite`;
    $('[data-grid]').innerHTML = list.map((c) => `<button class="gal-card ${c.id === ui.sel ? 'sel' : ''}" data-id="${c.id}">
      <div class="gal-idle" style="${idleStyle(c.id, 96)}"></div>
      <img class="portrait crew-face crisp" src="src/ui/portraits/${c.id}.png" width="60" height="60" alt="" loading="lazy">
      <b>${esc(c.name)}</b><span class="gal-tag ${own(c.id) ? '' : 'ph'}">${own(c.id) ? sheetInfo(c.id).attack : 'placeholder'}</span></button>`).join('') || '<div class="dim">No crews match.</div>';
  }

  function detail() {
    const c = CREW_BY_ID[ui.sel], s = sheetInfo(c.id), snd = soundsFor(c.id, s.attack), custom = CREW_SOUNDS[c.id] || {};
    $('[data-face]').src = `src/ui/portraits/${c.id}.png`;
    $('[data-name]').textContent = c.name;
    $('[data-desc]').textContent = c.blurb || '';
    $('[data-tags]').innerHTML = `<span class="gal-tag">${s.attack}</span>${own(c.id) ? '' : '<span class="gal-tag ph">placeholder sprite</span>'}`;
    $('[data-frames]').innerHTML = s.frames.map((f, i) => `<div class="gal-frame"><div style="background-image:url(src/ui/sprites/${s.key}.png);background-size:${s.frames.length * 100}% 100%;background-position:${s.frames.length > 1 ? (i / (s.frames.length - 1)) * 100 : 0}% 0"></div><span class="dim">${f}</span></div>`).join('');
    $('[data-sounds]').innerHTML = EVENTS.map((ev) => {
      const ref = snd[ev], kind = !ref ? 'silent' : typeof sfx[ref] === 'function' ? 'synth' : 'file';
      return `<div class="gal-sound"><span>${ev}</span><code>${ref ? esc(ref) : '—'}</code><span class="dim">${kind}${custom[ev] !== undefined ? ', custom' : ''}</span><button class="small" data-play="${ev}" ${ref ? '' : 'disabled'}>▶</button></div>`;
    }).join('');
  }

  function play(scene = ui.scene) {
    ui.scene = scene;
    app.querySelectorAll('[data-scene]').forEach((b) => b.classList.toggle('primary', b.dataset.scene === scene));
    const crews = [{ id: 1, type: ui.sel, owner: 0, force: 6 }, { id: 2, type: ui.sel, owner: 1, force: 6 }];
    stage.load(makeRecord(ui.sel, crews, SCENES[scene].strikes), 0);
  }

  function select(id, autoplay = true) {
    ui.sel = id;
    detail(); grid();
    if (autoplay) { play('preview'); $('.gal-stage').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    else play(ui.scene);
  }

  $('[data-grid]').addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) select(b.dataset.id); });
  app.querySelectorAll('[data-scene]').forEach((b) => (b.onclick = () => play(b.dataset.scene)));
  $('[data-replay]').onclick = () => stage.restart();
  $('[data-sounds]').addEventListener('click', (e) => { const b = e.target.closest('[data-play]'); if (b) playSound(soundsFor(ui.sel, sheetInfo(ui.sel).attack)[b.dataset.play]); });
  $('[data-q]').oninput = (e) => { ui.q = e.target.value; grid(); };
  $('[data-own]').onchange = (e) => { ui.ownOnly = e.target.checked; grid(); };
  select(ui.sel, false);
}
