// Player list, leaderboard and statistics over a small store.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { openStore } from '../server/store.mjs';
import { Results } from '../server/results.mjs';
import { Stats, MIN_RATE_GAMES } from '../server/stats.mjs';

const dirs = [], stores = [];
after(() => { for (const s of stores) s.close(); for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'kh-stats-')); dirs.push(dir);
  const store = openStore(dir); stores.push(store);
  const results = new Results(store);
  const account = (name, created = Date.now()) => {
    const id = randomBytes(8).toString('hex');
    store.s.insertAccount.run(id, name, `${name}@example.test`, 'x', `acct:${id}`, created, created);
    return id;
  };
  let n = 0;
  // a minimal finished game for one account
  const game = (acct, { won = false, difficulty = 1, scenario = 'wealth', at = Date.now(), mode = 'solo' } = {}) => {
    const standings = Array.from({ length: 6 }, (_, s) => ({ seat: s, name: `B${s}`, rank: s + 1, alive: true, color: '#fff', face: null, score: 0 }));
    results.insert(acct, `solo:${n++}`, mode, {
      mode, scenario, timeLimit: 26, difficulty, players: 6, humans: 1, seat: 0, bossName: 'Vex', face: 'fixer',
      won, rank: won ? 1 : 3, weeks: 26, score: 10, tally: {}, summary: { standings, rankLog: [] },
    }, at);
  };
  return { store, results, stats: new Stats(store), account, game };
}

test('leaderboard: players with games only; sorts, search, the win-rate minimum, paging', () => {
  const { stats, account, game } = setup();
  const a = account('alpha'), b = account('bravo'), c = account('charlie_x');
  account('nogames');
  for (let i = 0; i < 6; i++) game(a, { won: i < 3 });   // 3 of 6
  for (let i = 0; i < 2; i++) game(b, { won: true });    // 2 of 2, too few games for the rate board
  game(c, { at: Date.now() + 1000 });                    // most recent
  const wins = stats.leaderboard();
  assert.deepEqual(wins.players.map((p) => p.username), ['alpha', 'bravo', 'charlie_x']);
  assert.equal(wins.total, 3, 'accounts without finished games are not listed');
  assert.deepEqual(wins.players[0], { place: 1, username: 'alpha', face: 'fixer', games: 6, wins: 3, winRate: 50, weeks: 156, achievements: 0, lastFinished: wins.players[0].lastFinished });
  assert.deepEqual(stats.leaderboard({ sort: 'rate' }).players.map((p) => p.username), ['alpha'], `rate needs ${MIN_RATE_GAMES} games`);
  assert.equal(stats.leaderboard({ sort: 'recent' }).players[0].username, 'charlie_x');
  assert.equal(stats.leaderboard({ sort: 'games' }).players[0].username, 'alpha');
  assert.deepEqual(stats.leaderboard({ q: 'AV' }).players.map((p) => p.username), ['bravo'], 'search ignores case');
  assert.equal(stats.leaderboard({ q: '_' }).total, 1, 'LIKE wildcards are matched literally');
  assert.equal(stats.leaderboard({ sort: 'nonsense' }).sort, 'wins');
  const page2 = stats.leaderboard({ offset: 2 });
  assert.equal(page2.players[0].place, 3); assert.equal(page2.more, false);
});

test('anonymous play counts: validated, once per game', () => {
  const { stats } = setup();
  const p = { kind: 'start', mode: 'solo', seed: 7, scenario: 'wealth', timeLimit: 26, difficulty: 2 };
  assert.equal(stats.recordPlay(p), true);
  assert.equal(stats.recordPlay(p), false);
  assert.equal(stats.recordPlay({ ...p, kind: 'finish', weeks: 26 }), true);
  for (const bad of [{ ...p, kind: 'x' }, { ...p, mode: 'online' }, { ...p, scenario: 'nope' }, { ...p, timeLimit: 3 }, { ...p, difficulty: 9 }, { ...p, seed: 'a' }, null]) {
    assert.equal(stats.recordPlay(bad), false);
  }
  const s = stats.publicStats();
  assert.equal(s.browser.started, 1); assert.equal(s.browser.finished, 1);
  assert.equal(s.days.at(-1).local, 1);
  assert.deepEqual(s.picks.scenarios, [{ scenario: 'wealth', games: 1 }]);
  assert.deepEqual(s.picks.difficulties, [{ difficulty: 2, games: 1 }]);
});

test('public statistics have no account details; admin statistics do', () => {
  const { stats, results, account, game } = setup();
  const a = account('alpha'), b = account('bravo', Date.now() - 20 * 86400e3);
  game(a, { won: true, difficulty: 0 }); game(b, { difficulty: 3 });
  results.award(a); results.award(b);
  const s = stats.publicStats();
  assert.deepEqual(s.players, { registered: 2, withGames: 2, activeThisWeek: 2 });
  assert.deepEqual(s.difficulty.map((r) => [r.difficulty, r.games, r.wins]), [[0, 1, 1], [3, 1, 0]]);
  assert.equal(s.recent.length, 2);
  assert.ok(s.achievements.common.some((x) => x.id === 'open-for-business' && x.players === 2 && x.rarity === 100));
  assert.ok(!JSON.stringify(s).includes('example.test'));
  const ad = stats.adminStats({ mail: 'log' });
  assert.deepEqual(ad.accounts.map((x) => [x.username, x.email, x.games, x.wins]), [['alpha', 'alpha@example.test', 1, 1], ['bravo', 'bravo@example.test', 1, 0]]);
  assert.equal(ad.signupsByWeek.reduce((t, w) => t + w.n, 0), 2);
  assert.equal(ad.server.mail, 'log');
});
