import './migrate.js';
import { helpHtml } from './help.js';
import { researchHtml, bindResearch } from './research.js';
import { VENUES, CREW_BY_ID, GEAR_BY_ID, SCENARIOS, TIME_LIMITS, LENGTH_LABELS, DIFF_LABELS, STAT_LABELS, STATS, BOSS_COLORS, BOSS_FACES, AI_FACES } from '../engine/data.js';
import {
  newGame, resolveTurn, ORDERS, availableOrders, setOrder, studyOptions, buyOptions, neighbors, districtName,
  crewsIn, canSee, effective, combatRating, districtSupport, districtTolerance, venueDef, techCap, projectedIncome,
  hire, cancelHire, turnAway, canHireInto, gearPrice, studyCost, score, turnDate, TUNING, coords,
} from '../engine/rules.js';
import { planAI } from '../engine/ai.js';
import { viewFor, collectOrders, applyOrders } from '../engine/view.js';
import { api, Session, playerName, setPlayerName, playerFace, setPlayerFace, seatFor, saveSeat, forgetSeat } from './net.js';
import { cityMap, gearIcon, venueIcon, venueMark, VENUE_MARKS, skyline, sfx, toggleSound, soundOn, DRONE_ICON } from './art.js';
import { watchFights, demoFight } from './battle.js';
import { createSaves, exportFile } from './saves.js';
import { createSync } from './sync.js';
import { account, refreshAccount, accountChip, openAccount, openReset, verifyEmail } from './account.js';
import { wouldEarn } from '../engine/results.js';
import { BY_ID as ACH_BY_ID, TIERS } from '../engine/achievements.js';
import { music, start as startMusic, next as nextTrack, prev as prevTrack, setEnabled as setMusic, setVolume, trackLabel } from './music.js';

// Crew portraits are 120×120 pixel art from tools/crew-portraits/make-crew-portraits.mjs; 60 and 120 keep them crisp.
const crewFace = (type, size = 60) => `<img class="portrait crew-face ${size % 60 === 0 ? 'crisp' : ''}" src="src/ui/portraits/${type}.png" width="${size}" height="${size}" alt="${esc(CREW_BY_ID[type]?.name || '')}" loading="lazy" onerror="this.style.visibility='hidden'">`;
// Boss portraits are 128×128 pixel art from tools/bosses/make-bosses.mjs. Saves from before portraits
// existed have no face: humans get the player portraits in seat order, AI bosses the robots.
const faceOf = (p) => p.face || (p.human ? BOSS_FACES[p.id % BOSS_FACES.length] : AI_FACES[p.id % AI_FACES.length]);
const faceImg = (face, size = 22, cls = '') => `<img class="portrait boss-face ${cls}" src="src/ui/bosses/${face}.png" width="${size}" height="${size}" alt="">`;
const bossFace = (p, size = 28) => faceImg(faceOf(p), size);

const app = document.getElementById('app');
const saves = createSaves(localStorage);
const sync = createSync(saves, api, localStorage);
// `game` is always the current seat's *view*: local hotseat and multiplayer render the same way.
let game = null;
let local = null;   // full engine state in local/hotseat mode
let net = null;     // { session, meta, chat, unread, sentDraft } in multiplayer mode
let screen = 'setup'; // setup | lobby | waiting | paused | game
let ui = { sel: null, me: 0, modal: null, expanded: {}, tab: 'sector' };
let setup = { scenario: 'wealth', timeLimit: 52, difficulty: 1, humans: 1, pickFor: 0 };
// Hotseat bosses (name + portrait for up to four humans), remembered between games.
const BOSSES_KEY = 'khaos-bosses';
// Venue search: the venue types picked in the Find tab are marked on every sector that has one.
const FIND_KEY = 'khaos-find';
const finding = new Set((() => { try { return JSON.parse(localStorage.getItem(FIND_KEY)) || []; } catch { return []; } })());
const saveFind = () => localStorage.setItem(FIND_KEY, JSON.stringify([...finding]));
const bosses = (() => {
  let saved = []; try { saved = JSON.parse(localStorage.getItem(BOSSES_KEY)) || []; } catch {}
  return [0, 1, 2, 3].map((i) => ({ name: saved[i]?.name ?? '', face: BOSS_FACES.includes(saved[i]?.face) ? saved[i].face : BOSS_FACES[i] }));
})();
const saveBosses = () => localStorage.setItem(BOSSES_KEY, JSON.stringify(bosses));
const bossName = (i) => bosses[i].name.trim() || (i === 0 ? 'You' : `Player ${i + 1}`);

function renderBossPicker() {
  const n = setup.humans, cur = Math.min(setup.pickFor, n - 1);
  const owner = (f) => bosses.slice(0, n).findIndex((b) => b.face === f);
  return h`<h3>${n > 1 ? 'Bosses' : 'Your boss'}</h3>
    <div class="bosspick">
      <div class="bossslots">${bosses.slice(0, n).map((b, i) => h`
        <div class="bslot ${i === cur ? 'on' : ''}" data-bslot="${i}">
          ${faceImg(b.face, 96)}
          <input data-bname="${i}" maxlength="20" value="${esc(b.name)}" placeholder="${i === 0 ? 'Your name' : `Player ${i + 1}`}">
        </div>`).join('')}</div>
      <div class="facegrid">${BOSS_FACES.map((f) => { const o = owner(f); return h`
        <button class="face ${o === cur ? 'on' : ''} ${o >= 0 && o !== cur ? 'taken' : ''}" data-face="${f}" title="${o >= 0 && o !== cur ? `Taken by ${esc(bossName(o))}; click to swap` : 'Pick this portrait'}">
          ${faceImg(f, 64)}${o >= 0 && n > 1 ? `<span class="who">${o + 1}</span>` : ''}</button>`; }).join('')}</div>
    </div>`;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const h = (strings, ...vals) => strings.reduce((a, s, i) => a + s + (i < vals.length ? vals[i] : ''), '');
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);

// ---------------- setup screen ----------------
function renderSetup() {
  const saved = saves.list();
  app.innerHTML = h`
  <div class="setup">
    <div class="acctslot">${accountChip()}</div>
    <div class="hero">${skyline()}<img class="logo-img" src="src/ui/logo.png" width="384" height="96" alt="Khaos, Inc."></div>
    <div class="tagline">2071. The sea took the lower city and the law went with it. Six bosses want what's left.</div>
    <h3>Scenario</h3>
    <div class="choices">${Object.entries(SCENARIOS).map(([k, s]) => h`
      <button class="choice ${setup.scenario === k ? 'on' : ''}" data-scn="${k}"><b>${s.name}</b><small>${s.blurb}</small></button>`).join('')}
    </div>
    <div class="row" style="margin-bottom:16px">
      <h3 style="margin:0">Length</h3>
      ${TIME_LIMITS.map((t) => h`<button class="${setup.timeLimit === t ? 'primary' : ''}" data-tl="${t}" ${SCENARIOS[setup.scenario].timed ? '' : 'disabled'}>${t === 26 ? '6 months' : t === 52 ? '1 year' : t === 104 ? '2 years' : '4 years'}</button>`).join('')}
    </div>
    <div class="row" style="margin-bottom:16px">
      <h3 style="margin:0">Rivals</h3>
      ${['Pushover', 'Hustler', 'Kingpin', 'Psychopath'].map((n, i) => h`<button class="${setup.difficulty === i ? 'primary' : ''}" data-diff="${i}">${n}</button>`).join('')}
    </div>
    <div class="row" style="margin-bottom:16px">
      <h3 style="margin:0">Human players (hotseat)</h3>
      ${[1, 2, 3, 4].map((n) => h`<button class="${setup.humans === n ? 'primary' : ''}" data-hum="${n}">${n}</button>`).join('')}
    </div>
    ${renderBossPicker()}
    <div class="row">
      <button class="primary" id="start">Take the city</button>
      <button id="mp">Multiplayer</button>
      ${saved.length ? h`<button id="continue" title="${esc(saveTitle(saved[0]))}">Continue</button><button id="saves">Saved games (${saved.length})</button>` : ''}
      <span class="spacer"></span>
      <a class="button" href="players" title="Leaderboard and every player's profile">Players</a>
      <a class="button" href="stats" title="Games being played">Stats</a>
      <button id="howto">Help</button>
    </div>
  </div>`;
  app.querySelectorAll('[data-scn]').forEach((b) => (b.onclick = () => { setup.scenario = b.dataset.scn; renderSetup(); }));
  app.querySelectorAll('[data-tl]').forEach((b) => (b.onclick = () => { setup.timeLimit = +b.dataset.tl; renderSetup(); }));
  app.querySelectorAll('[data-diff]').forEach((b) => (b.onclick = () => { setup.difficulty = +b.dataset.diff; renderSetup(); }));
  app.querySelectorAll('[data-hum]').forEach((b) => (b.onclick = () => { setup.humans = +b.dataset.hum; setup.pickFor = Math.min(setup.pickFor, setup.humans - 1); renderSetup(); }));
  app.querySelectorAll('[data-bslot]').forEach((el) => el.addEventListener('click', (e) => { if (e.target.tagName === 'INPUT') return; setup.pickFor = +el.dataset.bslot; renderSetup(); }));
  app.querySelectorAll('[data-bname]').forEach((el) => {
    el.oninput = () => { bosses[+el.dataset.bname].name = el.value; saveBosses(); };
    el.onfocus = () => { if (setup.pickFor !== +el.dataset.bname) { setup.pickFor = +el.dataset.bname; app.querySelectorAll('[data-bslot]').forEach((s) => s.classList.toggle('on', +s.dataset.bslot === setup.pickFor)); } };
  });
  app.querySelectorAll('[data-face]').forEach((b) => (b.onclick = () => {
    const i = Math.min(setup.pickFor, setup.humans - 1), f = b.dataset.face;
    const other = bosses.slice(0, setup.humans).findIndex((x, j) => j !== i && x.face === f);
    if (other >= 0) bosses[other].face = bosses[i].face;   // swap with whoever had it
    bosses[i].face = f;
    saveBosses(); sfx.click?.(); renderSetup();
  }));
  app.querySelector('#start').onclick = () => {
    startMusic();
    const humans = bosses.slice(0, setup.humans);
    local = newGame({ ...setup, names: humans.map((b, i) => bossName(i)), faces: humans.map((b) => b.face), seed: (Math.random() * 2 ** 31) | 0, record: true });
    countPlay('start', local);
    recordNote = ''; claimOffer = null;
    ui = { sel: local.players[0].home, me: 0, modal: null, expanded: {}, tab: 'sector' };
    showLocal(0);
    render();
  };
  app.querySelector('#mp').onclick = () => { startMusic(); openLobby(); };
  app.querySelector('#continue')?.addEventListener('click', () => continueSave(saved[0].id));
  app.querySelector('#saves')?.addEventListener('click', () => renderSaves());
  app.querySelector('#howto').onclick = () => { ui.modal = 'help'; renderModal(); };
  bindAccountChip();
}

// ---------------- account ----------------
const accountOpts = () => ({
  toast,
  clearLocalSaves: () => { for (const sv of saves.list()) saves.remove(sv.id); },
  // Games that only exist on the server can't be opened once signed out; after a deletion every
  // save left here becomes browser-only.
  onSignedOut: ({ deleted }) => saves.dropRemote({ unlink: deleted }),
  // Re-draw whatever screen shows the account (title, lobby, saved games), and offer to move this
  // browser's saves into the account that just signed in.
  onChange: () => {
    if (screen === 'setup') renderSetup(); else if (screen === 'lobby') { render(); refreshLobby(); } else if (screen === 'saves') renderSaves(false);
    // Just signed in: bring in the account's games, then offer to move this browser's.
    if (account.signedIn) syncSaves().then(() => { if (screen === 'setup') renderSetup(); maybeOfferMoves(); });
  },
});
function bindAccountChip() {
  app.querySelector('#acctchip')?.addEventListener('click', () => openAccount(accountOpts()));
}

// Multiplayer seats show "Boss name (username)" so players can tell who is who; a claimed seat
// without an account shows "(guest)". AI seats, and local games, show the boss name alone.
function seatUser(id) {
  const st = net?.meta?.seats?.[id];
  if (!st || st.type !== 'human') return null;
  return st.username || (st.claimed ? 'guest' : null);
}
// Usernames link to public profiles (in a new tab, so a live game isn't left behind).
const userTag = (u) => (!u ? '' : u === 'guest' ? ' <span class="uname">(guest)</span>'
  : ` <span class="uname">(<a class="uname" href="u/${encodeURIComponent(u)}" target="_blank" rel="noopener">${esc(u)}</a>)</span>`);
const bossLabel = (p) => esc(p.name) + userTag(seatUser(p.id));
const bossText = (p) => { const u = seatUser(p.id); return u ? `${p.name} (${u})` : p.name; };

// ---------------- saved games ----------------
// Writes the local game to its slot. A full browser storage is reported, never swallowed.
// A game started while signed in belongs to the account and is uploaded after every save.
function saveLocal() {
  let entry;
  try { entry = saves.save(local, { acct: account.signedIn ? account.id : null }); } catch (e) {
    console.error(e);
    toast(e?.name === 'QuotaExceededError' ? "Couldn't save: this browser's storage is full. Delete some old saved games." : "Couldn't save the game.", 'bad');
    return false;
  }
  const pushed = account.signedIn && entry.acct === account.id ? pushSave(entry.id) : null;
  if (local.over) { noteSoloRecord(entry, pushed); countPlay('finish', local); }
  return true;
}

async function pushSave(id) {
  const r = await sync.push(id, account.id);
  if (r === 'conflict') toast(`This game is further along on another browser (${saveWeek(saves.entry(id)).toLowerCase()}). Open it from Saved games to carry on from there.`, 'bad');
  else if (r === 'deleted') { saves.setFlags(id, { acct: null, synced: false, localOnly: true }); toast('This game was deleted from your account on another browser. It is now saved only on this browser.', 'bad'); }
  else if (r === 'limit') toast('Your account is full (100 saved games), so this one is saved only on this browser.', 'bad');
  return r;
}

// Browser games are counted anonymously for the server's statistics: only the settings and the
// seed (so reloading a game doesn't count it twice) are sent, never the player key or account.
function countPlay(kind, g) {
  const st = g?.setup;
  if (!st || !account.reachable) return;
  fetch('api/plays', { method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
    body: JSON.stringify({ kind, mode: st.humans > 1 ? 'hotseat' : 'solo', seed: st.seed, scenario: st.scenario, timeLimit: st.timeLimit, difficulty: st.difficulty, weeks: kind === 'finish' ? g.turn - 1 : undefined }) }).catch(() => {});
}

