// Deterministic, serializable RNG (mulberry32). State lives in game.rng so saves replay exactly.
export function nextRandom(game) {
  let t = (game.rng = (game.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// 1..n inclusive; n < 1 is treated as 1.
export function roll(game, n) {
  n = Math.max(1, Math.floor(n));
  return 1 + Math.floor(nextRandom(game) * n);
}

export function chance(game, pct) {
  return nextRandom(game) * 100 < pct;
}

export function pick(game, arr) {
  return arr[Math.floor(nextRandom(game) * arr.length)];
}

export function shuffle(game, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(game) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
