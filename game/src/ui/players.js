// Players (/players), statistics (/stats) and the admin view (/admin). The server serves these
// pages with a <base> pointing at the site root, so relative links work.
import { SCENARIOS, LENGTH_LABELS, DIFF_LABELS, BOSS_FACES } from '../engine/data.js';
import { api } from './net.js';
import { account, refreshAccount } from './account.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const faceImg = (face, size) => `<img class="portrait boss-face" src="src/ui/bosses/${esc(BOSS_FACES.includes(face) ? face : BOSS_FACES[0])}.png" width="${size}" height="${size}" alt="">`;
const profileLink = (u) => `<a href="u/${encodeURIComponent(u)}">${esc(u)}</a>`;
const num = (n) => Number(n || 0).toLocaleString('en-US');
const rate = (r) => (r === null || r === undefined ? '–' : `${r}%`);
const ordinal = (n) => `${n}${[, 'st', 'nd', 'rd'][(n % 100 >> 3) ^ 1 && n % 10] || 'th'}`;
const scenarioName = (s) => SCENARIOS[s]?.name || s;
const date = (t) => (t ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '–');
function ago(t) {
  if (!t) return '–';
  const m = Math.floor((Date.now() - t) / 60000);
  if (m < 2) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 24 * 60) return `${Math.floor(m / 60)} h ago`;
  const d = Math.floor(m / 1440);
  if (d < 2) return 'yesterday';
  return d < 30 ? `${d} days ago` : date(t);
}
const bytes = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} KB`);
// Chart series (validated against the panel colour for colour-blind separation).
const SERIES = { local: '#1fae90', online: '#8b7cf6' };

export async function openPlayers(app, page) {
  await refreshAccount().catch(() => {});
  const title = { players: 'Players', stats: 'Statistics', admin: 'Admin' }[page];
  document.title = `${title} · Khaos, Inc.`;
  const shell = (body) => `<div class="setup profile wide">
    <div class="row" style="margin-bottom:14px"><a href="./">← Khaos, Inc.</a></div>
    <div class="tabs pnav">
      <a href="players" class="${page === 'players' ? 'on' : ''}">Players</a>
      <a href="stats" class="${page === 'stats' ? 'on' : ''}">Statistics</a>
      ${account.admin ? `<a href="admin" class="${page === 'admin' ? 'on' : ''}">Admin</a>` : ''}
    </div>
    ${body}</div>`;
  app.innerHTML = shell('<div class="dim">Loading…</div>');
  const fail = (e) => { app.innerHTML = shell(`<h2>${e.status === 403 || e.status === 401 ? 'Admins only' : "Couldn't load this page"}</h2><p class="dim">${esc(e.status === 401 ? 'Sign in with an admin account to see this page.' : e.message)}</p>`); };
  if (page === 'players') return openBoard(app, shell).catch(fail);
  try {
    const data = await api('GET', page === 'admin' ? 'admin' : 'stats');
    app.innerHTML = shell(page === 'admin' ? adminPage(data) : statsPage(data));
    bindHover(app);
  } catch (e) { fail(e); }
}

// ---------------- leaderboard and player list ----------------
const SORTS = [['wins', 'Wins'], ['rate', 'Win rate'], ['achievements', 'Achievements'], ['games', 'Games'], ['recent', 'Last played']];

async function openBoard(app, shell) {
  const v = { sort: new URLSearchParams(location.search).get('sort') || 'wins', q: '', rows: [], data: null };
  const load = async (more = false) => {
    const d = await api('GET', `players?sort=${v.sort}&q=${encodeURIComponent(v.q)}&offset=${more ? v.rows.length : 0}`);
    v.data = d; v.rows = more ? v.rows.concat(d.players) : d.players;
  };
  const draw = () => {
    const d = v.data;
    app.innerHTML = shell(`
      <div class="row" style="margin:6px 0 10px;flex-wrap:wrap;gap:6px">
        ${SORTS.map(([k, label]) => `<button class="small ${v.sort === k ? 'primary' : ''}" data-sort="${k}">${label}</button>`).join('')}
        <span class="spacer"></span>
        <input type="search" id="psearch" placeholder="Find a player" value="${esc(v.q)}" maxlength="40" style="width:180px">
      </div>
      <div class="dim small" style="margin-bottom:6px">${num(d.total)} player${d.total === 1 ? '' : 's'}${v.q ? ` matching “${esc(v.q)}”` : ' with finished games'}${v.sort === 'rate' ? ` · ranked by win rate once they have ${d.minRateGames} games` : ''}</div>
      ${v.rows.length ? `<table class="ptable board">
        <tr class="dim"><td>#</td><td>Player</td><td>Games</td><td>Wins</td><td>Win rate</td><td>Achievements</td><td>Last game</td></tr>
        ${v.rows.map((p) => `<tr>
          <td class="dim">${p.place}</td>
          <td class="bplayer">${faceImg(p.face, 24)} ${profileLink(p.username)}</td>
          <td>${num(p.games)}</td><td>${num(p.wins)}</td><td>${rate(p.winRate)}</td>
          <td>${num(p.achievements)} <span class="dim">/ ${d.achievementCount}</span></td>
          <td class="dim">${ago(p.lastFinished)}</td></tr>`).join('')}
      </table>` : `<p class="dim">${v.q ? 'Nobody by that name has finished a game.' : 'Nobody has finished a game yet.'}</p>`}
      ${d.more ? '<div class="row" style="margin-top:10px"><button data-more>Show more</button></div>' : ''}
      <p class="dim small" style="margin-top:16px">Finished solo and online games of signed-in players count. Hotseat games don't.</p>`);
    // the page's <base> is the site root, so the address keeps its path explicitly
    app.querySelectorAll('[data-sort]').forEach((b) => (b.onclick = async () => { v.sort = b.dataset.sort; history.replaceState(null, '', `${location.pathname}?sort=${v.sort}`); await load(); draw(); }));
    app.querySelector('[data-more]')?.addEventListener('click', async (e) => { e.target.disabled = true; await load(true); draw(); });
    const box = app.querySelector('#psearch');
    let t;
    box.oninput = () => { clearTimeout(t); t = setTimeout(async () => { v.q = box.value.trim(); await load(); draw(); const b = app.querySelector('#psearch'); b.focus(); b.setSelectionRange(b.value.length, b.value.length); }, 250); };
  };
  await load(); draw();
}

