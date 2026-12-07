// Multiplayer client: identity, HTTP API, live event stream.
// All URLs are relative so the game works behind any hostname or sub-path.

const KEY = 'khaos-key';
const NAME = 'khaos-name';
const SEATS = 'khaos-seats';

export function playerKey() {
  let k = localStorage.getItem(KEY);
  if (!k) {
    k = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(KEY, k);
  }
  return k;
}

// Signing out (or deleting the account) gives the browser a fresh anonymous identity: the old key
// was the account's, and its seat tokens are revoked on the server anyway.
export function rotateKey() {
  localStorage.removeItem(KEY);
  localStorage.removeItem(SEATS);
  return playerKey();
}

export const playerName = () => localStorage.getItem(NAME) || '';
export const setPlayerName = (n) => localStorage.setItem(NAME, String(n).slice(0, 20));
export const playerFace = () => localStorage.getItem('khaos-face') || '';
export const setPlayerFace = (f) => localStorage.setItem('khaos-face', f);

const seats = () => JSON.parse(localStorage.getItem(SEATS) || '{}');
export const seatFor = (gameId) => seats()[gameId] || null;
export function saveSeat(gameId, info) { const s = seats(); s[gameId] = info; localStorage.setItem(SEATS, JSON.stringify(s)); }
export function forgetSeat(gameId) { const s = seats(); delete s[gameId]; localStorage.setItem(SEATS, JSON.stringify(s)); }

export async function api(method, path, body, token) {
  const r = await fetch(`api/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Player-Key': playerKey(), ...(token ? { 'X-Seat-Token': token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(data.error || `Request failed (${r.status})`); e.status = r.status; e.data = data; throw e; }
  return data;
}

// A seat in one game: wraps the API calls and the server-sent event stream.
export class Session {
  constructor(gameId, token, seat, handlers) {
    Object.assign(this, { gameId, token, seat, handlers, es: null, opened: false });
  }

  call(method, action, body) { return api(method, `games/${this.gameId}${action}`, body, this.token); }
  state() { return this.call('GET', '/state'); }
  draft(orders) { return this.call('POST', '/draft', { orders }); }
  done(orders) { return this.call('POST', '/done', { orders }); }
  chat(to, text) { return this.call('POST', '/chat', { to, text }); }
  host(action, body = {}) { return this.call('POST', `/${action}`, body); }
  exportUrl() { return `api/games/${this.gameId}/export?token=${encodeURIComponent(this.token)}`; }

  connect() {
    this.close();
    const es = new EventSource(`api/games/${this.gameId}/events?token=${encodeURIComponent(this.token)}`);
    this.es = es;
    const on = (ev, fn) => es.addEventListener(ev, (e) => fn(JSON.parse(e.data || '{}')));
    on('meta', (m) => this.handlers.onMeta?.(m));
    on('turn', (t) => this.handlers.onTurn?.(t));
    on('chat', (c) => this.handlers.onChat?.(c));
    on('closed', (c) => { this.close(); this.handlers.onClosed?.(c.reason); });
    on('restart', () => this.handlers.onRestart?.());
    // Every reconnect after the first resyncs full state, so a dropped stream never loses anything.
    es.onopen = () => { if (this.opened) this.handlers.onReconnect?.(); this.opened = true; };
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) this.handlers.onClosed?.('disconnected'); };
  }

  close() { this.es?.close(); this.es = null; this.opened = false; }
}