// ---------------- finished games on the profile ----------------
// A line on the final report saying whether the game went on the player's profile. Solo games
// count once the server has replayed them, which takes a moment after the upload.
let recordNote = '';
// A guest's finished game: what it would have earned, and a way to sign up and keep it.
// { kind: 'solo', id: save id } | { kind: 'multi' }, plus earned: [{ id, tier }]
let claimOffer = null;
function setRecordNote(text, offer = null) {
  recordNote = text;
  claimOffer = offer;
  const el = document.querySelector('.recordbox');
  if (el) el.innerHTML = recordHtml();
}
const achName = (a) => ACH_BY_ID[a.id].name + (a.tier ? ` (${TIERS[a.tier - 1]})` : '');
function recordHtml() {
  const note = recordNote || (net ? multiRecordNote() : '');
  if (!claimOffer) return h`<p class="dim recordnote">${esc(note)}</p>`;
  const list = claimOffer.earned;
  return h`<div class="claim">
    <p class="recordnote" style="margin:0 0 8px">${list.length
      ? `This game would have earned ${list.length === 1 ? 'an achievement' : `${list.length} achievements`}: <b>${esc(list.map(achName).join(', '))}</b>.`
      : 'Played as a guest, so this game isn\'t on a profile.'}</p>
    <div class="row"><button class="primary small" data-claim="create">Create an account to keep it</button><button class="linkish" data-claim="signin">or sign in</button></div>
  </div>`;
}
document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-claim]'); if (b && claimOffer) claimGame(b.dataset.claim); });

// Sign up (or in) from the final report: this game goes into the account straight away (clicking
// the button is the player's say-so for this one game), then gets the usual note.
function claimGame(tab) {
  const offer = claimOffer;
  openAccount({
    ...accountOpts(), tab,
    intro: offer.earned.length ? 'Create an account to keep this game on your profile, with what it earned.' : 'Create an account to keep this game on your profile.',
    onSignedIn: async () => {
      if (offer.kind === 'multi') return noteMultiRecord(true);
      const entry = saves.entry(offer.id);
      if (!entry) return setRecordNote('This game is no longer saved on this browser.');
      await noteSoloRecord(entry, pushSave(offer.id));
    },
  });
}
async function noteSoloRecord(entry, pushed) {
  if (local.setup?.humans > 1) return setRecordNote("Hotseat games don't count toward profiles.");
  if (!local.orderLog) return setRecordNote('This game was started before games were recorded for profiles.');
  if (!account.signedIn) {
    let earned = [];
    try { earned = wouldEarn(local, firstLocalHuman()); } catch (e) { console.error(e); }
    return setRecordNote('', { kind: 'solo', id: entry.id, earned });
  }
  if (!pushed || entry.localOnly) return setRecordNote("This game is kept on this browser only, so it isn't on your profile.");
  setRecordNote('Checking the game for your profile…');
  if ((await pushed) !== 'ok') return setRecordNote("Couldn't upload the game yet; it goes on your profile once it reaches your account.");
  for (let i = 0; i < 12; i++) {
    let r;
    try { r = await api('GET', `results/solo/${encodeURIComponent(entry.id)}`); } catch { break; }
    if (r.status === 'recorded') return setRecordNote(addedNote(r.achievements));
    if (r.status === 'duplicate') return setRecordNote('This game is already on your profile.');
    if (r.status === 'rejected') return setRecordNote(r.message || "This game couldn't be checked, so it isn't on your profile.");
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  setRecordNote('Still checking; it will appear on your profile shortly.');
}
const addedNote = (list) => (list?.length ? `Added to your profile. New achievement${list.length === 1 ? '' : 's'}: ${list.map((a) => a.name).join(', ')}.` : 'Added to your profile.');
function multiRecordNote() {
  if (net?.meta?.settings?.imported) return "Imported games don't count toward profiles.";
  return seatUser(ui.me) ? 'Added to your profile.' : "Played as a guest, so this game isn't on a profile.";
}
// When a multiplayer game ends: what the result earned (the server recorded it as the turn resolved).
// claimed: the guest just signed in from the report, and the server is moving the seat across.
async function noteMultiRecord(claimed = false) {
  const meta = net?.meta;
  if (!claimed && !account.signedIn && seatUser(ui.me) === 'guest' && !meta?.settings?.imported) {
    // what a brand-new account would get from this game; other people's seats only need to say human or not
    const accounts = (meta.seats || []).map((st, i) => (i === ui.me ? 'me' : st.type === 'human' && st.claimed ? `seat${i}` : null));
    let earned = [];
    try { earned = wouldEarn(game, ui.me, 'multi', accounts); } catch (e) { console.error(e); }
    return setRecordNote('', { kind: 'multi', earned });
  }
  setRecordNote(claimed ? 'Adding this game to your profile…' : multiRecordNote());
  if (!meta?.id || !account.signedIn || (!claimed && !seatUser(ui.me)) || meta.settings?.imported) return;
  for (let i = 0; i < (claimed ? 6 : 1); i++) {
    try { const r = await api('GET', `results/mp/${encodeURIComponent(meta.id)}`); if (r.status === 'recorded') return setRecordNote(addedNote(r.achievements)); } catch {}
    if (claimed) await new Promise((ok) => setTimeout(ok, 1000));
  }
  if (claimed) setRecordNote("Couldn't add this game to your profile.");
}

// A game whose newest copy is on the server is downloaded first.
async function ensureLocal(id) {
  const e = saves.entry(id);
  if (!e?.remote) return true;
  if (!account.signedIn || e.acct !== account.id) { toast('Sign in to the account this game belongs to, to open it.', 'bad'); return false; }
  try { await sync.download(id, account.id); return true; } catch (err) { toast(`Couldn't fetch that game: ${err.message}`, 'bad'); return false; }
}

async function continueSave(id) {
  if (!(await ensureLocal(id))) return renderSaves();
  let g;
  try { g = saves.load(id); } catch (e) { console.error(e); }
  if (!g) { toast("That saved game couldn't be opened.", 'bad'); return renderSaves(); }
  startMusic();
  local = g;
  recordNote = ''; claimOffer = null;
  const first = firstLocalHuman();
  ui = { sel: local.players[first].home, me: first, modal: null, expanded: {}, tab: 'sector' };
  showLocal(first); render();
}

const ago = (t) => {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  const [n, u] = s < 3600 ? [s / 60, 'minute'] : s < 86400 ? [s / 3600, 'hour'] : s < 86400 * 30 ? [s / 86400, 'day'] : [0, ''];
  if (!u) return new Date(t).toLocaleDateString();
  const k = Math.floor(n);
  return `${k} ${u}${k === 1 ? '' : 's'} ago`;
};
const saveWeek = (sv) => (SCENARIOS[sv.scenario]?.timed ? `Week ${Math.min(sv.week, sv.timeLimit)} of ${sv.timeLimit}` : `Week ${sv.week}`);
const saveNames = (sv) => { const n = sv.humans.map((x) => x.name); return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0] || ''; };
const saveTitle = (sv) => `${SCENARIOS[sv.scenario]?.name || sv.scenario}, ${saveWeek(sv).toLowerCase()}, ${saveNames(sv)}`;
function saveStatus(sv) {
  if (!sv.over) return '<span class="good">In progress</span>';
  if (!sv.winner) return '<span class="dim">Over · nobody won</span>';
  if (!sv.winner.human) return '<span class="bad">Lost</span>';
  return `<span class="warn">${sv.humans.length > 1 ? `${esc(sv.winner.name)} won` : 'Won'}</span>`;
}

function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Shown under a card: where this save lives.
function saveWhere(sv) {
  if (!account.signedIn) return sv.acct ? '' : ' · only on this browser';
  if (sv.acct !== account.id || sv.localOnly) return ' · only on this browser';
  if (sv.remote) return ' · in your account';
  return sv.synced ? '' : ' · not uploaded yet';
}

let savesSyncing = false;
async function syncSaves() {
  if (!account.signedIn || savesSyncing) return;
  savesSyncing = true;
  try {
    const r = await sync.pull(account.id);
    if (r.updated) toast(`${r.updated} game${r.updated === 1 ? ' was' : 's were'} played further on another browser.`);
  } catch (e) { console.warn('save sync failed', e); }
  savesSyncing = false;
  if (screen === 'saves') renderSaves(false);
}

function renderSaves(pull = true) {
  screen = 'saves';
  if (pull && account.signedIn) syncSaves();
  const list = saves.list();
  const mine = (sv) => account.signedIn && sv.acct === account.id && !sv.localOnly;
  app.innerHTML = h`
  <div class="setup">
    <div class="row" style="margin-bottom:14px"><h2 style="margin:0">Saved games</h2><span class="spacer"></span><button id="back">← Title</button></div>
    ${list.length ? h`<div class="savelist">${list.map((sv) => h`
      <div class="savecard" data-sid="${esc(sv.id)}">
        <div class="savefaces">${sv.humans.map((x) => `<span class="${x.alive === false ? 'dead' : ''}" title="${esc(x.name)}">${faceImg(BOSS_FACES.includes(x.face) ? x.face : BOSS_FACES[0], 48)}</span>`).join('')}</div>
        <div class="saveinfo">
          <b>${esc(saveNames(sv))}</b>
          <div>${esc(SCENARIOS[sv.scenario]?.name || sv.scenario)} · ${saveWeek(sv)} · ${DIFF_LABELS[sv.difficulty] || ''} rivals</div>
          <div class="dim">${saveStatus(sv)} · last played ${ago(sv.updatedAt)}${saveWhere(sv)}</div>
        </div>
        <div class="saveacts">
          <button class="primary" data-cont>Continue</button>
          <button data-export>Export</button>
          <button data-delete>Delete</button>
          ${account.signedIn ? (mine(sv) ? (sv.remote ? '' : '<button class="small" data-unlink title="Remove it from your account; it stays here">Keep on this browser only</button>') : '<button class="small" data-move>Move to account</button>') : ''}
        </div>
      </div>`).join('')}</div>` : '<p class="dim">No saved games yet. Every week you play is saved automatically.</p>'}
    <div class="row" style="margin-top:16px">
      <label class="button">Import a save file <input type="file" id="importsave" accept=".json,application/json" hidden></label>
      <span class="dim">${account.signedIn ? `Games you start while signed in are kept in your account too, so you can continue them on any browser.${savesSyncing ? ' Syncing…' : ''}` : 'Single-player and hotseat games are saved in this browser. Sign in to keep them in your account.'}</span>
    </div>
  </div>`;
  app.querySelector('#back').onclick = () => { screen = 'setup'; renderSetup(); };
  app.querySelectorAll('.savecard').forEach((el) => {
    const id = el.dataset.sid;
    el.querySelector('[data-cont]').onclick = () => continueSave(id);
    el.querySelector('[data-delete]').onclick = () => { ui.modal = { deleteSave: id }; renderModal(); };
    el.querySelector('[data-export]').onclick = async () => {
      if (!(await ensureLocal(id))) return;
      const g = saves.load(id);
      if (!g) return toast("That saved game couldn't be opened.", 'bad');
      download(`khaos-inc-${g.scenario}-week${g.turn}.json`, exportFile(g));
      if (screen === 'saves') renderSaves(false);
    };
    el.querySelector('[data-unlink]')?.addEventListener('click', () => { ui.modal = { unlinkSave: id }; renderModal(); });
    el.querySelector('[data-move]')?.addEventListener('click', async () => {
      const r = await sync.moveOne(id, account.id);
      toast(r === 'ok' ? 'Moved into your account.' : r === 'limit' ? 'Your account is full (100 saved games). Delete some old ones first.' : r === 'conflict' ? 'Your account has a newer copy of this game; that one is kept.' : "Couldn't move it right now; try again later.", r === 'ok' ? '' : 'bad');
      renderSaves(false);
    });
  });
  app.querySelector('#importsave').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try { saves.importFile(JSON.parse(await f.text())); toast('Imported.'); } catch (err) {
      toast(err?.name === 'QuotaExceededError' ? "Couldn't import: this browser's storage is full." : err.message || "Couldn't import that file.", 'bad');
    }
    renderSaves();
  };
}

const firstLocalHuman = () => Math.max(0, local.players.findIndex((p) => p.human && p.alive));
function showLocal(seat) { net = null; screen = 'game'; ui.me = seat; game = viewFor(local, seat); }
const locked = () => !!net && (!!net.meta?.seats[ui.me]?.done || net.meta?.status !== 'playing' || !game?.players[ui.me]?.alive);

// ---------------- main screen ----------------
function render() {
  if (screen === 'lobby') return renderLobby();
  if (screen === 'waiting') return renderWaiting();
  if (screen === 'paused') return renderPaused();
  if (!game) return renderSetup();
  const me = game.players[ui.me];
  const inc = projectedIncome(game, ui.me);
  const scn = SCENARIOS[game.scenario];
  const left = scn.timed ? Math.max(0, game.timeLimit - game.turn + 1) : null;
  app.innerHTML = h`
  <div class="game">
    <div class="topbar">
      <img class="logo-img" src="src/ui/logo-small.png" width="192" height="48" alt="Khaos, Inc.">
      <div class="stat"><small>${esc(scn.name)}</small><b>${turnDate(game.turn)}${left !== null ? ` <span class="dim">· ${left} left</span>` : ''}</b></div>
      <div class="stat"><small>Cash</small><b class="${me.cash < 0 ? 'bad' : ''}">$${me.cash}</b></div>
      <div class="stat"><small>Next turn</small><b class="${inc.net >= 0 ? 'good' : 'bad'}">${signed(inc.net)}</b></div>
      <div class="stat"><small>Score</small><b>${score(game, ui.me)}</b></div>
      <div class="bosses">${bossBar()}</div>
      <span class="spacer"></span>
      ${net ? `<span id="timer" class="timer"></span><button id="comlink" class="small ${net.unread ? 'blink' : ''}" title="Comlink">✉${net.unread ? ` ${net.unread}` : ''}</button>` : ''}
      ${musicControls('top')}<button id="sound" class="small" title="Sound effects">${soundOn ? '🔊' : '🔇'}</button><button id="research" class="small" title="Every piece of gear: what it does, what it costs, and who can research or buy it">Research</button><button id="help" class="small" title="How the game works, every stat, and notes for Chaos Overlords players">Help</button><button id="menu" class="small">Menu</button>
      <span id="endwrap">${endButton(me)}</span>
    </div>
    <div class="mapwrap"><div class="map" style="background-image:url(${cityMap(game.districts)})">${game.districts.map(renderTile).join('')}</div></div>
    <div class="side">
      ${renderTabs()}
      ${ui.tab === 'hire' ? renderHire() : ui.tab === 'find' ? renderFind() : renderDistrict()}
    </div>
  </div>`;
  bind();
  if (locked()) app.querySelectorAll('.side select, .side input, .side button:not([data-expand])').forEach((el) => { el.disabled = true; });
  if (net) { tickTimer(); scheduleDraft(); }
  renderModal();
}

function bossBar() {
  return game.players.map((p) => h`
        <div class="boss ${p.id === ui.me ? 'me' : ''} ${p.alive ? '' : 'dead'}" style="color:${p.color}" title="${esc(bossText(p))} · rank ${p.rank}${net ? seatTitle(p.id) : ''} · double-click for rankings over time">
          ${bossFace(p, 56)}<span class="bname">${esc(p.name)}</span><span class="rank">#${p.rank}</span>${net ? seatLight(p.id) : ''}
        </div>`).join('');
}