// ---------------- statistics ----------------
const tile = (label, value, sub = '') => `<div class="ptile"><div class="pval">${value}</div><div class="dim">${label}</div>${sub ? `<div class="dim small">${sub}</div>` : ''}</div>`;
const bar = (share) => `<span class="pbar"><span style="width:${Math.max(0, Math.min(100, share))}%"></span></span>`;

function statsPage(s) {
  const finished = s.browser.finished + s.online.over;
  return `
    <div class="ptiles">
      ${tile('players', num(s.players.withGames), `${num(s.players.registered)} registered · ${num(s.players.activeThisWeek)} played this week`)}
      ${tile('games finished', num(finished), `${num(s.browser.finished)} in the browser · ${num(s.online.over)} online`)}
      ${tile('games started this week', num(s.browser.startedThisWeek + s.online.startedThisWeek), `${num(s.browser.startedThisWeek)} in the browser · ${num(s.online.startedThisWeek)} online`)}
      ${tile('online now', num(s.online.running), `${num(s.online.lobby)} open lobb${s.online.lobby === 1 ? 'y' : 'ies'}`)}
    </div>
    <h3 style="margin-top:22px">Games finished, last 30 days</h3>
    ${dayChart(s.days)}
    <div class="pcols">
      <div>${picks('Scenarios', s.picks.scenarios.map((r) => [scenarioName(r.scenario), r.games]))}</div>
      <div>${picks('Rivals', s.picks.difficulties.map((r) => [DIFF_LABELS[r.difficulty] ?? r.difficulty, r.games]))}</div>
      <div>${picks('Length', s.picks.lengths.map((r) => [LENGTH_LABELS[r.timeLimit] ?? `${r.timeLimit} weeks`, r.games]))}</div>
      <div>${picks('Played', [['Solo', s.picks.modes.solo], ['Hotseat', s.picks.modes.hotseat], ['Online', s.picks.modes.online]])}</div>
    </div>
    <h3 style="margin-top:22px">How players do against each rival</h3>
    <table class="ptable"><tr class="dim"><td>Rivals</td><td>Games</td><td>Won</td><td>Win rate</td><td></td></tr>
      ${[0, 1, 2, 3].map((d) => s.difficulty.find((r) => r.difficulty === d) || { difficulty: d, games: 0, wins: 0, winRate: null })
        .map((r) => `<tr class="${r.games ? '' : 'dim'}"><td>${DIFF_LABELS[r.difficulty]}</td><td>${num(r.games)}</td><td>${num(r.wins)}</td><td>${rate(r.winRate)}</td><td>${bar(r.winRate || 0)}</td></tr>`).join('')}
    </table>
    <div class="pcols two">
      <div><h3 style="margin-top:22px">Most earned achievements</h3>${achList(s.achievements.common)}</div>
      <div><h3 style="margin-top:22px">Rarest achievements</h3>${achList(s.achievements.rare)}</div>
    </div>
    <div class="dim small" style="margin-top:6px">${num(s.achievements.earnedAtLeastOnce)} of ${s.achievements.of} achievements have been earned by someone. Hidden ones aren't listed.</div>
    <h3 style="margin-top:22px">Latest finished games</h3>
    ${s.recent.length ? `<div class="plist">${s.recent.map((g) => `<div>${faceImg(g.face, 22)} ${profileLink(g.username)}
      <b class="${g.won ? 'good' : ''}">${g.won ? 'won' : `came ${ordinal(g.rank)} of ${g.players}`}</b>
      <span class="dim">${esc(scenarioName(g.scenario))} · ${DIFF_LABELS[g.difficulty]} rivals · ${g.mode === 'multi' ? 'online' : 'solo'} · ${g.weeks} weeks · ${ago(g.finishedAt)}</span></div>`).join('')}</div>` : '<p class="dim">None yet.</p>'}
    <p class="dim small" style="margin-top:16px">Browser games (solo and hotseat) are counted anonymously when they start and finish: only the settings are sent, nothing about the player.</p>`;
}

