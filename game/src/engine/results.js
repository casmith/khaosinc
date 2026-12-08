// Turning a game into profile results. Pure: used by the rooms (multiplayer), the replay worker
// (solo), and the browser (what a guest's game would have earned).
import { ranks, score } from './rules.js';
import { SCENARIOS, TIME_LIMITS, BOSS_FACES } from './data.js';
import { evaluate } from './achievements.js';

// Final place of every player. The living rank by scenario score; the eliminated rank below
// everyone who outlasted them (bosses out in the same week share a place). The winner is always
// 1st, and nobody else is.
export function places(game) {
  const live = ranks(game);
  return game.players.map((p) => {
    let r = p.alive ? live[p.id]
      : 1 + game.players.filter((q) => q.id !== p.id && (q.alive || (q.outTurn ?? 0) > (p.outTurn ?? 0))).length;
    if (game.over && game.winner !== null) r = p.id === game.winner ? 1 : Math.max(2, r);
    return r;
  });
}

// One seat's result. accounts: seat -> account id (human seats), for linking standings.
export function resultFor(game, seat, accounts = []) {
  const pl = game.players[seat];
  const place = places(game);
  const humans = game.players.filter((p) => p.human).length;
  return {
    scenario: game.scenario, timeLimit: game.timeLimit, difficulty: game.difficulty,
    players: game.players.length, humans, seat,
    bossName: pl.name, face: pl.face ?? null,
    won: game.over && game.winner === seat,
    rank: place[seat],
    // weeks played: an eliminated boss went out during week outTurn; a finished game's last
    // resolved week is turn - 1.
    weeks: pl.alive ? game.turn - 1 : pl.outTurn,
    score: pl.alive ? score(game, seat) : null,
    tally: { ...pl.stats },
    summary: {
      standings: game.players.map((p, i) => ({
        seat: i, name: p.name, face: p.face ?? null, color: p.color, human: !!p.human, account: accounts[i] ?? null,
        rank: place[i], alive: p.alive, outTurn: p.outTurn ?? null, outBy: p.outBy ?? null,
      })),
      // ranks per week, one array per week (the rankings chart in-game shows the same)
      rankLog: (game.rankLog || []).map((e) => e.r),
      winner: game.over ? game.winner : null,
    },
  };
}

// Why a solo game's setup doesn't count, or null. Only setups the new-game screen can make:
// otherwise a real replay against one weak rival would count as a win.
export function soloSetupProblem(setup) {
  if (!setup || typeof setup !== 'object') return 'no setup';
  if (setup.humans > 1) return 'hotseat';
  if (setup.humans !== 1 || (setup.playerCount ?? 6) !== 6 || setup.ai != null) return 'not a standard game';
  if (!SCENARIOS[setup.scenario]) return 'unknown scenario';
  if (!TIME_LIMITS.includes(setup.timeLimit)) return 'unknown game length';
  if (![0, 1, 2, 3].includes(setup.difficulty)) return 'unknown difficulty';
  if (!Array.isArray(setup.names) || setup.names.length > 1 || setup.names.some((n) => typeof n !== 'string' || n.length > 40)) return 'bad boss name';
  if (!Array.isArray(setup.faces) || setup.faces.length > 1 || setup.faces.some((f) => !BOSS_FACES.includes(f))) return 'bad portrait';
  return null;
}

// A results table row (results.forAccount) in the shape achievement checks read.
export const asResult = (row) => ({
  won: !!row.won, rank: row.rank, weeks: row.weeks, difficulty: row.difficulty, scenario: row.scenario, timeLimit: row.time_limit,
  mode: row.mode, humans: row.humans, players: row.players, seat: row.seat, tally: row.tally,
  standings: row.summary.standings, rankLog: row.summary.rankLog,
});

// What a game would earn for a brand-new account (this game is its whole history): the
// achievements to show a guest on the final report. [{ id, tier }]
export function wouldEarn(game, seat, mode = 'solo', accounts = []) {
  const r = resultFor(game, seat, accounts);
  return evaluate([{ ...r, mode, standings: r.summary.standings, rankLog: r.summary.rankLog }]).earned.map(({ id, tier }) => ({ id, tier }));
}