function endButton(me) {
  if (game.over) return `<button class="primary" id="newgame">${net ? 'Back to lobby' : 'New game'}</button>`;
  if (net) {
    if (!me.alive) return '<button class="primary" disabled>Eliminated</button>';
    if (net.meta?.seats[ui.me]?.done) {
      const waiting = net.meta.seats.filter((s) => s.type === 'human' && !s.caretaker && s.alive && !s.done).length;
      return `<button class="primary" disabled>Waiting for ${waiting}…</button>`;
    }
    return '<button class="primary" id="end">Done</button>';
  }
  return `<button class="primary" id="end">End turn${local.players.filter((p) => p.human && p.alive).length > 1 ? ` (${esc(me.name)})` : ''}</button>`;
}

const homeOf = (d) => game.players.find((p) => p.home === d);

// The district's venues in a fixed row along the bottom of its tile, as in the original: lit when the
// venue works for its district's owner (you only learn that for your own districts), dim otherwise.
// The safehouse is a flag in its boss's colour.
function venueRow(d) {
  return d.venues.slice().sort((a, b) => (b.type === 'hq') - (a.type === 'hq')).map((v) => {
    const def = venueDef(v), hq = v.type === 'hq', boss = hq && homeOf(d.id);
    const lit = hq || (v.owned && d.owner !== null);
    const tip = hq ? `Safehouse${boss ? ` of ${esc(bossText(boss))}` : ''}` : `${esc(def.name)}${lit ? (d.owner === ui.me ? ' (yours)' : ' (working)') : ''}`;
    return `<span class="vico ${lit ? 'lit' : ''} ${hq ? 'flag' : ''}" ${boss ? `style="color:${boss.color}"` : ''} title="${tip}">${venueIcon(v.type)}</span>`;
  }).join('');
}

function renderTile(d) {
  const owner = d.owner !== null ? game.players[d.owner] : null;
  const mine = crewsIn(game, d.id, ui.me);
  const foes = game.crews.filter((c) => c.district === d.id && c.owner !== ui.me && canSee(game, ui.me, c));
  const idle = mine.some((c) => !c.order);
  const movers = game.crews.filter((c) => c.owner === ui.me && c.order?.kind === 'move' && c.district === d.id);
  const hiring = game.players[ui.me].hires.filter((x) => x.district === d.id).length;
  const sel = ui.sel !== null && game.districts[ui.sel];
  const isTarget = sel && game.crews.some((c) => c.owner === ui.me && c.district === ui.sel && c.order?.kind === 'move' && c.order.target === d.id);
  // Territory outline: only on edges where the neighbouring sector has a different owner (or the map ends).
  const [x, y] = coords(d.id), N = Math.sqrt(game.districts.length);
  const other = (nx, ny) => nx < 0 || ny < 0 || nx >= N || ny >= N || game.districts[ny * N + nx].owner !== d.owner;
  const edge = (on) => (on ? `3px solid ${owner?.color}` : 'none');
  return h`
  <div class="tile ${ui.sel === d.id ? 'sel' : ''} ${isTarget ? 'target' : ''}" data-d="${d.id}" title="${districtName(d.id)} · tier ${d.tier}">
    ${owner ? `<div class="fill" style="background:${owner.color}"></div><div class="border" style="border-top:${edge(other(x, y - 1))};border-right:${edge(other(x + 1, y))};border-bottom:${edge(other(x, y + 1))};border-left:${edge(other(x - 1, y))}"></div>` : ''}
    ${d.heart && game.scenario === 'heart' ? '<div class="heart"></div>' : ''}
    <span class="name">${districtName(d.id)}</span>
    <span class="tier">${'◆'.repeat(d.tier)}</span>
    ${finding.size ? `<span class="finds">${d.venues.filter((v) => finding.has(v.type)).map((v) => venueMark(v.type, esc(venueDef(v).name))).join('')}</span>` : ''}
    ${movers.length ? `<span class="arrow">${arrowFor(d.id, movers[0].order.target)}</span>` : ''}
    <div class="icons">
      ${mine.length ? `<span class="badge ${idle ? 'idle' : 'mine'}" data-drag-all="${d.id}" title="Drag to move all your crews here">${mine.length}${idle ? '?' : ''}</span>` : ''}
      ${foes.length ? `<span class="badge foe">${foes.length}</span>` : ''}
      ${hiring ? `<span class="badge hiring" title="Hired crews report here next turn">+${hiring}</span>` : ''}
      ${d.cops ? `<span class="badge cops">${DRONE_ICON}${d.cops}</span>` : ''}
    </div>
    <div class="vrow">${venueRow(d)}</div>
  </div>`;
}

function arrowFor(from, to) {
  const [x1, y1] = coords(from), [x2, y2] = coords(to);
  const k = `${Math.sign(x2 - x1)},${Math.sign(y2 - y1)}`;
  return { '1,0': '→', '-1,0': '←', '0,1': '↓', '0,-1': '↑', '1,1': '↘', '-1,-1': '↖', '1,-1': '↗', '-1,1': '↙' }[k] || '';
}

function renderDistrict() {
  if (ui.sel === null) return '<div class="panel dim dhead">Select a district.</div>';
  const d = game.districts[ui.sel];
  const owner = d.owner !== null ? game.players[d.owner] : null;
  const mine = crewsIn(game, d.id, ui.me);
  const foes = game.crews.filter((c) => c.district === d.id && c.owner !== ui.me && canSee(game, ui.me, c));
  return h`
  <div class="panel dhead">
    <div class="row" style="justify-content:space-between;margin-bottom:10px">
      <h2>District ${districtName(d.id)}</h2>
      <span class="row" style="gap:8px"><span style="color:${owner ? owner.color : 'var(--dim)'}">${owner ? bossLabel(owner) : 'Unclaimed'}</span>
        <button class="small" data-sector-pop title="A larger view of this sector: drag your crews onto rivals to strike them, onto a neighbouring sector to move, or onto a venue to lean on it. Double-clicking a sector on the map opens it too.">⤢ Expand</button></span>
    </div>
    <div class="kv">
      <div><small>Tier</small>${d.tier}</div>
      <div><small>Tolerance</small>${districtTolerance(game, d.id)}${d.tolAdj ? ` <span class="dim">(${signed(d.tolAdj)})</span>` : ''}</div>
      <div><small>Support</small>${owner ? districtSupport(game, d.id) : '–'}</div>
      <div><small>Raids (${TUNING.raidWindow + 1}t)</small>${d.raids.length}${d.cops ? ` <span class="warn">· patrol ${d.cops}t</span>` : ''}</div>
    </div>
  </div>
  <div class="panel vcol">
    <h3>Venues</h3>
    ${venueCards(d)}
  </div>
  <div class="dcol">
  <div class="panel">
    <h3>Your crews (${mine.length}/${TUNING.maxCrewsPerDistrict})</h3>
    ${mine.length > 1 ? renderGroupOrder(mine) : ''}
    ${mine.map(renderCrew).join('') || '<div class="dim">None here.</div>'}
    ${foes.length ? h`<h3 style="margin-top:12px">Spotted rivals</h3>${foes.map((c) => renderFoe(c)).join('')}` : ''}
  </div>
  </div>`;
}

// The district's venue cards (sidebar and sector view). Crews dragged from the open sector can be dropped on
// one to lean on it.
function venueCards(d) {
  const showVenues = d.owner === ui.me;
  return `<div class="venues">${d.venues.map((v, vi) => {
      const def = venueDef(v);
      const known = showVenues || v.type === 'hq';
      const fx = [def.cash && `$${signed(def.cash)}`, def.support && `support ${signed(def.support)}`, def.heat && `tol ${signed(def.heat)}`,
        ...Object.entries(def.mods).map(([k, val]) => `${STAT_LABELS[k]} ${signed(val)}`), def.special === 'lab' && 'lab (tech 10)', def.special === 'college' && 'college (tech 8)', def.special === 'workshop' && 'gear -33%'].filter(Boolean).join(' · ');
      const mineV = v.owned && (v.type === 'hq' ? d.owner === ui.me : known && d.owner === ui.me);
      const state = v.type === 'hq' ? (d.owner === ui.me ? 'yours' : 'safehouse') : v.owned && known ? (d.owner === ui.me ? 'yours' : 'taken') : `resist ${v.resist}/${def.resist}`;
      const lean = v.type !== 'hq' && !v.owned && def.resist ? (def.resist - v.resist) / def.resist : 0;
      return h`<div class="venue ${mineV ? 'owned' : ''}" data-v="${vi}">
        <div class="vart">${venueIcon(v.type)}<img src="src/ui/venues/${v.type}.png" alt="" loading="lazy" onerror="this.remove()">
          <span class="vstate ${mineV ? 'good' : ''}">${state}</span>${lean > 0 ? `<span class="vlean" style="width:${Math.round(lean * 100)}%"></span>` : ''}</div>
        <div class="vinfo"><b>${esc(def.name)}</b><div class="fx">${esc(fx) || '&nbsp;'}</div></div>
      </div>`;
    }).join('')}</div>`;
}

function renderGroupOrder(mine) {
  const common = ['hustle', 'claim', 'rest', 'laylow', 'payoff'].filter((k) => mine.every((c) => availableOrders(game, c).includes(k)));
  return h`<div class="row" style="margin-bottom:8px"><span class="dim">All here:</span>
    ${common.map((k) => `<button class="small" data-group="${k}">${ORDERS[k].label}</button>`).join('')}</div>`;
}

function renderCrew(c) {
  const def = CREW_BY_ID[c.type];
  const s = effective(game, c);
  const opts = availableOrders(game, c);
  const o = c.order;
  const open = ui.expanded[c.id];
  return h`
  <div class="crew ${o ? '' : 'noorder'}" data-drag="${c.id}">
    <div class="crewtop">${crewFace(c.type)}<div class="crewmain">
    <div class="head"><b>${esc(def.name)}</b><span class="dim">⚔${combatRating(game, c)} ⛨${s.armor} · upkeep ${def.upkeep} · tech ${techCap(game, c)}/${def.tech}</span></div>
    <div class="force ${c.force < 6 ? 'hurt' : ''}">${Array.from({ length: 10 }, (_, i) => `<i class="${i < c.force ? 'on' : ''}"></i>`).join('')}</div>
    <div class="gear">${['weapon', 'armor', 'gadget'].map((slot) => {
      const g = c.gear[slot] && GEAR_BY_ID[c.gear[slot]];
      return `<span class="${g ? 'has' : ''}" title="${g ? esc(g.blurb) : ''}">${gearIcon(g ? g.type : slot === 'weapon' ? 'weapon' : slot)}${g ? esc(g.name) : slot}</span>`;
    }).join('')}<button class="small" data-expand="${c.id}">${open ? 'less' : 'stats'}</button></div></div></div>
    ${open ? h`<div class="stats">${STATS.map((k) => `<div><small>${STAT_LABELS[k].slice(0, 5)}</small>${s[k]}</div>`).join('')}</div>` : ''}
    <div class="orders">
      <select data-order="${c.id}">
        <option value="">— order —</option>
        ${opts.map((k) => `<option value="${k}" ${o?.kind === k ? 'selected' : ''} title="${esc(ORDERS[k].help)}">${ORDERS[k].label}</option>`).join('')}
      </select>
      ${o ? renderTarget(c) : ''}
      ${o && ORDERS[o.kind].continuous ? `<label class="dim"><input type="checkbox" data-cont="${c.id}" ${o.continuous ? 'checked' : ''}> repeat</label>` : ''}
    </div>
    ${o ? `<div class="help" style="margin-top:4px">${esc(ORDERS[o.kind].help)}</div>` : ''}
  </div>`;
}

function renderTarget(c) {
  const o = c.order;
  const t = ORDERS[o.kind].target;
  const sel = (items, cur) => `<select data-target="${c.id}"><option value="">— pick —</option>${items.map(([v, label]) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>`;
  const pl = game.players[c.owner];
  switch (t) {
    case 'venue': return sel(game.districts[c.district].venues.map((v, i) => [i, v]).filter(([, v]) => !v.owned).map(([i, v]) => [i, `${venueDef(v).name} (${v.resist})`]), o.target);
    case 'gear': {
      const list = o.kind === 'study' ? studyOptions(game, c) : buyOptions(game, c);
      return sel(list.map((g) => [g.id, o.kind === 'study'
        ? `${g.name} · ${pl.study[g.id] ?? studyCost(g)} pts`
        : `${g.name} · $${gearPrice(game, g.id, c.district, c.owner)} · ${Object.entries(g.mods).map(([k, v]) => `${STAT_LABELS[k].slice(0, 4)}${signed(v)}`).join(' ')}`]), o.target);
    }
    case 'crew': return sel(game.crews.filter((e) => e.district === c.district && e.owner !== c.owner && canSee(game, c.owner, e))
      .map((e) => [e.id, `${CREW_BY_ID[e.type].name} (${game.players[e.owner].name}) F${e.force}`]), o.target);
    case 'district': return sel(neighbors(c.district).map((n) => [n, `${districtName(n)}${game.districts[n].owner === ui.me ? ' (yours)' : ''}`]), o.target);
    case 'slot': return sel(Object.entries(c.gear).filter(([, g]) => g).map(([slot, g]) => [slot, `${GEAR_BY_ID[g].name} → $${Math.floor(GEAR_BY_ID[g].price / 2)}`]), o.target);
    case 'handoff': {
      const mates = crewsIn(game, c.district, c.owner).filter((x) => x !== c);
      const cur = o.target?.to ? `${o.target.to}` : '';
      return sel(mates.map((m) => [m.id, `all gear → ${CREW_BY_ID[m.type].name}`]), cur);
    }
    default: return '';
  }
}

function renderFoe(c, pop = false) {
  const def = CREW_BY_ID[c.type];
  const p = game.players[c.owner];
  const by = pop ? game.crews.filter((m) => m.owner === ui.me && m.order?.kind === 'strike' && m.order.target === c.id) : [];
  return h`<div class="crew foe ${by.length ? 'struck' : ''}" ${pop ? `data-foe="${c.id}"` : ''}><div class="crewtop">${crewFace(c.type, pop ? 80 : 60)}<div class="crewmain">
    <div class="head"><b>${esc(def.name)}</b><span style="color:${p.color}">${bossLabel(p)}</span></div>
    <div class="force ${c.force < 6 ? 'hurt' : ''}">${Array.from({ length: 10 }, (_, i) => `<i class="${i < c.force ? 'on' : ''}"></i>`).join('')}</div>
    <div class="gear">${['weapon', 'armor', 'gadget'].map((slot) => `<span class="${c.gear[slot] ? 'has' : ''}">${c.gear[slot] ? esc(GEAR_BY_ID[c.gear[slot]].name) : '—'}</span>`).join('')}</div>
  </div></div>
  ${pop ? h`<div class="strikers">${by.length ? h`<span class="bad">Struck by</span>${by.map((m) => `<span class="striker" title="${esc(CREW_BY_ID[m.type].name)}">${crewFace(m.type, 32)}<button class="small" data-unstrike="${m.id}" title="Cancel this strike">✕</button></span>`).join('')}`
    : '<span class="dim">Drop one of your crews here to strike</span>'}</div>` : ''}
  </div>`;
}