function picks(title, rows) {
  const total = rows.reduce((a, [, n]) => a + n, 0);
  return `<h3 style="margin-top:22px">${title}</h3>${total ? `<table class="ptable">${rows.filter(([, n]) => n).map(([label, n]) =>
    `<tr><td>${esc(label)}</td><td style="text-align:right">${num(n)}</td><td>${bar((100 * n) / total)}</td></tr>`).join('')}</table>` : '<p class="dim">No games yet.</p>'}`;
}

function achList(list) {
  return list.length ? `<table class="ptable">${list.map((a) => `<tr><td>${esc(a.name)}</td><td class="dim" style="text-align:right">${num(a.players)} player${a.players === 1 ? '' : 's'} · ${a.rarity}%</td></tr>`).join('')}</table>` : '<p class="dim">None earned yet.</p>';
}

const shortDate = (day) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

// Games finished per day: browser games under online games.
function dayChart(days) {
  return barChart({
    points: days.map((d) => ({ label: shortDate(d.day), values: [d.local, d.online], tip: `${shortDate(d.day)}: ${d.local + d.online} finished (${d.local} browser, ${d.online} online)` })),
    series: [['Browser (solo and hotseat)', SERIES.local], ['Online', SERIES.online]],
    aria: 'Games finished per day for the last 30 days',
    table: ['Day', 'Browser', 'Online'], empty: 'No games finished.',
  });
}

