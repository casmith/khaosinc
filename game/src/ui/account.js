// Accounts in the browser: sign in / create account, and the signed-in account panel (rename,
// password, browsers, sign out, delete). An account is optional; without one the browser's own key
// identifies the player, as before.
import { api, rotateKey } from './net.js';

// mail: 'smtp' (the server sends email) | 'log' (it writes emails to its log) | 'off'
export const account = { signedIn: false, username: null, email: null, emailVerified: false, mail: 'off', admin: false, reachable: false };

const BLANK = { signedIn: false, username: null, email: null, emailVerified: false, mail: 'off', admin: false };
export async function refreshAccount() {
  try { Object.assign(account, BLANK, await api('GET', 'account'), { reachable: true }); } catch { Object.assign(account, BLANK, { reachable: false }); }
  return account;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function accountChip() {
  if (!account.reachable) return '';
  return account.signedIn
    ? `<button id="acctchip" class="acctchip" title="Your account"><span class="acctdot"></span>${esc(account.username)}</button>`
    : '<button id="acctchip" class="acctchip">Sign in</button>';
}

// opts: { toast(msg, kind), onChange(), clearLocalSaves(), onSignedOut({ deleted }),
//   tab ('signin' | 'create'), intro (text in place of the usual one), onSignedIn() (before onChange) }
let ctx = null;
let v = null;   // modal state
export function openAccount(opts) {
  ctx = opts;
  v = { tab: opts.tab || 'signin', section: null, error: '', busy: false, devices: null, form: {}, sent: false };
  draw();
}

// From the emailed link (?reset=TOKEN): choose a new password, which also signs this browser in.
export function openReset(token, opts) {
  ctx = opts;
  v = { tab: 'reset', token, section: null, error: '', busy: false, devices: null, form: {}, sent: false };
  draw();
}

// From the emailed link (?verify=TOKEN).
export async function verifyEmail(token, { toast, onChange }) {
  try {
    const r = await api('POST', 'account/verify', { token });
    await refreshAccount();
    toast(`Email confirmed: ${r.email}.`);
    onChange?.();
  } catch (e) { toast(e.message, 'bad'); }
}
function close() { document.querySelector('.modal-bg.acct')?.remove(); document.removeEventListener('keydown', onKey); v = null; }
const onKey = (e) => { if (e.key === 'Escape' && v && !v.busy) close(); };

const field = (label, name, type = 'text', extra = '') =>
  `<label class="afield"><span>${label}</span><input name="${name}" type="${type}" value="${esc(v.form[name] ?? '')}" ${extra}></label>`;
const noMail = () => (account.mail === 'smtp' ? '' : '<p class="dim">This server isn’t set up to send email yet. Whoever runs it can find the link in its log.</p>');
const errLine = () => (v.error ? `<div class="event bad" style="margin:8px 0">${esc(v.error)}</div>` : '');
const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 3600 * 2 ? 'within the hour' : s < 86400 * 2 ? `${Math.round(s / 3600)} hours ago` : `${Math.round(s / 86400)} days ago`; };

function resetBody() {
  return `
    <h2 style="margin-bottom:10px">Choose a new password</h2>
    ${errLine()}
    <form data-form="reset" class="aform">
      ${field('New password (at least 8 characters)', 'password', 'password', 'autocomplete="new-password" required minlength="8" maxlength="200" autofocus')}
      <p class="dim">Every browser signed in to your account will be signed out, and this one signed in.</p>
      <div class="row" style="justify-content:flex-end"><button data-close type="button">Cancel</button><button class="primary" ${v.busy ? 'disabled' : ''}>Set password</button></div>
    </form>`;
}