// ---------------- sector view ----------------
// A larger, optional view of one sector in a modal. Your crews on the left with their full orders; the
// rivals spotted here in the middle, each a drop target that orders a Strike on it; on the right a window on
// the city map, the same tiles as the main map cropped to this sector and its neighbours (drop a crew on one to
// move, double-click one to go there), and the venues (drop to lean on).
// The city map cropped to a 3×3 window centred on sector `at`: the main map's own tiles, scaled up so three
// fit across, and shifted so `at` sits in the middle.
function sectorMap(at) {
  const [x, y] = coords(at), N = Math.sqrt(game.districts.length);
  return h`<div class="spmap" style="--n:${N}"><div class="map" style="background-image:url(${cityMap(game.districts)});${spShift(x, y, N)}">${game.districts.map(renderTile).join('')}</div></div>`;
}
const spShift = (x, y, N) => `transform:translate(${(-100 * (x - 1)) / N}%, ${(-100 * (y - 1)) / N}%)`;

function renderSectorPop() {
  const d = game.districts[ui.sel];
  const owner = d.owner !== null ? game.players[d.owner] : null;
  const mine = crewsIn(game, d.id, ui.me);
  const foes = game.crews.filter((c) => c.district === d.id && c.owner !== ui.me && canSee(game, ui.me, c));
  return h`
  <div class="row sphead">
    <h2>District ${districtName(d.id)}</h2>
    <span style="color:${owner ? owner.color : 'var(--dim)'}">${owner ? bossLabel(owner) : 'Unclaimed'}</span>
    <span class="dim">tier ${d.tier} · tolerance ${districtTolerance(game, d.id)}${owner ? ` · support ${districtSupport(game, d.id)}` : ''} · raids ${d.raids.length}${d.cops ? ` · <span class="warn">patrol ${d.cops}t</span>` : ''}</span>
    <span class="spacer"></span>
    <button data-close>Close</button>
  </div>
  <div class="spgrid">
    <section class="spcol" data-scroll="crews">
      <h3>Your crews (${mine.length}/${TUNING.maxCrewsPerDistrict})</h3>
      ${mine.length > 1 ? renderGroupOrder(mine) : ''}
      ${mine.map(renderCrew).join('') || '<div class="dim">None here.</div>'}
    </section>
    <section class="spcol" data-scroll="foes">
      <h3>Spotted rivals (${foes.length})</h3>
      ${foes.length ? h`<div class="help" style="margin-bottom:8px">Drag one of your crews onto a rival to order a strike on it.</div>${foes.map((c) => renderFoe(c, true)).join('')}`
        : '<div class="dim">No rival crews spotted here.</div>'}
    </section>
    <section class="spcol" data-scroll="side">
      <h3>Neighbours</h3>
      <div class="help" style="margin-bottom:8px">Drop a crew on a sector to move there. Double-click one to go there.</div>
      ${sectorMap(d.id)}
      <h3 style="margin-top:14px">Venues</h3>
      ${d.owner === ui.me ? '<div class="help" style="margin-bottom:8px">Drop a crew on a venue to lean on it.</div>' : ''}
      ${venueCards(d)}
    </section>
  </div>`;
}

function renderTabs() {
  const me = game.players[ui.me], n = me.hires.length;
  return h`<div class="tabs">
    <button data-tab="sector" class="${ui.tab === 'sector' ? 'on' : ''}">${ui.sel !== null ? `Sector ${districtName(ui.sel)}` : 'Sector'}</button>
    <button data-tab="hire" class="${ui.tab === 'hire' ? 'on' : ''}">Hire${n ? ' <span class="good">(hiring 1)</span>' : me.fires.length ? ' <span class="dim">(turning 1 away)</span>' : ''}</button>
    <button data-tab="find" class="${ui.tab === 'find' ? 'on' : ''}">Find${finding.size ? ` <span class="good">(${finding.size})</span>` : ''}</button>
  </div>`;
}

// Find: toggle venue types to mark them on the map, like the original's site search. Counts are for
// the whole city; "yours" counts the ones you control.
function renderFind() {
  const count = {}, mine = {};
  for (const d of game.districts) for (const v of d.venues) {
    count[v.type] = (count[v.type] || 0) + 1;
    if (d.owner === ui.me && v.owned) mine[v.type] = (mine[v.type] || 0) + 1;
  }
  const types = [...VENUES].sort((a, b) => a.name.localeCompare(b.name));
  return h`<div class="findpanel">
    <div class="row findtools"><span class="dim">Mark venues on the map. Your picks stay on while you play.</span><span class="spacer"></span>
      <button class="small" data-find-all>All</button><button class="small" data-find-none ${finding.size ? '' : 'disabled'}>None</button></div>
    <div class="findlist">${types.map((v) => `<button class="findbtn ${finding.has(v.id) ? 'on' : ''}" data-find="${v.id}">
      ${venueMark(v.id)}<span class="fname">${esc(v.name)}</span><span class="dim fcount">${count[v.id] || 0}${mine[v.id] ? ` · <span class="good">${mine[v.id]} yours</span>` : ''}</span></button>`).join('')}</div>
    <div class="dim findnote">Every district also shows its venues along the bottom of its square: lit when they work for the district's owner, and a flag in the boss's colour for a safehouse.</div>
  </div>`;
}

// The hire pool: three crews. Drag a card onto a sector you hold or have crews in; it reports there
// next turn. ✕ turns a crew away so a new one is offered next turn. As in the original, that's one
// decision a week: hire one crew or turn one away, not both. Cancel or Undo to change your mind.
function renderHire() {
  const me = game.players[ui.me];
  const canHere = ui.sel !== null && canHireInto(game, ui.me, ui.sel);
  return h`
  <div class="panel hirepanel">
    <div class="row" style="justify-content:space-between;margin-bottom:10px">
      <h3 style="margin:0">For hire</h3>
      <span class="dim" style="font-size:12px">Drag a crew onto a sector you hold or have crews in. One hire or turn-away a week.</span>
    </div>
    <div class="hirecards">${me.hirePool.map((id, slot) => {
      const def = CREW_BY_ID[id];
      const picked = me.hires.find((x) => x.slot === slot);
      const fired = me.fires.includes(slot);
      const afford = def.cost === 0 || me.cash >= def.cost;
      const used = !picked && !fired && (me.hires.length || me.fires.length);   // this week's decision went elsewhere
      const stats = Object.entries(def.base).filter(([, v]) => v !== 0).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]));
      return h`<div class="card ${picked ? 'picked' : ''} ${fired ? 'fired' : ''} ${used ? 'used' : ''}" ${!picked && !fired && !used && afford ? `data-hire-drag="${slot}"` : ''}>
        <div class="hireface">${crewFace(id, 120)}</div><b class="hirename">${esc(def.name)}</b>
        <div class="blurb">${esc(def.blurb)}</div>
        <div class="hirestats">${stats.map(([k, v]) => `<span>${STAT_LABELS[k]}</span><b class="${v < 0 ? 'bad' : ''}">${signed(v)}</b>`).join('')}</div>
        <div class="row"><span class="good">$${def.cost}</span><span>tech ${def.tech}</span><span class="${def.upkeep > 0 ? 'bad' : 'good'}">upkeep ${def.upkeep}</span></div>
        <div class="row">
          ${picked ? `<span class="good">→ ${districtName(picked.district)}</span><button class="small" data-unhire="${slot}">Cancel</button>`
            : fired ? '<span class="dim">Turned away</span>'
            : used ? '<span class="dim">One hire or turn-away a week</span>'
            : !afford ? '<span class="bad">Can\'t afford</span>'
            : `<button class="small" data-hire="${slot}" ${canHere ? '' : 'disabled'} title="Or drag the card onto a sector">${canHere ? `Hire to ${districtName(ui.sel)}` : 'Drag to a sector'}</button>`}
          ${picked || used ? '' : `<button class="small" data-fire="${slot}" title="${fired ? 'Keep this crew on offer' : 'Turn away; a new crew is offered next turn'}">${fired ? 'Undo' : '✕'}</button>`}
        </div>
      </div>`;
    }).join('')}</div>
  </div>`;
}

// ---------------- drag and drop moves ----------------
// Drag a crew card, or the crew badge on a sector (all your crews there), onto a neighbouring sector to
// order a move; or drag a hire card onto a sector you can hire into. Pointer events cover mouse, pen and touch. Mouse and badge drags start once the pointer
// travels a few pixels; touch drags on crew cards need a short press first so the side panel still scrolls.
const drag = { pending: null, active: null, justDropped: false };
let lastTileClick = {};
const DRAG_START = 6, PRESS_MS = 220;

function movable(ids) {
  return ids.map((id) => game.crews.find((c) => c.id === id)).filter((c) => c && c.owner === ui.me && availableOrders(game, c).includes('move'));
}

function dragDown(e, ids, isCard, slot = null) {
  if (e.button > 0 || drag.active) return;
  if (isCard && e.target.closest('select, button, input, label, a')) return;
  const crews = slot === null ? movable(ids) : [];
  if (slot === null && !crews.length) return;
  const p = { crews, slot, x: e.clientX, y: e.clientY, id: e.pointerId, touchCard: isCard && e.pointerType === 'touch', timer: 0 };
  if (p.touchCard) p.timer = setTimeout(() => { if (drag.pending === p) dragStart(p, p.x, p.y); }, PRESS_MS);
  drag.pending = p;
  if (!isCard) e.preventDefault();
}

function dragStart(p, x, y) {
  drag.pending = null;
  const hiring = p.slot !== null;
  const from = hiring ? null : p.crews[0].district;
  const targets = new Set(hiring ? game.districts.map((d) => d.id).filter((d) => canHireInto(game, ui.me, d)) : neighbors(from));
  // Crews dragged from the open sector can also be dropped on one of its venues to lean on it until it turns.
  const sectorOpen = ui.modal === 'sector' || ui.tab === 'sector';
  const vtargets = new Set(!hiring && sectorOpen && ui.sel === from && game.districts[from].owner === ui.me
    && p.crews.every((c) => c.district === from && availableOrders(game, c).includes('leanon'))
    ? game.districts[from].venues.map((v, i) => (v.type !== 'hq' && !v.owned ? i : -1)).filter((i) => i >= 0) : []);
  // In the sector view, rival crews there take a Strike from crews that can strike them.
  const ftargets = new Set(!hiring && ui.modal === 'sector' && ui.sel === from
    && p.crews.every((c) => c.district === from && availableOrders(game, c).includes('strike'))
    ? game.crews.filter((e) => e.district === from && e.owner !== ui.me && canSee(game, ui.me, e)).map((e) => e.id) : []);
  const ghost = document.createElement('div');
  ghost.className = 'drag-ghost';
  ghost.innerHTML = hiring ? crewFace(game.players[ui.me].hirePool[p.slot], 60)
    : `${crewFace(p.crews[0].type, 60)}${p.crews.length > 1 ? `<span class="badge mine">${p.crews.length}</span>` : ''}`;
  document.body.appendChild(ghost);
  drag.active = { ...p, from, targets, vtargets, ftargets, ghost, over: null, overV: null, overF: null };
  document.body.classList.add('dragging');
  document.querySelectorAll('[data-d]').forEach((el) => el.classList.toggle('drop-ok', targets.has(+el.dataset.d)));
  document.querySelectorAll('[data-v]').forEach((el) => el.classList.toggle('drop-ok', vtargets.has(+el.dataset.v)));
  document.querySelectorAll('[data-foe]').forEach((el) => el.classList.toggle('drop-ok', ftargets.has(+el.dataset.foe)));
  if (navigator.vibrate && p.touchCard) navigator.vibrate(15);
  dragMove(x, y);
}

function dragMove(x, y) {
  const a = drag.active;
  a.ghost.style.transform = `translate(${x - 30}px, ${y - 30}px)`;
  const hit = document.elementFromPoint(x, y);
  const el = hit?.closest('[data-d]'), vel = hit?.closest('[data-v]'), fel = hit?.closest('[data-foe]');
  const over = el && a.targets.has(+el.dataset.d) ? +el.dataset.d : null;
  const overV = vel && a.vtargets.has(+vel.dataset.v) ? +vel.dataset.v : null;
  const overF = fel && a.ftargets.has(+fel.dataset.foe) ? +fel.dataset.foe : null;
  if (over !== a.over || overV !== a.overV || overF !== a.overF) {
    document.querySelectorAll('.drop-hover').forEach((t) => t.classList.remove('drop-hover'));
    if (over !== null) el.classList.add('drop-hover');
    if (overV !== null) vel.classList.add('drop-hover');
    if (overF !== null) fel.classList.add('drop-hover');
    a.over = over; a.overV = overV; a.overF = overF;
  }
}

function dragEnd(drop) {
  const a = drag.active;
  drag.active = null;
  a.ghost.remove();
  document.body.classList.remove('dragging');
  document.querySelectorAll('.drop-ok, .drop-hover').forEach((t) => t.classList.remove('drop-ok', 'drop-hover'));
  // the click that follows a drop must not select a sector or toggle a card
  drag.justDropped = true;
  setTimeout(() => { drag.justDropped = false; }, 0);
  if (drop && a.overF !== null) {
    for (const c of a.crews) setOrder(game, c, 'strike', a.overF, false);
    sfx.click(); render(); return;
  }
  if (drop && a.overV !== null) {
    for (const c of a.crews) setOrder(game, c, 'leanon', a.overV, true);
    sfx.click(); render(); return;
  }
  if (!drop || a.over === null) return;
  if (a.slot !== null) hire(game, ui.me, a.slot, a.over);
  else for (const c of a.crews) setOrder(game, c, 'move', a.over, false);
  sfx.click();
  render();
}

window.addEventListener('pointermove', (e) => {
  const p = drag.pending;
  if (p && e.pointerId === p.id) {
    const moved = Math.hypot(e.clientX - p.x, e.clientY - p.y);
    if (p.touchCard) { if (moved > 10) { clearTimeout(p.timer); drag.pending = null; } }   // it's a scroll
    else if (moved > DRAG_START) dragStart(p, e.clientX, e.clientY);
  }
  if (drag.active && e.pointerId === drag.active.id) dragMove(e.clientX, e.clientY);
});
window.addEventListener('pointerup', (e) => {
  if (drag.pending?.id === e.pointerId) { clearTimeout(drag.pending.timer); drag.pending = null; }
  if (drag.active?.id === e.pointerId) dragEnd(true);
});
window.addEventListener('pointercancel', (e) => {
  if (drag.pending?.id === e.pointerId) { clearTimeout(drag.pending.timer); drag.pending = null; }
  if (drag.active?.id === e.pointerId) dragEnd(false);
});
// Once a touch drag is under way, stop the page from scrolling under the finger.
window.addEventListener('touchmove', (e) => { if (drag.active) e.preventDefault(); }, { passive: false });
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (drag.active) dragEnd(false);
  else if (ui.modal === 'sector') { ui.modal = null; renderModal(); }
});

