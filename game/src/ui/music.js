// Background music: plays the tracks in music/ in order, looping the playlist.
// Settings persist in localStorage. Browsers block audio until the first user gesture,
// so start() is called from a click handler (e.g. "Take the city").

const KEY = 'blacktide-music';
const saved = JSON.parse(localStorage.getItem(KEY) || '{}');

export const music = {
  tracks: [],
  index: saved.index ?? 0,
  enabled: saved.enabled ?? true,
  volume: saved.volume ?? 0.5,
  started: false,
  audio: new Audio(),
  onchange: null, // UI hook to refresh the track label
};

const a = music.audio;
a.preload = 'auto';
a.volume = music.volume;
a.addEventListener('ended', () => next());
// A broken file shouldn't stall the playlist.
a.addEventListener('error', () => { if (music.tracks.length > 1) setTimeout(next, 500); });

function persist() {
  localStorage.setItem(KEY, JSON.stringify({ index: music.index, enabled: music.enabled, volume: music.volume }));
}

async function loadPlaylist() {
  if (music.tracks.length) return;
  try {
    const r = await fetch('music/playlist.json', { cache: 'no-cache' });
    if (r.ok) music.tracks = await r.json();
  } catch { /* fall through */ }
  if (!music.tracks.length) {
    // Fallback: scrape a server directory listing (python http.server provides one).
    try {
      const html = await (await fetch('music/')).text();
      music.tracks = [...html.matchAll(/href="([^"]+\.(?:mp3|ogg|m4a|wav|flac))"/gi)]
        .map((m) => decodeURIComponent(m[1]))
        .sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
    } catch { /* no music available */ }
  }
  if (music.index >= music.tracks.length) music.index = 0;
}

function load(i) {
  if (!music.tracks.length) return;
  music.index = ((i % music.tracks.length) + music.tracks.length) % music.tracks.length;
  a.src = `music/${encodeURIComponent(music.tracks[music.index])}`;
  persist();
  music.onchange?.(); // track changed: refresh labels
}

function play() {
  if (!music.enabled || !music.tracks.length) return;
  if (!a.src) load(music.index);
  a.play().catch(() => { /* blocked until a user gesture; start() retries */ });
}

export async function start() {
  await loadPlaylist();
  music.started = true;
  play();
  music.onchange?.();
}

export function next() { load(music.index + 1); play(); }
export function prev() {
  // Like most players: restart the current track unless we're near its beginning.
  if (a.currentTime > 3) { a.currentTime = 0; return; }
  load(music.index - 1); play();
}

export function setEnabled(on) {
  music.enabled = on;
  if (on) play(); else a.pause();
  persist();
}

export function setVolume(v) {
  music.volume = Math.max(0, Math.min(1, v));
  a.volume = music.volume;
  persist();
}

export function trackLabel() {
  if (!music.tracks.length) return 'No music';
  const name = music.tracks[music.index].replace(/\.[^.]+$/, '');
  return `Track ${music.index + 1}/${music.tracks.length} · ${name}`;
}
