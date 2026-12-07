// Rebuild a game from its setup and order log. The engine is deterministic (all randomness comes
// from the game's own seeded generator), so the same setup and decisions give the same game.
// The server uses this to check finished solo games before they count on a profile.
import { newGame, resolveTurn, ENGINE_VERSION } from './rules.js';
import { applyOrders } from './view.js';
import { planAI } from './ai.js';

// Why a game can't be replayed, or null if it can.
export function replayable(game) {
  if (!game || typeof game !== 'object') return 'no game';
  if (!game.setup || typeof game.setup !== 'object') return 'no setup';
  if (!Array.isArray(game.orderLog)) return 'no order log';
  if (game.engine !== ENGINE_VERSION) return 'recorded under another engine version';
  return null;
}

// Replays every turn up to (not including) `toTurn`. Throws if the log doesn't fit (entries for
// a turn other than the one being played, or not enough turns).
export const MAX_REPLAY_TURNS = 1000;
export function replay(setup, log, toTurn) {
  if (!Number.isInteger(toTurn) || toTurn < 1 || toTurn > MAX_REPLAY_TURNS) throw new Error('bad turn count');
  if (!Array.isArray(log)) throw new Error('no order log');
  const g = newGame({ ...setup, record: true });
  let i = 0;
  while (g.turn < toTurn && !g.over) {
    const t = g.turn;
    if (i < log.length && log[i].t < t) throw new Error(`log entry for turn ${log[i].t} out of order`);
    for (; i < log.length && log[i].t === t; i++) {
      const e = log[i];
      if (!Number.isInteger(e.p) || !g.players[e.p]) throw new Error('bad player in log');
      if (e.ai) planAI(g, e.p); else applyOrders(g, e.p, e.o);
    }
    resolveTurn(g);
  }
  if (g.turn !== toTurn) throw new Error(`replay ended at turn ${g.turn}, expected ${toTurn}`);
  return g;
}

// The parts of a game that decide its outcome and every stat drawn from it. Two games with the
// same outcome() string ended the same way.
export function outcome(game) {
  return JSON.stringify({
    turn: game.turn, over: game.over, winner: game.winner, rng: game.rng,
    players: game.players.map((p) => ({ alive: p.alive, cash: p.cash, points: p.points, stats: p.stats, outTurn: p.outTurn ?? null, outBy: p.outBy ?? null })),
    owners: game.districts.map((d) => d.owner),
    crews: game.crews.map((c) => [c.id, c.owner, c.type, c.district, c.force]),
    rankLog: game.rankLog,
  });
}

// Replays a finished (or in-progress) game and checks it ends exactly as claimed.
// Returns { ok: true, game } with the server's own copy, or { ok: false, reason }.
export function verify(claimed) {
  const why = replayable(claimed);
  if (why) return { ok: false, reason: why };
  let g;
  try { g = replay(claimed.setup, claimed.orderLog, claimed.turn); } catch (e) { return { ok: false, reason: e.message }; }
  if (outcome(g) !== outcome(claimed)) return { ok: false, reason: 'replay does not match' };
  return { ok: true, game: g };
}