// Stacked bars, one per point: a 2px gap between segments, a rounded top on the stack, a tooltip
// on hover (and a <title> for screen readers), a legend for two or more series, and a table view.
// points: [{ label, values: [n per series], tip }]; series: [[name, colour]]
function barChart({ points, series, aria, table, empty, height = 140 }) {
  const W = 720, H = height, padL = 28, padB = 18, top = 8;
  const total = (p) => p.values.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...points.map(total));
  const step = (W - padL) / points.length, bw = Math.max(4, Math.min(28, step - 4));
  const y = (n) => H - padB - ((H - padB - top) * n) / max;
  const ticks = [0, Math.ceil(max / 2), max].filter((v, i, a) => a.indexOf(v) === i);
  const seg = (x, from, to, color, round) => {
    if (to <= from) return '';
    const y1 = y(to), y0 = y(from) - (from ? 2 : 0);
    if (y0 - y1 < 1) return '';
    return round ? `<path d="M${x},${y0} V${y1 + 2} q0,-2 2,-2 h${bw - 4} q2,0 2,2 V${y0} Z" fill="${color}"/>`
      : `<rect x="${x}" y="${y1}" width="${bw}" height="${y0 - y1}" fill="${color}"/>`;
  };
  const last = points.length - 1, mid = Math.floor(last / 2);
  return `${series.length > 1 ? `<div class="legend">${series.map(([name, c]) => `<span><i style="background:${c}"></i>${esc(name)}</span>`).join('')}</div>` : ''}
    <div class="chartwrap"><svg class="daychart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aria)}">
    ${ticks.map((t) => `<line x1="${padL}" x2="${W}" y1="${y(t)}" y2="${y(t)}" class="grid"/><text x="${padL - 6}" y="${y(t) + 4}" text-anchor="end" class="axis">${t}</text>`).join('')}
    ${points.map((p, i) => {
      const x = padL + i * step + (step - bw) / 2;
      let acc = 0;
      const topSeries = p.values.reduce((k, v, j) => (v ? j : k), -1);
      const segs = p.values.map((v, j) => { const out = seg(x, acc, acc + v, series[j][1], j === topSeries); acc += v; return out; }).join('');
      return `<g class="hit" data-tip="${esc(p.tip)}"><title>${esc(p.tip)}</title><rect class="hitarea" x="${padL + i * step}" y="${top}" width="${step}" height="${H - padB - top}" fill="transparent"/>${segs}</g>`;
    }).join('')}
    ${[[0, 'start'], [mid, 'middle'], [last, 'end']].map(([i, anchor]) => `<text x="${anchor === 'start' ? padL + 2 : anchor === 'end' ? W - 2 : padL + i * step + step / 2}" y="${H - 4}" text-anchor="${anchor}" class="axis">${esc(points[i].label)}</text>`).join('')}
    </svg><div class="charttip" hidden></div></div>
    <details class="small dim" style="margin-top:4px"><summary>As a table</summary><table class="ptable">
      <tr class="dim">${table.map((t) => `<td>${esc(t)}</td>`).join('')}</tr>${points.filter((p) => total(p)).map((p) => `<tr><td>${esc(p.label)}</td>${p.values.map((v) => `<td>${v}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${table.length}">${esc(empty)}</td></tr>`}
    </table></details>`;
}

function bindHover(root) {
  root.querySelectorAll('.chartwrap').forEach((wrap) => {
    const tip = wrap.querySelector('.charttip');
    wrap.querySelectorAll('[data-tip]').forEach((g) => {
      g.addEventListener('mouseenter', () => { tip.textContent = g.dataset.tip; tip.hidden = false; g.classList.add('on'); });
      g.addEventListener('mousemove', (e) => { const r = wrap.getBoundingClientRect(); tip.style.left = `${Math.max(0, Math.min(r.width - tip.offsetWidth - 2, e.clientX - r.left + 12))}px`; tip.style.top = `${e.clientY - r.top - 34}px`; });
      g.addEventListener('mouseleave', () => { tip.hidden = true; g.classList.remove('on'); });
    });
  });
}

// ---------------- admin ----------------
function adminPage(d) {
  const a = d.admin;
  const unverified = a.accounts.filter((x) => !x.verified).length;
  return `
    <div class="ptiles">
      ${tile('accounts', num(a.accounts.length), `${num(unverified)} not verified`)}
      ${tile('seen today', num(a.active.day), `${num(a.active.week)} this week · ${num(a.active.month)} this month`)}
      ${tile('online games running', num(d.online.running), `${num(d.online.lobby)} lobbies · ${num(a.server.roomsLoaded)} loaded in memory`)}
      ${tile('solo replays', num(a.jobs.recorded || 0), `${num(a.jobs.rejected || 0)} rejected · ${num(a.jobs.pending || 0)} waiting · ${num(a.jobs.duplicate || 0)} duplicates`)}
    </div>
    <h3 style="margin-top:22px">Sign-ups by week, last 12 weeks</h3>
    ${barChart({
      points: a.signupsByWeek.map((w) => ({ label: shortDate(w.weekOf), values: [w.n], tip: `Week of ${shortDate(w.weekOf)}: ${w.n} sign-up${w.n === 1 ? '' : 's'}` })),
      series: [['Sign-ups', SERIES.local]], aria: 'Sign-ups per week for the last 12 weeks', table: ['Week of', 'Sign-ups'], empty: 'No sign-ups.', height: 110,
    })}
    <h3 style="margin-top:22px">Accounts</h3>
    <div class="scrollx"><table class="ptable admin">
      <tr class="dim"><td>Username</td><td>Email</td><td>Signed up</td><td>Last seen</td><td>Browsers</td><td>Saves</td><td>Games</td><td>Wins</td><td>Ach.</td><td>Online</td><td>Last game</td></tr>
      ${a.accounts.map((x) => `<tr>
        <td>${profileLink(x.username)}</td>
        <td>${esc(x.email)} ${x.verified ? '<span class="good" title="verified">✓</span>' : '<span class="dim" title="not verified">(unverified)</span>'}</td>
        <td class="dim">${date(x.createdAt)}</td><td>${ago(x.lastSeen)}</td><td>${x.browsers}</td><td>${x.saves}</td>
        <td>${x.games}</td><td>${x.wins}</td><td>${x.achievements}</td><td>${x.onlineGames || ''}</td><td class="dim">${ago(x.lastGame)}</td></tr>`).join('')}
    </table></div>
    <h3 style="margin-top:22px">Online games not finished</h3>
    ${a.liveGames.length ? `<div class="scrollx"><table class="ptable admin">
      <tr class="dim"><td>Name</td><td>Status</td><td>Settings</td><td>Week</td><td>Humans</td><td>Accounts</td><td>Started</td><td>Last activity</td></tr>
      ${a.liveGames.map((g) => `<tr><td>${esc(g.name)}${g.imported ? ' <span class="dim">(imported)</span>' : ''}</td><td>${esc(g.status)}</td>
        <td class="dim">${esc(scenarioName(g.scenario))} · ${DIFF_LABELS[g.difficulty] ?? ''}${SCENARIOS[g.scenario]?.timed ? ` · ${LENGTH_LABELS[g.timeLimit] ?? ''}` : ''}</td>
        <td>${g.turn ?? '–'}</td><td>${g.humans}</td><td>${g.players.map(profileLink).join(', ') || '<span class="dim">guests</span>'}</td>
        <td class="dim">${date(g.createdAt)}</td><td>${ago(g.updatedAt)}</td></tr>`).join('')}
    </table></div>` : '<p class="dim">None.</p>'}
    <h3 style="margin-top:22px">Solo games that failed the replay check</h3>
    ${a.rejections.length ? `<table class="ptable">${a.rejections.map((r) => `<tr><td>${profileLink(r.username)}</td><td>${esc(r.reason)}</td><td class="dim">${ago(r.at)}</td></tr>`).join('')}</table>` : '<p class="dim">None.</p>'}
    <h3 style="margin-top:22px">Server</h3>
    <div class="dim">Up since ${new Date(a.server.startedAt).toLocaleString()} · engine version ${a.server.engineVersion} · database ${bytes(a.server.dbBytes)} · email: ${esc(a.server.mail)} · Node ${esc(a.server.node)}</div>
    <p class="dim small" style="margin-top:16px">Admins are set by ADMIN_USERS on the server. Public statistics are on the Statistics tab.</p>`;
}