// ---------------- events ----------------
function bind() {
  // A second click on the same sector opens the sector view. (Each click re-renders the map, so the browser's
  // dblclick never reaches the tile that was clicked first.)
  app.querySelectorAll('[data-d]').forEach((el) => (el.onclick = () => {
    if (drag.justDropped) return;
    const d = +el.dataset.d, now = Date.now(), again = lastTileClick.d === d && now - lastTileClick.at < 400;
    lastTileClick = again ? {} : { d, at: now };
    ui.sel = d; ui.tab = 'sector';
    if (again) ui.modal = 'sector';
    render();
  }));
  app.querySelectorAll('[data-tab]').forEach((el) => (el.onclick = () => { ui.tab = el.dataset.tab; render(); }));
  app.querySelectorAll('[data-find]').forEach((el) => (el.onclick = () => { const t = el.dataset.find; finding.has(t) ? finding.delete(t) : finding.add(t); saveFind(); render(); }));
  app.querySelector('[data-find-all]')?.addEventListener('click', () => { VENUES.forEach((v) => finding.add(v.id)); saveFind(); render(); });
  app.querySelector('[data-find-none]')?.addEventListener('click', () => { finding.clear(); saveFind(); render(); });
  if (!locked()) app.querySelectorAll('[data-hire-drag]').forEach((el) => el.addEventListener('pointerdown', (e) => dragDown(e, [], true, +el.dataset.hireDrag)));
  bindCrews(app);
  app.querySelector('[data-sector-pop]')?.addEventListener('click', () => { ui.modal = 'sector'; renderModal(); });
  app.querySelectorAll('[data-hire]').forEach((el) => (el.onclick = () => { hire(game, ui.me, +el.dataset.hire, ui.sel); render(); }));
  app.querySelectorAll('[data-unhire]').forEach((el) => (el.onclick = () => { cancelHire(game, ui.me, +el.dataset.unhire); render(); }));
  app.querySelectorAll('[data-fire]').forEach((el) => (el.onclick = () => { turnAway(game, ui.me, +el.dataset.fire); render(); }));
  const end = app.querySelector('#end');
  if (end) end.onclick = endTurn;
  const ng = app.querySelector('#newgame');
  if (ng) ng.onclick = () => { if (net) leaveToLobby(); else { game = null; local = null; screen = 'setup'; renderSetup(); } };
  const cl = app.querySelector('#comlink');
  if (cl) cl.onclick = () => { ui.modal = 'comlink'; net.unread = 0; render(); };
  bindMusic(app);
  app.querySelector('#sound').onclick = () => { toggleSound(); render(); };
  app.querySelector('#menu').onclick = () => { ui.modal = 'menu'; renderModal(); };
  app.querySelector('#help').onclick = () => { ui.modal = 'help'; renderModal(); };
  app.querySelector('#research').onclick = () => { ui.modal = 'research'; renderModal(); };
  app.querySelectorAll('.bosses .boss').forEach((el, i) => (el.ondblclick = () => { ui.rankFocus = game.players[i].id; ui.modal = 'rankings'; renderModal(); }));
}

// Order controls on crew cards, in the sidebar (root = app) and the sector view (root = its modal).
function bindCrews(root) {
  if (!locked()) {
    root.querySelectorAll('[data-drag]').forEach((el) => el.addEventListener('pointerdown', (e) => dragDown(e, [+el.dataset.drag], true)));
    root.querySelectorAll('[data-drag-all]').forEach((el) => el.addEventListener('pointerdown', (e) => dragDown(e, crewsIn(game, +el.dataset.dragAll, ui.me).map((c) => c.id), false)));
  }
  root.querySelectorAll('[data-order]').forEach((el) => (el.onchange = () => {
    const c = game.crews.find((x) => x.id === +el.dataset.order);
    const kind = el.value || null;
    sfx.click();
    const prev = c.order?.continuous;
    setOrder(game, c, kind, defaultTarget(c, kind), prev ?? false);
    render();
  }));
  root.querySelectorAll('[data-target]').forEach((el) => (el.onchange = () => {
    const c = game.crews.find((x) => x.id === +el.dataset.target);
    const t = ORDERS[c.order.kind].target;
    let v = el.value;
    if (t === 'venue' || t === 'crew' || t === 'district') v = v === '' ? null : +v;
    if (t === 'handoff') v = v === '' ? null : { to: +v, slots: ['weapon', 'armor', 'gadget'] };
    c.order.target = v;
    render();
  }));
  root.querySelectorAll('[data-cont]').forEach((el) => (el.onchange = () => {
    const c = game.crews.find((x) => x.id === +el.dataset.cont);
    c.order.continuous = el.checked;
  }));
  root.querySelectorAll('[data-expand]').forEach((el) => (el.onclick = () => { ui.expanded[el.dataset.expand] = !ui.expanded[el.dataset.expand]; render(); }));
  root.querySelectorAll('[data-group]').forEach((el) => (el.onclick = () => {
    for (const c of crewsIn(game, ui.sel, ui.me)) setOrder(game, c, el.dataset.group, null, ['hustle', 'claim', 'rest', 'laylow'].includes(el.dataset.group) && el.dataset.group !== 'hustle');
    render();
  }));
  root.querySelectorAll('[data-unstrike]').forEach((el) => (el.onclick = () => {
    setOrder(game, game.crews.find((x) => x.id === +el.dataset.unstrike), null, null, false);
    sfx.click(); render();
  }));
}

function defaultTarget(c, kind) {
  if (!kind) return null;
  const t = ORDERS[kind].target;
  if (t === 'venue') { const i = game.districts[c.district].venues.findIndex((v) => !v.owned); return i >= 0 ? i : null; }
  if (t === 'gear' && kind === 'study') return studyOptions(game, c).sort((a, b) => a.study - b.study)[0]?.id ?? null;
  if (t === 'slot') return Object.entries(c.gear).find(([, g]) => g)?.[0] ?? null;
  return null;
}

function endTurn() {
  if (ui.modal === 'sector') ui.modal = null;
  const idle = game.crews.filter((c) => c.owner === ui.me && !c.order).length;
  const missing = game.crews.filter((c) => c.owner === ui.me && c.order && ORDERS[c.order.kind].target && (c.order.target === null || c.order.target === undefined)).length;
  const warn = `${idle ? `${idle} crew(s) have no orders. ` : ''}${missing ? `${missing} order(s) have no target and will be skipped.` : ''}`;
  if (!ui.confirmIdle && (net || warn)) {
    ui.modal = { confirm: net ? `${warn}Once you lock in, your orders can't be changed this turn.` : warn };
    return renderModal();
  }
  ui.confirmIdle = false;
  if (net) return lockIn();
  applyOrders(local, ui.me, collectOrders(game, ui.me));
  // Hotseat: pass to the next living human, or resolve.
  const next = local.players.filter((p) => p.human && p.alive).map((p) => p.id).find((id) => id > ui.me);
  if (next !== undefined) {
    showLocal(next); ui.sel = local.players[next].home;
    ui.modal = { pass: local.players[next].name };
    return render();
  }
  for (const p of local.players) if (!p.human) planAI(local, p.id);
  resolveTurn(local);
  saveLocal();
  showLocal(firstLocalHuman());
  render();
  showTurnResults();
}

// As in the original: every contested sector's fight plays out in turn, then the week's summary.
async function showTurnResults() {
  const fights = game.combats.filter((r) => r.hits.some((x) => involves(x)));
  if (fights.length) {
    ui.watching = true;
    await watchFights(fights, { me: ui.me, players: game.players, districtName, doneLabel: 'Turn summary' });
    ui.watching = false;
    if (!game) return;
  }
  ui.modal = 'report';
  playTurnSounds();
  renderModal();
}

function playTurnSounds() {
  const mine = game.events.filter((e) => e.p === ui.me || e.p === null);
  const hits = game.combats.some((r) => r.hits.some((x) => involves(x) && x.dmg > 0));
  if (mine.some((e) => e.text.startsWith('Raid') || e.text.includes('lock down'))) sfx.raid();
  else if (hits) sfx.hit();
  else if (mine.some((e) => e.kind === 'bad')) sfx.bad();
  else if (mine.some((e) => e.kind === 'good')) sfx.good();
  else sfx.turn();
}

// ---------------- music ----------------
function musicControls(where) {
  const on = music.enabled;
  const vol = Math.round(music.volume * 100);
  const full = where === 'menu';
  return h`<div class="music ${full ? 'full' : ''}" title="${esc(trackLabel())}">
    <button class="small" data-music-toggle title="${on ? 'Turn music off' : 'Turn music on'}">${on ? '♫' : '<s>♫</s>'}</button>
    ${full ? '<button class="small" data-music-prev title="Previous track">⏮</button>' : ''}
    <button class="small" data-music-next title="Skip to next track" ${on ? '' : 'disabled'}>⏭</button>
    <input type="range" min="0" max="100" value="${vol}" data-music-vol title="Music volume ${vol}%" aria-label="Music volume">
    ${full ? `<span class="dim music-label">${esc(trackLabel())}</span>` : ''}
  </div>`;
}

function bindMusic(root) {
  root.querySelector('[data-music-toggle]')?.addEventListener('click', () => { setMusic(!music.enabled); refreshMusic(); });
  root.querySelector('[data-music-next]')?.addEventListener('click', () => { nextTrack(); refreshMusic(); });
  root.querySelector('[data-music-prev]')?.addEventListener('click', () => { prevTrack(); refreshMusic(); });
  root.querySelector('[data-music-vol]')?.addEventListener('input', (e) => {
    setVolume(e.target.value / 100);
    e.target.title = `Music volume ${e.target.value}%`;
  });
}

// Re-draw only the music widgets so an open menu or dragged slider isn't disturbed.
function refreshMusic() {
  document.querySelectorAll('.music').forEach((el) => {
    const t = document.createElement('div');
    t.innerHTML = musicControls(el.classList.contains('full') ? 'menu' : 'top');
    const fresh = t.firstElementChild;
    el.replaceWith(fresh);
    bindMusic(fresh);
  });
}
music.onchange = () => refreshMusic();

// ---------------- modals ----------------
// Rankings over time (double-click a boss portrait): one line per boss, rank 1 at the top. The boss you
// double-clicked is drawn bold; click a boss in the legend to bring theirs forward.
function renderRankings() {
  const log = (game.rankLog || []).filter((e) => e.r.length === game.players.length);
  const n = game.players.length, W = 760, H = 300, L = 34, R = 16, T = 14, B = 30;
  const t0 = log[0]?.t ?? game.turn, t1 = Math.max(log.at(-1)?.t ?? game.turn, t0 + 1);
  const X = (t) => L + (t - t0) / (t1 - t0) * (W - L - R), Y = (r) => T + (r - 1) / Math.max(1, n - 1) * (H - T - B);
  const focus = ui.rankFocus ?? ui.me;
  const step = Math.max(1, Math.ceil((t1 - t0) / 12 / 4) * 4);
  const ticks = []; for (let t = t0; t <= t1; t += step) ticks.push(t);
  const grid = [...Array(n)].map((_, i) => `<line x1="${L}" x2="${W - R}" y1="${Y(i + 1)}" y2="${Y(i + 1)}" class="rgrid"/><text x="${L - 8}" y="${Y(i + 1) + 4}" text-anchor="end" class="rlabel">#${i + 1}</text>`).join('')
    + ticks.map((t) => `<text x="${X(t)}" y="${H - 10}" text-anchor="middle" class="rlabel">${turnDate(t)}</text>`).join('');
  const order = game.players.map((p) => p.id).sort((a, b) => (a === focus) - (b === focus));
  const lines = order.map((id) => {
    const p = game.players[id], pts = log.map((e) => [X(e.t), Y(e.r[id])]);
    const path = pts.map(([x, y], i) => (i ? `H${x.toFixed(1)}V${y.toFixed(1)}` : `M${x.toFixed(1)} ${y.toFixed(1)}`)).join('');
    const end = pts.at(-1);
    return `<g class="rline ${id === focus ? 'focus' : ''}" style="color:${p.color}"><path d="${path}"/>${end ? `<rect x="${end[0] - 4}" y="${end[1] - 4}" width="8" height="8"/>` : ''}</g>`;
  }).join('');
  const now = log.at(-1)?.r || game.players.map((p) => p.rank);
  // Everyone starts tied for #1, so the opening week doesn't count toward a boss's best.
  const best = (id) => Math.min(...(log.length > 1 ? log.slice(1) : log).map((e) => e.r[id]));
  const legend = game.players.slice().sort((a, b) => now[a.id] - now[b.id]).map((p) => `<button class="rboss ${p.id === focus ? 'on' : ''} ${p.alive ? '' : 'dead'}" data-rank-focus="${p.id}" style="color:${p.color}">
      ${bossFace(p, 40)}<span><b>#${now[p.id]}</b> ${bossLabel(p)}<br><span class="dim">best #${log.length ? best(p.id) : now[p.id]}${p.alive ? '' : ' · out'}</span></span></button>`).join('');
  return h`<h2 style="margin-bottom:4px">Rankings</h2>
    <div class="dim" style="margin-bottom:10px">By ${esc(SCENARIOS[game.scenario].name.toLowerCase())} score, week by week. Ties share a rank.</div>
    <div class="rlegend">${legend}</div>
    ${log.length > 1 ? `<svg class="rchart" viewBox="0 0 ${W} ${H}">${grid}${lines}</svg>` : '<div class="dim" style="padding:30px 0">The chart fills in as the weeks go by.</div>'}
    <div class="row" style="margin-top:12px;justify-content:flex-end"><button class="primary" data-close>Close</button></div>`;
}