function forgotBody() {
  return `
    <h2 style="margin-bottom:10px">Forgot your password?</h2>
    ${errLine()}
    ${v.sent ? `<p>If an account uses <b>${esc(v.form.email)}</b>, we've sent it a link to choose a new password. The link works for one hour.</p>
      ${noMail()}
      <div class="row" style="justify-content:flex-end"><button class="primary" data-close>Close</button></div>` : `
    <form data-form="forgot" class="aform">
      ${field('Your account’s email', 'email', 'email', 'autocomplete="email" required autofocus')}
      ${noMail()}
      <div class="row" style="justify-content:flex-end"><button type="button" data-tab="signin">Back</button><button class="primary" ${v.busy ? 'disabled' : ''}>Send reset link</button></div>
    </form>`}`;
}

function signedOutBody() {
  const t = v.tab;
  if (t === 'reset') return resetBody();
  if (t === 'forgot') return forgotBody();
  return `
    <h2 style="margin-bottom:10px">Your account</h2>
    <p class="${ctx.intro ? '' : 'dim'}" style="margin-top:0">${ctx.intro ? esc(ctx.intro) : 'Optional. With an account your multiplayer games follow you to any browser you sign in on.'}</p>
    <div class="tabs"><button data-tab="signin" class="${t === 'signin' ? 'on' : ''}">Sign in</button><button data-tab="create" class="${t === 'create' ? 'on' : ''}">Create account</button></div>
    ${errLine()}
    ${t === 'signin' ? `
      <form data-form="login" class="aform">
        ${field('Username or email', 'login', 'text', 'autocomplete="username" required autofocus')}
        ${field('Password', 'password', 'password', 'autocomplete="current-password" required')}
        <div class="row"><button type="button" class="linkish" data-tab="forgot">Forgot your password?</button><span class="spacer"></span><button data-close type="button">Cancel</button><button class="primary" ${v.busy ? 'disabled' : ''}>Sign in</button></div>
      </form>` : `
      <form data-form="register" class="aform">
        ${field('Username', 'username', 'text', 'autocomplete="username" required minlength="3" maxlength="20" pattern="[A-Za-z0-9_\\-]{3,20}" title="3–20 letters, digits, - or _" autofocus')}
        ${field('Email (for password resets)', 'email', 'email', 'autocomplete="email" required maxlength="254"')}
        ${field('Password (at least 8 characters)', 'password', 'password', 'autocomplete="new-password" required minlength="8" maxlength="200"')}
        <p class="dim">Your username appears next to your boss name in multiplayer games. Your multiplayer games on this browser will move into your account.</p>
        <div class="row" style="justify-content:flex-end"><button data-close type="button">Cancel</button><button class="primary" ${v.busy ? 'disabled' : ''}>Create account</button></div>
      </form>`}`;
}

function section(id, title, body) {
  const open = v.section === id;
  return `<div class="asection ${open ? 'open' : ''}"><button class="ahead" data-section="${id}">${title}<span>${open ? '▾' : '▸'}</span></button>${open ? `<div class="abody">${body}</div>` : ''}</div>`;
}

