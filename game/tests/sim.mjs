// Headless all-AI simulation for balance checks: node tests/sim.mjs [games] [turns]
import { newGame, resolveTurn, score } from '../src/engine/rules.js';
import { planAI } from '../src/engine/ai.js';
const N = +process.argv[2] || 5, T = +process.argv[3] || 104;
const wins = {};
for (let g = 0; g < N; g++) {
  const game = newGame({ seed: (process.env.SEED0 ? +process.env.SEED0 : 1000) + g, scenario: 'territory', timeLimit: T, humans: 0, difficulty: 2 });
  let raids = 0, fights = 0;
  while (!game.over) {
    for (const p of game.players) planAI(game, p.id);
    resolveTurn(game);
    raids += game.events.filter((e) => e.text.startsWith('Raid')).length;
    fights += game.combats.reduce((s, c) => s + c.hits.length, 0);
  }
  const summary = game.players.map((p) => `${p.name.slice(0, 8)}:${p.alive ? '' : 'X'}d${score(game, p.id)} $${p.cash} c${game.crews.filter((c) => c.owner === p.id).length}`).join(' | ');
  console.log(`game ${g} turn ${game.turn} winner ${game.winner} raids ${raids} hits ${fights}\n  ${summary}`);
  wins[game.winner] = (wins[game.winner] || 0) + 1;
}
console.log(wins);