function renderModal() {
  // the sector view re-renders after every order; keep its columns where they were scrolled to
  const scrolled = {};
  document.querySelectorAll('.modal-bg [data-scroll]').forEach((el) => { scrolled[el.dataset.scroll] = el.scrollTop; });
  document.querySelector('.modal-bg')?.remove();
  if (ui.modal === 'sector' && (!game || screen !== 'game' || ui.sel === null)) ui.modal = null;
  if (!ui.modal) return;
  const wrap = document.createElement('div');
  wrap.className = 'modal-bg';
  const m = ui.modal;
  let body = '';
  if (m === 'rankings') body = renderRankings();
  else if (m === 'sector') body = renderSectorPop();
  else if (m === 'report') {
    const evs = game.events.filter((e) => e.p === null || e.p === ui.me);
    const fights = game.combats.filter((r) => r.hits.some((x) => involves(x)));
    body = h`<h2 style="margin-bottom:12px">${game.over ? 'Final report' : `Week ${turnDate(game.turn)}`}</h2>
      ${game.over ? renderEndgame() : ''}
      ${evs.map((e) => `<div class="event ${e.kind}">${esc(e.text)}</div>`).join('') || (fights.length ? '' : '<div class="dim">A quiet week.</div>')}
      ${fights.length ? h`<h3 style="margin:14px 0 0">Street fights</h3>${fights.map(renderFight).join('')}` : ''}
      <div class="row" style="margin-top:14px;justify-content:flex-end"><button class="primary" data-close>Continue</button></div>`;
    if (!evs.length && !fights.length && !game.over) { ui.modal = null; return; }
  } else if (m === 'menu' && net) {
    body = netMenu();
  } else if (m === 'comlink') {
    body = comlinkModal();
  } else if (m === 'menu') {
    body = h`<h2 style="margin-bottom:12px">Menu</h2>
      <h3 style="margin-top:4px">Music</h3>${musicControls('menu')}
      <h3 style="margin-top:16px">Game</h3>
      <div class="row"><button data-save>Save</button><button data-quit>Quit to title</button><button data-help>How to play</button><button data-close>Back</button></div>`;
  } else if (m === 'help') {
    body = helpHtml(ui.helpTab);
  } else if (m === 'research') {
    body = researchHtml(game, ui.me, ui.research ??= {});
  } else if (m.confirm) {
    body = h`<h2 style="margin-bottom:12px">${net ? 'Lock in your orders?' : 'End the turn?'}</h2><p>${esc(m.confirm)}</p>
      <div class="row" style="justify-content:flex-end"><button data-close>Keep planning</button><button class="primary" data-force>${net ? 'Lock in' : 'End turn anyway'}</button></div>`;
  } else if (m.deleteSave) {
    const sv = saves.list().find((x) => x.id === m.deleteSave);
    if (!sv) { ui.modal = null; return; }
    body = h`<h2 style="margin-bottom:12px">Abandon this game?</h2>
      <p>${esc(saveTitle(sv))}.</p>
      <p class="dim">It will be deleted from ${sv.acct && !sv.localOnly ? 'every browser signed in to your account' : 'this browser'}. This can't be undone.</p>
      <div class="row" style="justify-content:flex-end"><button class="primary" data-close>Keep it</button><button class="danger" data-del-confirm>Delete game</button></div>`;
  } else if (m.unlinkSave) {
    const sv = saves.list().find((x) => x.id === m.unlinkSave);
    if (!sv) { ui.modal = null; return; }
    body = h`<h2 style="margin-bottom:12px">Keep this game on this browser only?</h2>
      <p>${esc(saveTitle(sv))}.</p>
      <p class="dim">It will be removed from your account, so your other browsers lose it. This browser keeps playing it.</p>
      <div class="row" style="justify-content:flex-end"><button class="primary" data-close>Leave it in my account</button><button class="danger" data-unlink-confirm>Remove from account</button></div>`;
  } else if (m.pass) {
    const nextP = game.players.find((p) => p.name === m.pass);
    body = h`<div class="row" style="gap:14px">${nextP ? bossFace(nextP, 96) : ''}<h2>Pass to ${esc(m.pass)}</h2></div><p class="dim">No peeking.</p><div class="row" style="justify-content:flex-end"><button class="primary" data-close>I'm ${esc(m.pass)}</button></div>`;
  }
  wrap.innerHTML = `<div class="modal ${m === 'help' ? 'helpmodal' : m === 'rankings' ? 'rankmodal' : m === 'sector' ? 'sectormodal' : ''}">${body}</div>`;
  document.body.appendChild(wrap);
  if (m === 'sector') {
    wrap.querySelectorAll('[data-scroll]').forEach((el) => { el.scrollTop = scrolled[el.dataset.scroll] || 0; });
    bindCrews(wrap);
    wrap.querySelectorAll('.spmap [data-d]').forEach((el) => (el.ondblclick = () => {
      const to = +el.dataset.d;
      if (drag.justDropped || to === ui.sel) return;
      ui.spFrom = ui.sel; ui.sel = to; ui.tab = 'sector'; render();
    }));
    const map = wrap.querySelector('.spmap .map');
    if (map && ui.spFrom != null) {
      const N = Math.sqrt(game.districts.length), [fx, fy] = coords(ui.spFrom), end = map.style.transform;
      ui.spFrom = null;
      map.style.transition = 'none';
      map.style.transform = spShift(fx, fy, N).slice('transform:'.length);
      map.getBoundingClientRect();
      map.style.transition = '';
      map.style.transform = end;
    }
    // a click on the backdrop closes it, as Close does
    wrap.addEventListener('click', (e) => { if (e.target === wrap && !drag.justDropped) { ui.modal = null; render(); } });
    if (locked()) wrap.querySelectorAll('select, input, button:not([data-close]):not([data-expand])').forEach((el) => { el.disabled = true; });
  }
  wrap.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => { const was = ui.modal; ui.modal = null; wrap.remove(); if (was === 'sector') render(); }));
  wrap.querySelector('[data-force]')?.addEventListener('click', () => { ui.modal = null; ui.confirmIdle = true; wrap.remove(); endTurn(); });
  wrap.querySelector('[data-save]')?.addEventListener('click', () => { if (saveLocal()) { ui.modal = null; wrap.remove(); toast('Saved.'); } });
  wrap.querySelector('[data-del-confirm]')?.addEventListener('click', async () => {
    ui.modal = null; wrap.remove();
    await sync.remove(m.deleteSave, account.signedIn ? account.id : null);
    toast('Saved game deleted.'); renderSaves(false);
  });
  wrap.querySelector('[data-unlink-confirm]')?.addEventListener('click', async () => {
    ui.modal = null; wrap.remove();
    try { await sync.unlink(m.unlinkSave); toast('Removed from your account. It stays on this browser.'); } catch (e) { toast(`Couldn't remove it: ${e.message}`, 'bad'); }
    renderSaves(false);
  });
  wrap.querySelector('[data-quit]')?.addEventListener('click', () => { ui.modal = null; wrap.remove(); game = null; local = null; screen = 'setup'; renderSetup(); });
  if (net) bindNetModal(wrap);
  bindMusic(wrap);
  wrap.querySelector('[data-help]')?.addEventListener('click', () => { ui.modal = 'help'; renderModal(); });
  wrap.querySelectorAll('[data-rank-focus]').forEach((b) => b.addEventListener('click', () => { ui.rankFocus = +b.dataset.rankFocus; renderModal(); }));
  wrap.querySelectorAll('[data-helptab]').forEach((b) => b.addEventListener('click', () => { ui.helpTab = b.dataset.helptab; renderModal(); }));
  if (m === 'research') bindResearch(wrap, { game, me: ui.me, st: ui.research, locked: locked(), refresh: render });
}

const involves = (hit) => hit.fromOwner === ui.me || hit.toOwner === ui.me;
function crewName(type, owner) {
  return type ? `<span style="color:${game.players[owner].color}">${esc(CREW_BY_ID[type].name)}</span>` : '<span class="dim">(unknown)</span>';
}
function renderFight(r) {
  return h`<div class="dim" style="margin-top:6px">${districtName(r.d)}</div>${r.hits.map((x) => h`
    <div class="hit"><div>${crewName(x.fromType, x.fromOwner)}</div><div>${x.evaded ? 'missed (hidden)' : `${x.retaliation ? '↩' : '→'} ${x.dmg} dmg`}</div><div>${crewName(x.toType, x.toOwner)}</div></div>`).join('')}`;
}

function renderEndgame() {
  const ranked = game.players.slice().sort((a, b) => (b.alive - a.alive) || score(game, b.id) - score(game, a.id));
  return h`<p><b>${game.winner !== null ? bossLabel(game.players[game.winner]) + ' wins.' : 'Nobody wins.'}</b></p>
    <table style="width:100%;font-size:12px;margin-bottom:12px"><tr class="dim"><td>Boss</td><td>Score</td><td>Earned</td><td>Spent</td><td>Damage</td><td>Losses</td><td>Takeovers</td></tr>
    ${ranked.map((p) => `<tr><td style="color:${p.color}">${bossFace(p, 22)} ${bossLabel(p)}</td><td>${score(game, p.id)}</td><td>${p.stats.earned}</td><td>${p.stats.spent}</td><td>${p.stats.damage}</td><td>${p.stats.casualties}</td><td>${p.stats.takeovers}</td></tr>`).join('')}
    </table>
    <div class="recordbox">${recordHtml()}</div>`;
}


// ---------------- moving browser saves into an account ----------------
// Offered (never done silently: this could be a shared computer) when a signed-in browser has saves
// that aren't in any account and that the player hasn't chosen to keep here. "Not now" asks again
// on the next visit; unticked games are kept on this browser and not asked about again.
let moveOffered = false;
function maybeOfferMoves() {
  if (!account.signedIn || moveOffered || screen === 'game' || document.querySelector('.modal-bg')) return;
  const list = sync.pendingMoves();
  if (!list.length) return;
  moveOffered = true;
  const ticked = new Set(list.map((sv) => sv.id));
  const wrap = document.createElement('div');
  wrap.className = 'modal-bg moveprompt';
  const draw = (busy = '') => {
    wrap.innerHTML = h`<div class="modal">
      <h2 style="margin-bottom:8px">Move saved games into your account?</h2>
      <p>This browser has ${list.length} saved game${list.length === 1 ? '' : 's'} that ${list.length === 1 ? "isn't" : "aren't"} in your account yet. Games you move can be continued on any browser you sign in on.</p>
      <div class="movelist">${list.map((sv) => h`
        <label class="moveitem"><input type="checkbox" data-mv="${esc(sv.id)}" ${ticked.has(sv.id) ? 'checked' : ''} ${busy ? 'disabled' : ''}>
          <span class="savefaces">${sv.humans.slice(0, 4).map((x) => faceImg(BOSS_FACES.includes(x.face) ? x.face : BOSS_FACES[0], 32)).join('')}</span>
          <span><b>${esc(saveNames(sv))}</b><br><span class="dim">${esc(SCENARIOS[sv.scenario]?.name || sv.scenario)} · ${saveWeek(sv)} · last played ${ago(sv.updatedAt)}</span></span></label>`).join('')}</div>
      <p class="dim">Unticked games stay on this browser only, and you won't be asked about them again. You can still move any of them later from Saved games.</p>
      ${busy ? `<p>${esc(busy)}</p>` : ''}
      <div class="row" style="justify-content:flex-end"><button data-later ${busy ? 'disabled' : ''}>Not now</button><button class="primary" data-go ${busy ? 'disabled' : ''}>${ticked.size ? `Move ${ticked.size} game${ticked.size === 1 ? '' : 's'}` : 'Keep them all here'}</button></div>
    </div>`;
    wrap.querySelectorAll('[data-mv]').forEach((cb) => (cb.onchange = () => { if (cb.checked) ticked.add(cb.dataset.mv); else ticked.delete(cb.dataset.mv); draw(); }));
    wrap.querySelector('[data-later]').onclick = () => wrap.remove();
    wrap.querySelector('[data-go]').onclick = async () => {
      sync.keepLocal(list.filter((sv) => !ticked.has(sv.id)).map((sv) => sv.id));
      const r = ticked.size ? await sync.moveLocal([...ticked], account.id, (i, n) => draw(`Moving ${i} of ${n}…`)) : null;
      wrap.remove();
      if (r) {
        const bits = [];
        if (r.moved) bits.push(`Moved ${r.moved} saved game${r.moved === 1 ? '' : 's'} into your account.`);
        if (r.conflicts) bits.push(`${r.conflicts} already had a newer copy in your account, which is kept.`);
        if (r.deleted) bits.push(`${r.deleted} had been deleted from your account and ${r.deleted === 1 ? 'was' : 'were'} removed here.`);
        if (r.overLimit) bits.push(`${r.overLimit} didn't fit (accounts hold 100 saved games) and stay on this browser; delete some old games to make room.`);
        if (r.failed) bits.push(`${r.failed} couldn't be moved right now and will be offered again next time.`);
        toast(bits.join(' ') || 'Nothing to move.', r.failed || r.overLimit ? 'bad' : '');
      }
      if (screen === 'saves') renderSaves(false); else if (screen === 'setup') renderSetup();
    };
  };
  draw();
  document.body.appendChild(wrap);
}

boot();
// The account chip appears once the server answers (it stays hidden when there is no server).
refreshAccount().then(() => {
  // Server-only entries belong to whoever was signed in; keep only the current account's.
  saves.dropRemote({ keep: account.signedIn ? account.id : null });
  if (screen === 'setup') renderSetup(); else if (screen === 'lobby') render(); else if (screen === 'saves') renderSaves();
  if (account.signedIn) syncSaves().then(() => { if (screen === 'setup') renderSetup(); maybeOfferMoves(); });
});

// =====================================================================
// Multiplayer
// =====================================================================
const TIMER_LABELS = { 0: 'No timer', 30: '30 s', 60: '1 min', 120: '2 min', 180: '3 min', 300: '5 min' };

function toast(msg, kind = '') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 4000);
}

const settingsLine = (st) => `${esc(SCENARIOS[st.scenario]?.name || st.scenario)}${SCENARIOS[st.scenario]?.timed ? ` · ${LENGTH_LABELS[st.timeLimit]}` : ''} · ${DIFF_LABELS[st.difficulty]} rivals · ${TIMER_LABELS[st.turnTimer] || 'No timer'}`;
const linkTo = (q) => `${location.origin}${location.pathname}?${q}`;
const copyField = (value, label) => h`<label class="copy"><span class="dim">${label}</span><input readonly value="${esc(value)}" data-copy></label>`;

function bindCopy(root) {
  root.querySelectorAll('[data-copy]').forEach((el) => {
    el.onfocus = () => el.select();
    el.onclick = () => { el.select(); navigator.clipboard?.writeText(el.value).then(() => toast('Copied.')).catch(() => {}); };
  });
}

function boot() {
  const q = new URLSearchParams(location.search);
  const prof = /\/u\/([^/]+)\/?$/.exec(location.pathname);
  if (prof) { screen = 'profile'; return import('./profile.js').then((m) => m.openProfile(app, decodeURIComponent(prof[1]))); }
  const listPage = /\/(players|stats|admin)\/?$/.exec(location.pathname);
  if (listPage) { screen = 'profile'; return import('./players.js').then((m) => m.openPlayers(app, listPage[1])); }
  const clean = () => history.replaceState(null, '', location.pathname);
  if (q.get('game') && q.get('token')) {
    const id = q.get('game');
    saveSeat(id, { token: q.get('token'), seat: null });
    clean();
    return openNet(id, q.get('token')).catch((e) => openLobby(e.message));
  }
  if (location.hash === '#crews') return import('./gallery.js').then((m) => m.openGallery(app));
  if (location.hash === '#battle-demo') { const d = demoFight(); return watchFights(d.recs, { me: 0, players: d.players }).then(() => { history.replaceState(null, '', location.pathname); renderSetup(); }); }
  if (q.get('join')) { lobby.code = q.get('join'); lobby.tab = 'open'; clean(); return openLobby(); }
  // Links from account emails. The token leaves the address bar straight away.
  if (q.get('reset')) { const t = q.get('reset'); clean(); renderSetup(); return openReset(t, accountOpts()); }
  if (q.get('verify')) { const t = q.get('verify'); clean(); renderSetup(); return verifyEmail(t, accountOpts()); }
  renderSetup();
}

// ---------------- lobby ----------------
const lobby = {
  tab: 'open', games: [], mine: [], error: '', code: '', codePw: '', askPw: null, pw: '', confirmDelete: null, importFile: null, importSeat: 0, poll: null,
  create: { name: '', password: '', scenario: 'wealth', timeLimit: 52, difficulty: 1, humanSeats: 2, turnTimer: 0 },
};