function signedInBody() {
  const devices = v.devices
    ? `<div class="devlist">${v.devices.map((d) => `<div class="dev"><span><b>${esc(d.label || 'Browser')}</b>${d.current ? ' <span class="badge mine">this one</span>' : ''}<br><span class="dim">signed in ${new Date(d.createdAt).toLocaleDateString()} · last seen ${ago(d.lastSeen)}</span></span>${d.current ? '' : `<button class="small" data-rmdev="${esc(d.id)}">Sign out</button>`}</div>`).join('')}</div>
       ${v.devices.length > 1 ? '<div class="row" style="margin-top:8px"><button data-logout-others>Sign out all other browsers</button></div>' : ''}`
    : '<div class="dim">Loading…</div>';
  const del = v.form.confirmName ?? '';
  return `
    <h2 style="margin-bottom:6px">${esc(account.username)} <a class="small" style="font-weight:400;color:var(--accent)" href="u/${encodeURIComponent(account.username)}">Your profile →</a></h2>
    <div class="dim" style="margin-bottom:12px">${esc(account.email)}${account.emailVerified ? ' · verified' : ` · not verified yet <button class="small" data-resend ${v.busy ? 'disabled' : ''}>Send the link again</button>`}</div>
    ${errLine()}
    ${section('username', 'Change username', `
      <form data-form="username" class="aform">
        ${field('New username', 'username', 'text', `required minlength="3" maxlength="20" pattern="[A-Za-z0-9_\\-]{3,20}" placeholder="${esc(account.username)}"`)}
        ${field('Password', 'password', 'password', 'autocomplete="current-password" required')}
        <p class="dim">Every game you're in shows the new name straight away, and your old name is free for anyone to take. You can rename 3 times a day.</p>
        <div class="row" style="justify-content:flex-end"><button class="primary" ${v.busy ? 'disabled' : ''}>Rename</button></div>
      </form>`)}
    ${section('email', 'Change email', `
      <form data-form="email" class="aform">
        ${field('New email', 'email', 'email', 'autocomplete="email" required maxlength="254"')}
        ${field('Password', 'password', 'password', 'autocomplete="current-password" required')}
        <p class="dim">We'll send a link to the new address. Your account keeps using ${esc(account.email)} until you click it.</p>
        ${noMail()}
        <div class="row" style="justify-content:flex-end"><button class="primary" ${v.busy ? 'disabled' : ''}>Send link</button></div>
      </form>`)}
    ${section('password', 'Change password', `
      <form data-form="password" class="aform">
        ${field('Current password', 'current', 'password', 'autocomplete="current-password" required')}
        ${field('New password (at least 8 characters)', 'next', 'password', 'autocomplete="new-password" required minlength="8" maxlength="200"')}
        <p class="dim">Your other browsers will be signed out.</p>
        <div class="row" style="justify-content:flex-end"><button class="primary" ${v.busy ? 'disabled' : ''}>Change password</button></div>
      </form>`)}
    ${section('devices', 'Browsers signed in', devices)}
    ${section('delete', 'Delete account', `
      <form data-form="delete" class="aform">
        <p>This deletes <b>${esc(account.username)}</b> and signs out every browser. Lobbies you host are closed, and in running games the AI takes over your bosses. Your username becomes free for anyone. <b>This can't be undone.</b></p>
        ${field('Password', 'password', 'password', 'autocomplete="current-password" required')}
        ${field(`Type <b>${esc(account.username)}</b> to confirm`, 'confirmName', 'text', 'autocomplete="off" required')}
        <label class="check"><input type="checkbox" name="wipeLocal" ${v.form.wipeLocal === false ? '' : 'checked'}> Also delete the saved games on this browser</label>
        <div class="row" style="justify-content:flex-end"><button type="button" data-section="delete">Keep my account</button><button class="danger" ${v.busy || del !== account.username ? 'disabled' : ''}>Delete account</button></div>
      </form>`)}
    <div class="row" style="margin-top:14px"><button data-logout>Sign out</button><span class="spacer"></span>${account.admin ? '<a class="button" href="admin">Admin</a>' : ''}<button class="primary" data-close>Close</button></div>`;
}

function draw() {
  if (!v) return;
  let wrap = document.querySelector('.modal-bg.acct');
  const focused = document.activeElement?.name;
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'modal-bg acct';
    document.body.appendChild(wrap);
    document.addEventListener('keydown', onKey);
  }
  wrap.innerHTML = `<div class="modal acctmodal">${account.signedIn && v.tab !== 'reset' ? signedInBody() : signedOutBody()}</div>`;
  if (focused) wrap.querySelector(`input[name="${focused}"]`)?.focus();
  bind(wrap);
}

async function run(fn) {
  v.busy = true; v.error = ''; draw();
  try { await fn(); } catch (e) { if (v) v.error = e.message || 'Something went wrong'; }
  if (v) { v.busy = false; draw(); }
}

// After sign-out or deletion this browser starts again as a fresh anonymous player.
async function becomeAnonymous(deleted = false) {
  rotateKey();
  ctx.onSignedOut?.({ deleted });
  await refreshAccount();
  ctx.onChange?.();
}

