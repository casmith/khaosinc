// Public profile page (/u/<username>): career stats and recent games from GET /api/profile/:name.
// The server serves this page with a <base> pointing at the site root, so relative links work.
import { SCENARIOS, LENGTH_LABELS, DIFF_LABELS, BOSS_FACES } from '../engine/data.js';
import { api } from './net.js';
import { GROUPS, TIERS } from '../engine/achievements.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const faceImg = (face, size) => `<img class="portrait boss-face" src="src/ui/bosses/${esc(face)}.png" width="${size}" height="${size}" alt="">`;
const profileLink = (u) => `<a href="u/${encodeURIComponent(u)}">${esc(u)}</a>`;
const ordinal = (n) => `${n}${[, 'st', 'nd', 'rd'][(n % 100 >> 3) ^ 1 && n % 10] || 'th'}`;
const num = (n) => Number(n || 0).toLocaleString('en-US');
const rate = (r) => (r === null || r === undefined ? '–' : `${r}%`);
const month = (t) => new Date(t).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
function ago(t) {
  const d = Math.floor((Date.now() - t) / 86400e3);
  if (d < 1) return 'today';
  if (d < 2) return 'yesterday';
  if (d < 30) return `${d} days ago`;
  return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
const scenarioName = (s) => SCENARIOS[s]?.name || s;
const weeks = (n) => `${n} week${n === 1 ? '' : 's'}`;

export async function openProfile(app, username) {
  document.title = `${username} · Khaos, Inc.`;
  app.innerHTML = '<div class="setup profile"><div class="dim">Loading…</div></div>';
  let p;
  try { p = await api('GET', `profile/${encodeURIComponent(username)}`); } catch (e) {
    app.innerHTML = `<div class="setup profile"><h2>${e.status === 404 ? `No player called ${esc(username)}` : "Couldn't load this profile"}</h2>
      <p class="dim">${e.status === 404 ? 'Usernames can change; check the spelling or ask them for a new link.' : esc(e.message)}</p>
      <p><a href="./">← Khaos, Inc.</a></p></div>`;
    return;
  }
  const recent = p.recent.slice();
  const achievements = p.achievements;
  let showAll = false;   // achievements: earned only, until asked for the full list
  const draw = () => { app.innerHTML = page({ ...p, achievements }, recent, showAll); bind(); };
  const bind = () => {
    app.querySelector('[data-allach]')?.addEventListener('click', () => { showAll = !showAll; draw(); });
    app.querySelector('[data-more]')?.addEventListener('click', async (ev) => {
      ev.target.disabled = true;
      try {
        const next = await api('GET', `profile/${encodeURIComponent(username)}?offset=${recent.length}`);
        recent.push(...next.recent); p.more = next.more;
      } catch { ev.target.disabled = false; return; }
      draw();
    });
  };
  draw();
}

function page(p, recent, showAll) {
  const t = p.totals;
  const tile = (label, value, sub = '') => `<div class="ptile"><div class="pval">${value}</div><div class="dim">${label}</div>${sub ? `<div class="dim small">${sub}</div>` : ''}</div>`;
  return `<div class="setup profile">
    <div class="row" style="margin-bottom:14px"><a href="./">← Khaos, Inc.</a></div>
    <div class="phead">
      ${faceImg(BOSS_FACES.includes(p.face) ? p.face : BOSS_FACES[0], 72)}
      <div>
        <h2 style="margin:0">${esc(p.username)}</h2>
        <div class="dim">Boss since ${month(p.memberSince)}${p.lastFinished ? ` · last game ${ago(p.lastFinished)}` : ''}</div>
      </div>
    </div>
    ${t.games ? `
    <div class="ptiles">
      ${tile('games', num(t.games), weeks(t.weeks) + ' played')}
      ${tile('wins', num(t.wins))}
      ${tile('win rate', rate(t.winRate), t.avgRank ? `average place ${t.avgRank}` : '')}
      ${tile('best streak', num(t.bestStreak), t.currentStreak > 1 ? `${t.currentStreak} in a row now` : '')}
    </div>
    ${difficultyTable(p.byDifficulty)}
    ${scenarioTable(p.byScenario)}
    ${modes(p)}
    ${career(p.career)}
    ${achievementsSection(p.achievements, showAll)}
    <h3 style="margin-top:22px">Recent games</h3>
    <div class="pgames">${recent.map(gameCard).join('')}</div>
    ${p.more ? '<div class="row" style="margin-top:10px"><button data-more>Show more</button></div>' : ''}
    ` : '<p class="dim" style="margin-top:18px">No finished games yet.</p>'}
  </div>`;
}

const bar = (r) => `<span class="pbar"><span style="width:${r || 0}%"></span></span>`;

function difficultyTable(rows) {
  return `<h3 style="margin-top:22px">By difficulty</h3>
    <table class="ptable"><tr class="dim"><td>Rivals</td><td>Played</td><td>Won</td><td>Win rate</td><td></td><td>Avg place</td></tr>
    ${rows.map((r) => `<tr class="${r.games ? '' : 'dim'}"><td>${DIFF_LABELS[r.difficulty]}</td><td>${num(r.games)}</td><td>${num(r.wins)}</td><td>${rate(r.winRate)}</td><td>${bar(r.winRate)}</td><td>${r.avgRank ?? '–'}</td></tr>`).join('')}
    </table>`;
}

function scenarioTable(rows) {
  const played = rows.filter((r) => r.games);
  return `<h3 style="margin-top:22px">By scenario</h3>
    <table class="ptable"><tr class="dim"><td>Scenario</td><td>Played</td><td>Won</td><td>Win rate</td><td>Best</td></tr>
    ${played.map((r) => `<tr><td>${esc(scenarioName(r.scenario))}</td><td>${num(r.games)}</td><td>${num(r.wins)}</td><td>${rate(r.winRate)}</td>
      <td>${r.fastestWin ? `won in ${weeks(r.fastestWin)}` : r.bestScore !== null ? `score ${num(r.bestScore)}` : '–'}</td></tr>`).join('')}
    </table>`;
}

function modes(p) {
  const line = (label, r) => (r.games ? `<div>${label}: <b>${num(r.wins)}</b> won of ${num(r.games)} (${rate(r.winRate)})</div>` : '');
  return `<h3 style="margin-top:22px">Solo and multiplayer</h3>
    ${line('Solo', p.byMode.solo)}${line('Multiplayer', p.byMode.multi)}
    ${p.rivals.length ? `<div class="dim" style="margin-top:6px">Finished ahead of most often: ${p.rivals.map((r) => `${profileLink(r.username)} (${r.beaten})`).join(', ')}</div>` : ''}`;
}

function career(c) {
  const item = (label, v) => `<div><b>${v}</b> <span class="dim">${label}</span></div>`;
  return `<h3 style="margin-top:22px">Career</h3><div class="pcareer">
    ${item('crews hired', num(c.hired))}${item('crews lost', num(c.lost))}${item('rival crews killed', num(c.kills))}
    ${item('districts taken', num(c.claims))}${item('taken from rivals', num(c.takeovers))}${item('rival bosses wiped out', num(c.eliminated))}
    ${item('earned in all', `$${num(c.earned)}`)}${item('biggest fortune', `$${num(c.peakCash)}`)}${item('biggest empire', `${num(c.peakDistricts)} district${c.peakDistricts === 1 ? '' : 's'}`)}
  </div>`;
}

// Badges by group. Tiered ones show the tier reached and progress to the next; hidden ones stay
// "???" until earned; each says how many players have it.
function achievementsSection(list, showAll) {
  if (!list) return '';
  const earned = list.filter((a) => a.earned).length;
  const shown = showAll ? list : list.filter((a) => a.earned);
  const toggle = `<div class="row" style="margin-top:8px"><button class="small" data-allach>${showAll ? 'Show earned only' : `Show all ${list.length}`}</button></div>`;
  const fmt = (a, n) => (a.id === 'big-fish' ? `$${num(n)}` : num(n));
  const badge = (a) => {
    if (a.hidden && !a.earned) return '<div class="ach locked secret"><b>???</b><div class="dim small">Hidden achievement</div></div>';
    const medal = a.tiers && a.tier ? `<span class="medal t${a.tier}">${TIERS[a.tier - 1]}</span>` : '';
    const next = a.tiers && a.tier < a.tiers.length ? a.tiers[a.tier] : null;
    const prog = next !== null ? `<div class="pbar ach-bar"><span style="width:${Math.min(100, Math.round((100 * a.progress) / next))}%"></span></div><div class="dim small">${fmt(a, Math.min(a.progress, next))} / ${fmt(a, next)}</div>` : '';
    const rare = a.rarity !== null && a.rarity !== undefined ? `${a.rarity}% of players` : '';
    return `<div class="ach ${a.earned ? 'got' : 'locked'}" title="${esc(rare)}">
      <div><b>${esc(a.name)}</b> ${medal}</div>
      <div class="dim small">${esc(a.text)}</div>
      ${prog}
      <div class="dim small">${a.earned ? `${a.earnedAt ? ago(a.earnedAt) : ''}${rare ? ` · ${rare}` : ''}` : rare && a.rarity > 0 ? rare : ''}</div>
    </div>`;
  };
  return `<h3 style="margin-top:22px">Achievements <span class="dim" style="text-transform:none">${earned} of ${list.length}</span></h3>
    ${shown.length ? '' : '<div class="dim">None yet.</div>'}
    ${Object.entries(GROUPS).map(([g, label]) => {
      const items = shown.filter((a) => a.group === g);
      return items.length ? `<div class="dim small" style="margin:10px 0 4px">${label}</div><div class="achs">${items.map(badge).join('')}</div>` : '';
    }).join('')}
    ${toggle}`;
}

// Up to three lines worth telling about one game.
function highlights(g) {
  const me = g.standings[g.seat], out = [];
  const name = (s) => esc(s.name) + (s.username ? ` <span class="uname">(${esc(s.username)})</span>` : '');
  if (!me.alive) out.push(me.outBy !== null && g.standings[me.outBy] ? `Wiped out by ${name(g.standings[me.outBy])} in week ${me.outTurn}` : `Out in week ${me.outTurn}`);
  const victims = g.standings.filter((s) => s.outBy === g.seat);
  if (victims.length) out.push(`Wiped out ${victims.map(name).join(', ')}`);
  if (g.tally.claims) out.push(`Took ${num(g.tally.claims)} district${g.tally.claims === 1 ? '' : 's'}`);
  if (g.tally.peakCash) out.push(`Peak fortune $${num(g.tally.peakCash)}`);
  if (g.tally.kills) out.push(`${num(g.tally.kills)} rival crew${g.tally.kills === 1 ? '' : 's'} killed`);
  return out.slice(0, 3);
}

function gameCard(g) {
  const result = g.won ? 'Won' : g.standings[g.seat].alive ? `${ordinal(g.rank)} of ${g.players}` : `Eliminated, ${ordinal(g.rank)} of ${g.players}`;
  const settings = [scenarioName(g.scenario), SCENARIOS[g.scenario]?.timed ? LENGTH_LABELS[g.timeLimit] : null, `${DIFF_LABELS[g.difficulty]} rivals`, g.mode === 'multi' ? `${g.humans} players online` : 'solo'].filter(Boolean).join(' · ');
  const order = g.standings.slice().sort((a, b) => a.rank - b.rank);
  return `<div class="pgame ${g.won ? 'won' : ''}">
    <div class="pgtop">
      ${faceImg(BOSS_FACES.includes(g.face) ? g.face : BOSS_FACES[0], 40)}
      <div class="pginfo">
        <div><b class="${g.won ? 'good' : ''}">${result}</b> as ${esc(g.bossName)} <span class="dim">· ${weeks(g.weeks)} · ${ago(g.finishedAt)}</span></div>
        <div class="dim">${esc(settings)}</div>
      </div>
      ${rankChart(g)}
    </div>
    <div class="pstand">${order.map((s) => `<span class="${s.alive ? '' : 'dead'} ${s.seat === g.seat ? 'me' : ''}" title="${esc(ordinal(s.rank))}: ${esc(s.name)}${s.username ? ` (${esc(s.username)})` : ''}">
      ${faceImg(s.face || BOSS_FACES[0], 22)}<span style="color:${esc(s.color)}">${esc(s.name)}</span>${s.username && s.seat !== g.seat ? ` <span class="uname">(${s.username === '(deleted)' ? 'deleted' : profileLink(s.username)})</span>` : ''}</span>`).join('')}</div>
    ${highlights(g).length ? `<div class="phigh">${highlights(g).map((x) => `<span>${x}</span>`).join('')}</div>` : ''}
  </div>`;
}

// Every boss's place week by week; this player's line drawn bold.
function rankChart(g) {
  const log = g.rankLog || [];
  if (log.length < 2) return '';
  const W = 140, H = 44, n = g.players;
  const x = (i) => (i / (log.length - 1)) * (W - 4) + 2;
  const y = (r) => ((r - 1) / Math.max(1, n - 1)) * (H - 6) + 3;
  const lines = g.standings.map((s) => {
    const pts = log.map((r, i) => `${x(i).toFixed(1)},${y(r[s.seat] ?? n).toFixed(1)}`).join(' ');
    const mine = s.seat === g.seat;
    return { mine, svg: `<polyline points="${pts}" fill="none" stroke="${esc(s.color)}" stroke-width="${mine ? 2.2 : 1}" opacity="${mine ? 1 : 0.35}"/>` };
  });
  return `<svg class="pchart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Place week by week">
    ${lines.filter((l) => !l.mine).map((l) => l.svg).join('')}${lines.filter((l) => l.mine).map((l) => l.svg).join('')}</svg>`;
}
