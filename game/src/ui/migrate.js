import { createSaves } from './saves.js';

// The game was called Blacktide before; move its saved browser state (save game, seats, name,
// portrait, music settings) to the new keys once. Imported first so other modules see the new keys.
for (const k of ['save', 'bosses', 'music', 'key', 'name', 'seats', 'face']) {
  const old = localStorage.getItem(`blacktide-${k}`);
  if (old !== null && localStorage.getItem(`khaos-${k}`) === null) localStorage.setItem(`khaos-${k}`, old);
  if (old !== null) localStorage.removeItem(`blacktide-${k}`);
}

// Before save slots there was one save, `khaos-save`; it becomes a slot of its own.
try { createSaves(localStorage).migrateLegacy(); } catch (e) { console.warn('Could not move the old saved game into a slot:', e); }