function bind(wrap) {
  wrap.querySelectorAll('[data-close]').forEach((b) => (b.onclick = close));
  wrap.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { v.tab = b.dataset.tab; v.error = ''; v.form = {}; v.sent = false; draw(); }));
  wrap.querySelectorAll('[data-section]').forEach((b) => (b.onclick = (e) => {
    e.preventDefault();
    v.section = v.section === b.dataset.section ? null : b.dataset.section; v.error = ''; v.form = {};
    if (v.section === 'devices') { v.devices = null; api('GET', 'account/devices').then((r) => { if (v) { v.devices = r.devices; draw(); } }).catch((err) => { if (v) { v.error = err.message; draw(); } }); }
    draw();
  }));
  wrap.querySelectorAll('input').forEach((el) => (el.oninput = el.onchange = () => {
    v.form[el.name] = el.type === 'checkbox' ? el.checked : el.value;
    if (el.name === 'confirmName') { const btn = wrap.querySelector('[data-form="delete"] .danger'); if (btn) btn.disabled = v.busy || el.value !== account.username; }
  }));
  wrap.querySelectorAll('form').forEach((f) => (f.onsubmit = (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    const kind = f.dataset.form;
    run(async () => {
      if (kind === 'login' || kind === 'register') {
        Object.assign(account, await api('POST', `account/${kind}`, d));
        ctx.toast(kind === 'login' ? `Signed in as ${account.username}.` : `Welcome, ${account.username}.`);
        const c = ctx;
        close();
        Promise.resolve(c.onSignedIn?.()).catch(() => {}).finally(() => c.onChange?.());
      } else if (kind === 'forgot') {
        await api('POST', 'account/forgot', d);
        v.form.email = d.email; v.sent = true;
      } else if (kind === 'reset') {
        Object.assign(account, await api('POST', 'account/reset', { token: v.token, password: d.password }));
        close();
        ctx.toast(`Password set. You're signed in as ${account.username}.`);
        ctx.onChange?.();
      } else if (kind === 'email') {
        await api('POST', 'account/email', d);
        ctx.toast(`Check ${d.email} for a link to confirm it.`);
        v.section = null; v.form = {};
      } else if (kind === 'username') {
        Object.assign(account, await api('POST', 'account/username', d));
        ctx.toast(`You're now ${account.username}.`);
        v.section = null; v.form = {}; ctx.onChange?.();
      } else if (kind === 'password') {
        await api('POST', 'account/password', d);
        ctx.toast('Password changed. Your other browsers were signed out.');
        v.section = null; v.form = {};
      } else if (kind === 'delete') {
        if (d.confirmName !== account.username) throw new Error('Type your username exactly to confirm');
        await api('POST', 'account/delete', { password: d.password });
        if (d.wipeLocal) ctx.clearLocalSaves?.();
        close();
        ctx.toast('Your account was deleted.');
        await becomeAnonymous(true);
      }
    });
  }));
  wrap.querySelectorAll('[data-rmdev]').forEach((b) => (b.onclick = () => run(async () => {
    await api('POST', `account/devices/${b.dataset.rmdev}/remove`);
    v.devices = (await api('GET', 'account/devices')).devices;
  })));
  wrap.querySelector('[data-resend]')?.addEventListener('click', () => run(async () => {
    await api('POST', 'account/resend-verify');
    ctx.toast(`Sent a new link to ${account.email}.`);
  }));
  wrap.querySelector('[data-logout-others]')?.addEventListener('click', () => run(async () => {
    await api('POST', 'account/logout-others');
    v.devices = (await api('GET', 'account/devices')).devices;
    ctx.toast('Signed out your other browsers.');
  }));
  wrap.querySelector('[data-logout]')?.addEventListener('click', () => run(async () => {
    await api('POST', 'account/logout');
    close();
    ctx.toast('Signed out.');
    await becomeAnonymous();
  }));
}