function openLobby(error = '') {
  net?.session.close();
  net = null; game = null; screen = 'lobby'; ui.modal = null;
  lobby.error = error;
  render();
  refreshLobby();
  clearInterval(lobby.poll);
  lobby.poll = setInterval(() => { if (screen === 'lobby') refreshLobby(); else clearInterval(lobby.poll); }, 4000);
}

async function refreshLobby() {
  try {
    const [o, m] = await Promise.all([api('GET', 'games'), api('GET', 'my-games')]);
    lobby.games = o.games; lobby.mine = m.games;
  } catch (e) { lobby.error = e.message; }
  // Only redraw the lists so typing in the forms isn't interrupted.
  const ol = document.getElementById('openlist'), ml = document.getElementById('minelist');
  if (ol) { ol.innerHTML = listOpen(); bindLobbyLists(); }
  if (ml) { ml.innerHTML = listMine(); bindLobbyLists(); }
  const tabMine = document.querySelector('[data-tab="mine"]');
  if (tabMine) tabMine.innerHTML = myGamesTabLabel();
}

const myGamesTabLabel = () => { const n = lobby.mine.filter((g) => g.yourMove).length; return `My games${n ? ` <span class="badge idle">${n}</span>` : ''}`; };

const lobbyFace = () => (BOSS_FACES.includes(playerFace()) ? playerFace() : BOSS_FACES[0]);

