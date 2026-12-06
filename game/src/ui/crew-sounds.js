// Battle sounds, per crew. Each event maps to either the name of a built-in synth effect (the `sfx`
// table in art.js) or an audio file URL such as 'src/ui/sounds/road-trolls-attack.ogg' (files under
// src/ui/sounds/ are served with the game). null means silence.
//
// Events:
//   windup  the attack wind-up frame
//   attack  the strike itself (shot, swing, punch, spell)
//   hurt    this crew takes damage
//   evade   this crew dodges an attack while laying low
//   fall    this crew is wiped out
//
// Crews not listed in CREW_SOUNDS, and events a crew leaves out, use the defaults for its attack type.
import { sfx, soundOn } from './art.js';

export const EVENTS = ['windup', 'attack', 'hurt', 'evade', 'fall'];

const COMMON = { windup: null, hurt: 'hurt', evade: 'whoosh', fall: 'fall' };
export const ATTACK_DEFAULTS = {
  gun: { windup: 'cock', attack: 'shot' },
  melee: { windup: 'whoosh', attack: 'slash' },
  fist: { attack: 'punch' },
  magic: { windup: 'charge', attack: 'zap' },
};

export const CREW_SOUNDS = {
  // 'road-trolls': { attack: 'src/ui/sounds/road-trolls-attack.ogg', hurt: 'src/ui/sounds/troll-grunt.ogg' },
};

export function soundsFor(type, attack = 'gun') {
  return { ...COMMON, ...ATTACK_DEFAULTS[attack], ...CREW_SOUNDS[type] };
}

const clips = new Map();
export function playSound(ref) {
  if (!ref || !soundOn) return;
  if (typeof sfx[ref] === 'function') return sfx[ref]();
  if (!clips.has(ref)) clips.set(ref, new Audio(ref));
  const a = clips.get(ref).cloneNode();
  a.volume = 0.7;
  a.play().catch(() => {});
}
