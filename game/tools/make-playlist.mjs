// Writes music/playlist.json from the audio files in game/music (natural sort: 2, 3, ... 10).
// Run after adding/removing tracks: node tools/make-playlist.mjs
import { readdirSync, writeFileSync } from 'node:fs';
const dir = new URL('../music/', import.meta.url);
const tracks = readdirSync(dir)
  .filter((f) => /\.(mp3|ogg|m4a|wav|flac)$/i.test(f))
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
writeFileSync(new URL('playlist.json', dir), JSON.stringify(tracks, null, 1) + '\n');
console.log(`${tracks.length} tracks:`, tracks.join(', '));