function renderLobby() {
  const c = lobby.create;
  const tab = lobby.tab;
  app.innerHTML = h`
  <div class="setup lobby">
    <div class="hero short">${skyline()}<div class="logo">MULTIPLAYER</div></div>
    <div class="row" style="margin-bottom:14px">
      ${faceImg(lobbyFace(), 64)}
      <label>Boss name <input id="pname" maxlength="20" value="${esc(playerName())}" placeholder="Boss name"></label>
      <span class="spacer"></span>
      ${accountChip()}
      <button id="back">← Title</button>
    </div>
    <div class="facegrid small" style="margin-bottom:14px">${BOSS_FACES.map((f) => `<button class="face ${f === lobbyFace() ? 'on' : ''}" data-lface="${f}" title="Use this portrait">${faceImg(f, 40)}</button>`).join('')}</div>
    <div class="tabs">
      <button data-tab="open" class="${tab === 'open' ? 'on' : ''}">Open games</button>
      <button data-tab="create" class="${tab === 'create' ? 'on' : ''}">Create</button>
      <button data-tab="mine" class="${tab === 'mine' ? 'on' : ''}">${myGamesTabLabel()}</button>
    </div>
    ${lobby.error ? `<div class="event bad" style="margin:10px 0">${esc(lobby.error)}</div>` : ''}
    ${tab === 'open' ? h`
      <div class="row" style="margin:12px 0">
        <input id="code" placeholder="Join code, e.g. TIDE-4KQ2" value="${esc(lobby.code)}" style="width:200px">
        <input id="codepw" type="password" placeholder="Password (if any)" value="${esc(lobby.codePw)}" style="width:170px">
        <button id="joincode">Join by code</button>
      </div>
      <div id="openlist">${listOpen()}</div>` : ''}
    ${tab === 'create' ? h`
      <div class="form">
        <label>Game name <input data-c="name" maxlength="40" value="${esc(c.name)}" placeholder="${esc((playerName() || 'My') + "'s game")}"></label>
        <label>Password <input data-c="password" type="password" maxlength="100" value="${esc(c.password)}" placeholder="optional"></label>
        <label>Scenario <select data-c="scenario">${Object.entries(SCENARIOS).map(([k, sc]) => `<option value="${k}" ${c.scenario === k ? 'selected' : ''}>${esc(sc.name)} — ${esc(sc.blurb)}</option>`).join('')}</select></label>
        <label>Length <select data-c="timeLimit" ${SCENARIOS[c.scenario].timed ? '' : 'disabled'}>${TIME_LIMITS.map((t) => `<option value="${t}" ${c.timeLimit === t ? 'selected' : ''}>${LENGTH_LABELS[t]}</option>`).join('')}</select></label>
        <label>AI rivals <select data-c="difficulty">${DIFF_LABELS.map((n, i) => `<option value="${i}" ${c.difficulty === i ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label>Human players <select data-c="humanSeats">${[2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${c.humanSeats === n ? 'selected' : ''}>${n} (${6 - n} AI)</option>`).join('')}</select></label>
        <label>Turn timer <select data-c="turnTimer">${Object.entries(TIMER_LABELS).map(([v, l]) => `<option value="${v}" ${c.turnTimer === +v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      <div class="row" style="margin-top:14px"><button class="primary" id="create">Create game</button></div>
      <h3 style="margin-top:22px">Import a saved game</h3>
      <div class="row">
        <input type="file" id="importfile" accept=".json,application/json">
        ${lobby.importFile ? h`<select id="importseat">${(lobby.importFile.seats || []).filter((st) => st.type === 'human').map((st) => `<option value="${st.seat}" ${lobby.importSeat === st.seat ? 'selected' : ''}>Play as ${esc(st.name || `seat ${st.seat + 1}`)}</option>`).join('')}</select>
          <button id="doimport">Import</button>` : ''}
      </div>` : ''}
    ${tab === 'mine' ? h`<div id="minelist">${listMine()}</div>` : ''}
  </div>`;

  app.querySelector('#back').onclick = () => { clearInterval(lobby.poll); screen = 'setup'; renderSetup(); };
  bindAccountChip();
  app.querySelector('#pname').oninput = (e) => setPlayerName(e.target.value);
  app.querySelectorAll('[data-lface]').forEach((b) => (b.onclick = () => { setPlayerFace(b.dataset.lface); render(); }));
  app.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { lobby.tab = b.dataset.tab; lobby.error = ''; render(); }));
  app.querySelectorAll('[data-c]').forEach((el) => (el.oninput = el.onchange = () => {
    const k = el.dataset.c;
    c[k] = ['timeLimit', 'difficulty', 'humanSeats', 'turnTimer'].includes(k) ? +el.value : el.value;
    if (k === 'scenario') render();
  }));
  const code = app.querySelector('#code');
  if (code) {
    code.oninput = () => { lobby.code = code.value; };
    app.querySelector('#codepw').oninput = (e) => { lobby.codePw = e.target.value; };
    app.querySelector('#joincode').onclick = async () => {
      try {
        const r = await api('GET', `code/${encodeURIComponent(lobby.code.trim())}`);
        await joinGame(r.gameId, lobby.codePw);
      } catch (e) { lobby.error = e.message; render(); }
    };
  }
  app.querySelector('#create')?.addEventListener('click', createGame);
  app.querySelector('#importfile')?.addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      lobby.importFile = JSON.parse(await f.text());
      if (!['khaos-save', 'blacktide-save'].includes(lobby.importFile.format)) throw new Error('Not a Khaos, Inc. save file');
      lobby.importSeat = (lobby.importFile.seats || []).find((st) => st.type === 'human')?.seat ?? 0;
    } catch (err) { lobby.importFile = null; lobby.error = err.message; }
    render();
  });
  app.querySelector('#importseat')?.addEventListener('change', (e) => { lobby.importSeat = +e.target.value; });
  app.querySelector('#doimport')?.addEventListener('click', async () => {
    try {
      const r = await api('POST', 'import', { file: lobby.importFile, seat: lobby.importSeat });
      lobby.importFile = null;
      saveSeat(r.gameId, { token: r.token, seat: r.seat });
      await openNet(r.gameId, r.token);
    } catch (e) { lobby.error = e.message; render(); }
  });
  bindLobbyLists();
}

function listOpen() {
  if (!lobby.games.length) return '<div class="dim" style="padding:12px 0">No open games right now. Create one!</div>';
  return h`<table class="list"><tr class="dim"><td>Game</td><td>Host</td><td>Settings</td><td>Players</td><td></td></tr>
    ${lobby.games.map((g) => {
      const full = g.seatsTaken >= g.seatsTotal;
      const asking = lobby.askPw === g.id;
      return h`<tr>
        <td>${g.locked ? '🔒 ' : ''}<b>${esc(g.name)}</b></td><td>${esc(g.host)}${userTag(g.hostUsername || 'guest')}</td>
        <td class="dim">${settingsLine(g.settings)}</td><td>${g.seatsTaken}/${g.seatsTotal}</td>
        <td style="text-align:right;white-space:nowrap">${asking
          ? `<input type="password" data-pw placeholder="Password" style="width:110px"> <button class="small primary" data-join="${g.id}">Join</button>`
          : `<button class="small" data-join="${g.id}" data-locked="${g.locked ? 1 : 0}" ${full ? 'disabled' : ''}>${full ? 'Full' : 'Join'}</button>`}</td>
      </tr>`;
    }).join('')}</table>`;
}

function listMine() {
  if (!lobby.mine.length) return '<div class="dim" style="padding:12px 0">You have no multiplayer games yet.</div>';
  const label = { lobby: 'Waiting for players', playing: 'In progress', paused: 'Paused (saved)', over: 'Finished' };
  return h`<table class="list"><tr class="dim"><td>Game</td><td>Status</td><td>Settings</td><td></td></tr>
    ${lobby.mine.map((g) => h`<tr>
      <td><b>${esc(g.name)}</b>${g.isHost ? ' <span class="dim">(host)</span>' : ''}<div class="dim">${esc(g.code || '')}</div></td>
      <td>${label[g.status]}${g.turn ? ` · ${turnDate(g.turn)}` : ''}${g.yourMove ? ' <span class="badge idle">your move</span>' : ''}</td>
      <td class="dim">${settingsLine(g.settings)}</td>
      <td style="text-align:right;white-space:nowrap">
        <button class="small primary" data-open="${g.id}">${g.status === 'paused' && g.isHost ? 'Open to resume' : 'Open'}</button>
        ${g.isHost && g.status !== 'playing' ? `<button class="small" data-del="${g.id}">${lobby.confirmDelete === g.id ? 'Really delete?' : 'Delete'}</button>` : ''}
      </td></tr>`).join('')}</table>`;
}

function bindLobbyLists() {
  app.querySelectorAll('[data-join]').forEach((b) => (b.onclick = () => {
    const id = b.dataset.join;
    if (b.dataset.locked === '1') { lobby.askPw = id; refreshLobby(); setTimeout(() => app.querySelector('[data-pw]')?.focus(), 50); return; }
    const pw = app.querySelector('[data-pw]')?.value || '';
    joinGame(id, pw).catch((e) => { lobby.error = e.message; render(); });
  }));
  app.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => openMine(b.dataset.open).catch((e) => { lobby.error = e.message; render(); })));
  app.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    const id = b.dataset.del;
    if (lobby.confirmDelete !== id) { lobby.confirmDelete = id; refreshLobby(); return; }
    try {
      const st = await seatOrRejoin(id);
      await api('POST', `games/${id}/delete`, {}, st.token);
      forgetSeat(id); lobby.confirmDelete = null; refreshLobby();
    } catch (e) { lobby.error = e.message; render(); }
  }));
}

function needName() {
  const n = playerName().trim();
  if (!n) { lobby.error = 'Enter your name first.'; render(); app.querySelector('#pname')?.focus(); }
  return n;
}

async function createGame() {
  const name = needName();
  if (!name) return;
  try {
    const r = await api('POST', 'games', { ...lobby.create, playerName: name, face: lobbyFace() });
    saveSeat(r.gameId, { token: r.token, seat: r.seat });
    lobby.create.password = '';
    await openNet(r.gameId, r.token);
  } catch (e) { lobby.error = e.message; render(); }
}

async function joinGame(id, password) {
  const name = needName();
  if (!name) return;
  const r = await api('POST', `games/${id}/join`, { playerName: name, password, face: lobbyFace() });
  lobby.askPw = null;
  saveSeat(id, { token: r.token, seat: r.seat });
  await openNet(id, r.token);
}

// Use the stored seat token, or get a fresh one for this browser identity.
async function seatOrRejoin(id) {
  const st = seatFor(id);
  if (st?.token) {
    try { await api('GET', `games/${id}/state`, undefined, st.token); return st; } catch (e) { if (e.status !== 401) throw e; }
  }
  const r = await api('POST', `games/${id}/join`, {});
  const fresh = { token: r.token, seat: r.seat };
  saveSeat(id, fresh);
  return fresh;
}

async function openMine(id) {
  const st = await seatOrRejoin(id);
  await openNet(id, st.token);
}

// ---------------- session ----------------
async function openNet(gameId, token) {
  recordNote = ''; claimOffer = null;
  clearInterval(lobby.poll);
  net?.session.close();
  const session = new Session(gameId, token, null, {
    onMeta: (m) => {
      const prev = net?.meta;
      if (!net) return;
      net.meta = m;
      if (!prev || m.turn !== prev.turn || m.status !== prev.status) return refreshNet();
      if (screen === 'game') updateTopbar(); else render();
    },
    onTurn: () => refreshNet(),
    onChat: (c) => {
      net.chat.push(c);
      if (c.from !== ui.me && screen === 'game' && ui.modal !== 'comlink') { net.unread++; sfx.click(); }
      const log = document.querySelector('.modal .chatlog') || (screen === 'waiting' && document.querySelector('.chatlog'));
      if (log) { // append in place so a half-typed message survives
        log.querySelector(':scope > .dim')?.remove();
        log.insertAdjacentHTML('beforeend', chatLine(c));
        log.scrollTop = log.scrollHeight;
      } else if (screen === 'game') updateTopbar();
    },
    onClosed: (reason) => {
      if (reason === 'paused') return refreshNet();
      if (reason === 'kicked') { forgetSeat(gameId); return openLobby('The host removed you from that game.'); }
      if (reason === 'deleted') { forgetSeat(gameId); return openLobby('That game was deleted by its host.'); }
      if (reason === 'disconnected') return openLobby('Lost connection to the game.');
      if (reason === 'signed-out') { forgetSeat(gameId); return openLobby('This browser was signed out of your account.'); }
    },
    onReconnect: () => refreshNet(),
  });
  net = { session, meta: null, chat: [], unread: 0, sentDraft: null, draftTimer: null };
  await refreshNet();
}

// Serialized: overlapping refreshes (turn + meta events arrive together) would double-report.
function refreshNet() {
  if (!net) return Promise.resolve();
  if (net.refreshing) { net.again = true; return net.refreshing; }
  net.refreshing = (async () => {
    try { do { net.again = false; await doRefreshNet(); } while (net?.again); }
    finally { if (net) net.refreshing = null; }
  })();
  return net.refreshing;
}

async function doRefreshNet() {
  if (!net) return;
  const st = await net.session.state();
  const prevTurn = game?.turn;
  const prevStatus = net.meta?.status;
  let results = false;
  net.meta = st.meta;
  net.chat = st.chat;
  ui.me = st.meta.me;
  const status = st.meta.status;
  if (status === 'lobby') { screen = 'waiting'; game = null; }
  else if (status === 'paused') { screen = 'paused'; game = null; }
  else {
    screen = 'game';
    game = st.view;
    if (st.draft) {
      const d = st.draft.orders || {};
      for (const c of game.crews) if (c.owner === ui.me) c.order = d.crews?.[c.id] ?? null;
      const me = game.players[ui.me];
      me.hires = Array.isArray(d.hires) ? d.hires : [];
      me.fires = Array.isArray(d.fires) ? d.fires : [];
    }
    if (ui.sel === null || ui.sel === undefined || prevStatus !== status) ui.sel = game.players[ui.me].home;
    net.sentDraft = JSON.stringify(collectOrders(game, ui.me));
    if (prevTurn && game.turn !== prevTurn) {
      if (game.turn > prevTurn) { ui.modal = null; results = true; }
      else toast(`The host rolled the game back to ${turnDate(game.turn)}.`);
    } else if (game.over && prevStatus && prevStatus !== 'over' && !ui.watching) { ui.modal = 'report'; noteMultiRecord(); }
  }
  // Paused games close the stream; reconnect once the game is live again.
  if (status !== 'paused' && !net.session.es) net.session.connect();
  clearInterval(net.pausePoll);
  if (status === 'paused') net.pausePoll = setInterval(() => { if (screen === 'paused' && net) refreshNet().catch(() => {}); }, 5000);
  render();
  if (results && !ui.watching) showTurnResults();
}

function leaveToLobby() {
  clearTimeout(net?.draftTimer);
  openLobby();
}

async function lockIn() {
  try {
    clearTimeout(net.draftTimer);
    await net.session.done(collectOrders(game, ui.me));
    net.meta.seats[ui.me].done = true;
    sfx.click();
    render();
  } catch (e) { toast(e.message, 'bad'); }
}

// Drafts are saved quietly so a refresh, crash or turn timer never loses your plans.
function scheduleDraft() {
  if (!net || !game || locked()) return;
  const j = JSON.stringify(collectOrders(game, ui.me));
  if (j === net.sentDraft) return;
  clearTimeout(net.draftTimer);
  net.draftTimer = setTimeout(() => {
    if (!net || locked()) return;
    net.session.draft(JSON.parse(j)).then(() => { if (net) net.sentDraft = j; }).catch(() => {});
  }, 1200);
}

function tickTimer() {
  const el = document.getElementById('timer');
  if (!el || !net?.meta) return;
  const dl = net.meta.deadline;
  if (!dl || net.meta.status !== 'playing') { el.textContent = ''; return; }
  const left = Math.max(0, Math.round((dl - Date.now()) / 1000));
  el.textContent = `⏱ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  el.classList.toggle('bad', left <= 15);
}
setInterval(tickTimer, 1000);
// The checkbox for repeat orders doesn't re-render, so sweep for unsaved drafts periodically.
setInterval(() => { if (screen === 'game') scheduleDraft(); }, 3000);

function seatLight(id) {
  const st = net.meta?.seats[id];
  if (!st || st.type === 'ai') return '<span class="light ai" title="AI">AI</span>';
  if (st.caretaker) return '<span class="light ai" title="AI caretaker">🤖</span>';
  if (!st.alive) return '';
  return `<span class="light ${st.done ? 'done' : 'wait'} ${st.online ? '' : 'off'}">${st.done ? '✓' : 'Wait'}</span>`;
}
function seatTitle(id) {
  const st = net.meta?.seats[id];
  if (!st || st.type === 'ai') return ' · AI';
  return ` · ${st.online ? 'online' : 'offline'} · ${st.done ? 'done' : 'planning'}${st.caretaker ? ' · AI caretaker' : ''}`;
}

function updateTopbar() {
  const bar = app.querySelector('.bosses');
  if (bar) bar.innerHTML = bossBar();
  const ew = document.getElementById('endwrap');
  if (ew) { ew.innerHTML = endButton(game.players[ui.me]); ew.querySelector('#end')?.addEventListener('click', endTurn); }
  const cl = document.getElementById('comlink');
  if (cl) { cl.innerHTML = `✉${net.unread ? ` ${net.unread}` : ''}`; cl.classList.toggle('blink', !!net.unread); }
  if (locked()) app.querySelectorAll('.side select, .side input, .side button:not([data-expand])').forEach((el) => { el.disabled = true; });
}

// ---------------- waiting room ----------------
function renderWaiting() {
  const m = net.meta;
  const host = m.hostSeat === ui.me;
  app.innerHTML = h`
  <div class="setup lobby">
    <div class="row" style="justify-content:space-between;margin-bottom:6px">
      <h2>${m.locked ? '🔒 ' : ''}${esc(m.name)}</h2>
      <button id="tolobby">← Lobby</button>
    </div>
    <div class="dim" style="margin-bottom:14px">${settingsLine(m.settings)}</div>
    <div class="row" style="margin-bottom:16px">
      ${copyField(m.code, 'Join code')}
      ${copyField(linkTo(`join=${encodeURIComponent(m.code)}`), 'Invite link')}
    </div>
    <h3>Seats</h3>
    <div class="seats">${m.seats.map((st) => h`
      <div class="seat ${st.seat === ui.me ? 'me' : ''}">
        <span class="dot" style="background:${BOSS_COLORS[st.seat]}"></span>${st.face ? faceImg(st.face, 32) : st.type === 'ai' ? '<span class="noface">AI</span>' : '<span class="noface">?</span>'}
        <b>${st.type === 'ai' ? esc(st.name) + ' <span class="dim">(AI)</span>' : st.claimed ? esc(st.name) + userTag(st.username || 'guest') : '<span class="dim">Open seat</span>'}</b>
        ${st.seat === m.hostSeat ? '<span class="badge ven">host</span>' : ''}${st.seat === ui.me ? '<span class="badge mine">you</span>' : ''}
        ${st.type === 'human' && st.claimed ? `<span class="light ${st.online ? 'done' : 'off'}">${st.online ? 'online' : 'away'}</span>` : ''}
        <span class="spacer"></span>
        ${host && st.seat !== m.hostSeat ? h`
          ${st.claimed ? `<button class="small" data-kick="${st.seat}">Kick</button>` : ''}
          <button class="small" data-seattype="${st.seat}" data-to="${st.type === 'ai' ? 'human' : 'ai'}">${st.type === 'ai' ? 'Make human seat' : 'Make AI'}</button>` : ''}
      </div>`).join('')}
    </div>
    <h3 style="margin-top:16px">Chat</h3>
    <div class="chatlog">${net.chat.map(chatLine).join('') || '<div class="dim">No messages yet.</div>'}</div>
    <div class="row" style="margin-top:6px"><input id="chatin" maxlength="500" placeholder="Say something…" style="flex:1"><button id="chatsend">Send</button></div>
    <div class="row" style="margin-top:18px">
      ${host ? '<button class="primary" id="startgame">Start game</button><span class="dim">Open seats will be filled by AI.</span>' : '<span class="dim">Waiting for the host to start…</span>'}
      <span class="spacer"></span>
      <button id="leave">${host ? 'Cancel game' : 'Leave game'}</button>
    </div>
  </div>`;
  bindCopy(app);
  const log = app.querySelector('.chatlog'); log.scrollTop = log.scrollHeight;
  app.querySelector('#tolobby').onclick = () => openLobby();
  const sendChat = () => {
    const el = app.querySelector('#chatin');
    if (!el.value.trim()) return;
    net.session.chat([], el.value).catch((e) => toast(e.message, 'bad'));
    el.value = '';
  };
  app.querySelector('#chatsend').onclick = sendChat;
  app.querySelector('#chatin').onkeydown = (e) => { if (e.key === 'Enter') sendChat(); };
  app.querySelector('#startgame')?.addEventListener('click', () => net.session.host('start').catch((e) => toast(e.message, 'bad')));
  app.querySelectorAll('[data-kick]').forEach((b) => (b.onclick = () => net.session.host('kick', { seat: +b.dataset.kick }).catch((e) => toast(e.message, 'bad'))));
  app.querySelectorAll('[data-seattype]').forEach((b) => (b.onclick = () => net.session.host('seat', { seat: +b.dataset.seattype, type: b.dataset.to }).catch((e) => toast(e.message, 'bad'))));
  app.querySelector('#leave').onclick = async () => {
    try { await net.session.call('POST', '/leave', {}); forgetSeat(net.session.gameId); openLobby(); } catch (e) { toast(e.message, 'bad'); }
  };
}

function chatLine(msg) {
  const who = (i) => esc(net.meta.seats[i]?.name || `Seat ${i + 1}`) + userTag(seatUser(i));
  const to = msg.to.length ? ` → ${msg.to.map((i) => who(i)).join(', ')}` : '';
  return h`<div class="chatline"><b style="color:${BOSS_COLORS[msg.from]}">${who(msg.from)}</b><span class="dim">${to}${msg.turn ? ` · ${turnDate(msg.turn)}` : ''}</span><div>${esc(msg.text)}</div></div>`;
}

// ---------------- paused ----------------
function renderPaused() {
  const m = net.meta;
  const host = m.hostSeat === ui.me;
  app.innerHTML = h`
  <div class="setup lobby">
    <h2 style="margin-bottom:8px">${esc(m.name)}</h2>
    <div class="dim" style="margin-bottom:16px">${settingsLine(m.settings)} · ${turnDate(m.turn)}</div>
    <p>This game is saved and paused. ${host ? 'Resume it when everyone is ready; absent players can be handed to the AI from the in-game menu.' : 'It will continue as soon as the host resumes it. This page checks automatically.'}</p>
    <div class="seats">${m.seats.filter((st) => st.type === 'human').map((st) => h`
      <div class="seat"><span class="dot" style="background:${BOSS_COLORS[st.seat]}"></span><b>${esc(st.name || 'Open seat')}</b>
      ${st.caretaker ? '<span class="light ai">AI caretaker</span>' : ''}${st.seat === ui.me ? '<span class="badge mine">you</span>' : ''}</div>`).join('')}</div>
    <div class="row" style="margin-top:18px">
      ${host ? '<button class="primary" id="resume">Resume game</button>' : ''}
      ${host ? `<a class="button" href="${net.session.exportUrl()}" download>Export save</a>` : ''}
      <span class="spacer"></span><button id="tolobby">← Lobby</button>
    </div>
  </div>`;
  app.querySelector('#tolobby').onclick = () => openLobby();
  app.querySelector('#resume')?.addEventListener('click', async () => {
    try { await net.session.host('resume'); await refreshNet(); } catch (e) { toast(e.message, 'bad'); }
  });
}

// ---------------- in-game menu & comlink ----------------
function netMenu() {
  const m = net.meta;
  const host = m.hostSeat === ui.me;
  const mine = m.seats[ui.me];
  return h`<h2 style="margin-bottom:12px">Menu</h2>
    <h3 style="margin-top:4px">Music</h3>${musicControls('menu')}
    <h3 style="margin-top:16px">Game · ${esc(m.name)} <span class="dim">(${esc(m.code)})</span></h3>
    <div class="row">
      <button data-tolobby>Back to lobby</button><button data-help>How to play</button><button data-close>Back</button>
      ${mine?.caretaker ? '<button class="primary" data-reclaim>Take my seat back from the AI</button>' : ''}
    </div>
    <div style="margin-top:12px">${copyField(linkTo(`game=${encodeURIComponent(net.session.gameId)}&token=${encodeURIComponent(net.session.token)}`), 'Rejoin link for another device (keep it private)')}</div>
    ${host ? h`
      <h3 style="margin-top:16px">Host</h3>
      <div class="row">
        ${m.status === 'playing' ? '<button data-pause>Save &amp; close</button>' : ''}
        <a class="button" href="${net.session.exportUrl()}" download>Export save</a>
        ${m.history?.length > 1 ? h`<select data-rbturn>${m.history.filter((t) => t < m.turn).map((t) => `<option value="${t}">${turnDate(t)}</option>`).join('')}</select><button data-rollback>Roll back</button>` : ''}
      </div>
      <h3 style="margin-top:12px">Seats</h3>
      ${m.seats.filter((st) => st.type === 'human' && st.seat !== ui.me && st.alive).map((st) => h`
        <div class="seat"><span class="dot" style="background:${BOSS_COLORS[st.seat]}"></span><b>${esc(st.name || 'Open seat')}</b>
          <span class="light ${st.online ? 'done' : 'off'}">${st.online ? 'online' : 'away'}</span><span class="spacer"></span>
          <button class="small" data-care="${st.seat}" data-on="${st.caretaker ? 0 : 1}">${st.caretaker ? 'Give back to player' : 'Hand to AI'}</button>
          ${st.claimed ? `<button class="small" data-kick="${st.seat}">Kick</button>` : ''}
        </div>`).join('') || '<div class="dim">No other human seats.</div>'}` : ''}`;
}

function comlinkModal() {
  const others = net.meta.seats.filter((st) => st.seat !== ui.me && st.type === 'human' && st.claimed);
  return h`<h2 style="margin-bottom:12px">Comlink</h2>
    <div class="chatlog">${net.chat.map(chatLine).join('') || '<div class="dim">No messages yet.</div>'}</div>
    <div class="row" style="margin:8px 0">${others.length ? `<span class="dim">To:</span>${others.map((st) => `<label><input type="checkbox" data-to="${st.seat}"> ${esc(st.name)}${userTag(seatUser(st.seat))}</label>`).join('')}<span class="dim">(none checked = everyone)</span>` : '<span class="dim">No other human players.</span>'}</div>
    <div class="row"><input id="chatin" maxlength="500" placeholder="Message…" style="flex:1"><button class="primary" id="chatsend">Send</button><button data-close>Close</button></div>`;
}

function bindNetModal(wrap) {
  bindCopy(wrap);
  const log = wrap.querySelector('.chatlog'); if (log) log.scrollTop = log.scrollHeight;
  const err = (e) => toast(e.message, 'bad');
  wrap.querySelector('[data-tolobby]')?.addEventListener('click', () => leaveToLobby());
  wrap.querySelector('[data-reclaim]')?.addEventListener('click', () => net.session.call('POST', '/caretaker', { seat: ui.me, on: false }).then(() => { ui.modal = null; refreshNet(); }).catch(err));
  wrap.querySelector('[data-pause]')?.addEventListener('click', () => net.session.host('pause').then(() => { ui.modal = null; }).catch(err));
  wrap.querySelector('[data-rollback]')?.addEventListener('click', () => {
    const t = +wrap.querySelector('[data-rbturn]').value;
    net.session.host('rollback', { turn: t }).then(() => { ui.modal = null; }).catch(err);
  });
  wrap.querySelectorAll('[data-care]').forEach((b) => b.addEventListener('click', () => net.session.call('POST', '/caretaker', { seat: +b.dataset.care, on: b.dataset.on === '1' }).then(() => renderModal()).catch(err)));
  wrap.querySelectorAll('[data-kick]').forEach((b) => b.addEventListener('click', () => net.session.host('kick', { seat: +b.dataset.kick }).then(() => renderModal()).catch(err)));
  const send = wrap.querySelector('#chatsend');
  if (send) {
    const input = wrap.querySelector('#chatin');
    const go = () => {
      if (!input.value.trim()) return;
      const to = [...wrap.querySelectorAll('[data-to]:checked')].map((x) => +x.dataset.to);
      net.session.chat(to, input.value).catch(err);
      input.value = '';
    };
    send.onclick = go;
    input.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    setTimeout(() => input.focus(), 30);
  }
}
