// Replays finished solo games off the main thread (a long game takes about half a second) and
// returns the human seat's result if the replay matches.
import { parentPort } from 'node:worker_threads';
import { verify } from '../src/engine/replay.js';
import { resultFor } from './result-row.mjs';

parentPort.on('message', ({ id, state }) => {
  let out;
  try {
    const v = verify(state);
    if (!v.ok) out = { ok: false, reason: v.reason };
    else if (!v.game.over) out = { ok: false, reason: 'not finished' };
    else {
      const seat = v.game.players.findIndex((p) => p.human);
      out = { ok: true, result: resultFor(v.game, seat) };
    }
  } catch (e) {
    out = { ok: false, reason: `replay failed: ${e.message}` };
  }
  parentPort.postMessage({ id, ...out });
});
