// Finished games on profiles. Multiplayer results are recorded straight from the room (the server
// ran the game). Solo results come from uploaded saves and count only after the server replays the
// game from its setup and order log and gets the same ending (src/engine/replay.js).
import { Worker } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { replayable } from '../src/engine/replay.js';
import { resultFor, soloSetupProblem, asResult } from './result-row.mjs';
import { evaluate, BY_ID, TIERS } from '../src/engine/achievements.js';

const REPLAY_TIMEOUT = 30_000;

// Why a finished solo game won't count, in words for the end-of-game screen.
export const REASONS = {
  hotseat: "Hotseat games don't count toward profiles.",
  'no order log': 'This game was started before games were recorded for profiles.',
  'no setup': 'This game was started before games were recorded for profiles.',
  'recorded under another engine version': 'The game rules changed while this game was being played, so it can’t be checked.',
};

// One solo result per account per game setup (setup includes the seed): finishing copies of the
// same game (exports, imports) never counts twice.
export const soloRef = (setup) => `solo:${createHash('sha256').update(JSON.stringify(setup)).digest('hex').slice(0, 24)}`;

export class Results {
  // accountOf: owner hash -> account id or null
  constructor(store, log = () => {}, { accountOf = () => null, workerUrl = new URL('./replay-worker.mjs', import.meta.url) } = {}) {
    this.s = store.s;
    this.log = log;
    this.accountOf = accountOf;
    this.workerUrl = workerUrl;
    this.worker = null;
    this.waiting = new Map();
    this.nextId = 1;
    this.draining = null;
  }

  insert(accountId, ref, mode, r, at = Date.now()) {
    this.s.insertResult.run(accountId, ref, mode, r.scenario, r.timeLimit, r.difficulty, r.players, r.humans, r.seat, r.bossName, r.face,
      r.won ? 1 : 0, r.rank, r.weeks, r.score, JSON.stringify(r.tally), JSON.stringify(r.summary), at);
  }

  // ---------- achievements ----------

  // Re-runs every achievement over the account's games and stores anything new (with the game
  // that first earned it). Cheap: one account has a few hundred results at most.
  award(accountId) {
    const rows = this.forAccount(accountId).reverse();   // oldest first
    const { earned } = evaluate(rows.map(asResult));
    for (const e of earned) {
      const row = rows[e.index];
      this.s.insertAchievement.run(accountId, e.id, e.tier, row.id, row.finished_at);
    }
  }

  // At startup: thresholds or the list may have changed since the last run.
  awardAll() { for (const { account_id: a } of this.s.accountsWithResults.all()) this.award(a); }

  // What one result earned, for the end-of-game note: [{ id, tier, name }].
  earnedBy(resultId) {
    if (!resultId) return [];
    return this.s.resultAchievements.all(resultId).filter((a) => BY_ID[a.achievement])
      .map((a) => ({ id: a.achievement, tier: a.tier, name: BY_ID[a.achievement].name + (a.tier ? ` (${TIERS[a.tier - 1]})` : '') }));
  }

  // The signed-in player's result in a multiplayer game, for its end-of-game note.
  multiStatus(accountId, gameId) {
    const r = this.s.resultIdByRef.get(accountId, `mp:${gameId}`);
    return r ? { status: 'recorded', achievements: this.earnedBy(r.id) } : { status: 'none' };
  }

  // ---------- multiplayer ----------

  // After each turn: a result for every account seat that's out, or everyone once the game is over.
  // Already-recorded seats are left alone (an elimination is final).
  recordRoom(room) {
    const g = room.game;
    if (!g || room.settings?.imported) return;
    const accounts = room.seats.map((st) => (st.type === 'human' && st.key_hash ? this.accountOf(st.key_hash) : null));
    const ref = `mp:${room.id}`;
    g.players.forEach((p, i) => {
      if (!accounts[i] || !(g.over || !p.alive)) return;
      if (this.s.hasResult.get(accounts[i], ref)) return;
      this.insert(accounts[i], ref, 'multi', resultFor(g, i, accounts));
      this.award(accounts[i]);
    });
  }

  // The host rolled the game back: results recorded after that point no longer happened.
  redoRoom(room) {
    const accounts = new Set(room.seats.map((st) => (st.type === 'human' && st.key_hash ? this.accountOf(st.key_hash) : null)).filter(Boolean));
    this.s.deleteGameResults.run(`mp:${room.id}`);   // their achievements go with them (cascade)
    for (const a of accounts) this.award(a);           // and come back from whatever still qualifies
    this.recordRoom(room);
  }

  // ---------- solo ----------

  // Called for every uploaded save; only finished games matter. The obvious refusals are decided at
  // once, the rest wait for a replay.
  submitSolo(accountId, saveId, state) {
    if (!state?.over || this.s.getJob.get(accountId, saveId)) return;
    const now = Date.now();
    const why = replayable(state) || soloSetupProblem(state.setup);
    if (why) { this.s.insertJob.run(accountId, saveId, null, 'rejected', why, now, now); return; }
    if (this.s.hasResult.get(accountId, soloRef(state.setup))) { this.s.insertJob.run(accountId, saveId, null, 'duplicate', null, now, now); return; }
    this.s.insertJob.run(accountId, saveId, JSON.stringify(state), 'pending', null, now, null);
    this.drain();
  }

  // { status: 'none' | 'pending' | 'recorded' | 'rejected' | 'duplicate', reason?, message? }
  soloStatus(accountId, saveId) {
    const j = this.s.getJob.get(accountId, saveId);
    if (!j) return { status: 'none' };
    return {
      status: j.status,
      ...(j.reason ? { reason: j.reason, message: REASONS[j.reason] || "This game couldn't be checked, so it isn't on your profile." } : {}),
      ...(j.status === 'recorded' ? { achievements: this.earnedBy(j.result_id) } : {}),
    };
  }

  // Works through pending replays one at a time. Returns a promise that settles when the queue is
  // empty (tests wait on it).
  drain() {
    if (this.draining) return this.draining;
    // Cleared in .finally, which always runs after this assignment (a loop with nothing to do
    // finishes synchronously, and clearing inside it would leave the queue marked busy forever).
    this.draining = (async () => {
      for (let job; (job = this.s.nextJob.get());) await this.runJob(job);
    })().finally(() => { this.draining = null; });
    return this.draining;
  }

  async runJob(job) {
    let state, out;
    try { state = JSON.parse(job.state); } catch { state = null; }
    if (!state) out = { ok: false, reason: 'unreadable save' };
    else {
      try { out = await this.replayInWorker(state); } catch (e) { out = { ok: false, reason: e.message }; }
    }
    const now = Date.now();
    if (out.ok) {
      const ref = soloRef(state.setup);
      const dup = !!this.s.hasResult.get(job.account_id, ref);
      if (!dup) { this.insert(job.account_id, ref, 'solo', out.result, now); this.award(job.account_id); }
      const id = dup ? null : this.s.resultIdByRef.get(job.account_id, ref)?.id ?? null;
      this.s.finishJob.run(dup ? 'duplicate' : 'recorded', null, id, now, job.account_id, job.save_id);
    } else {
      this.s.finishJob.run('rejected', out.reason, null, now, job.account_id, job.save_id);
      this.log(`solo result ${job.save_id} rejected: ${out.reason}`);
    }
  }

  replayInWorker(state) {
    if (!this.worker) {
      this.worker = new Worker(this.workerUrl);
      this.worker.unref();
      this.worker.on('message', (m) => { const w = this.waiting.get(m.id); if (w) { this.waiting.delete(m.id); w.ok(m); } });
      const fail = (e) => { for (const w of this.waiting.values()) w.fail(e); this.waiting.clear(); this.worker = null; };
      this.worker.on('error', fail);
      this.worker.on('exit', () => fail(new Error('replay worker stopped')));
    }
    const id = this.nextId++;
    const w = this.worker;
    return new Promise((ok, fail) => {
      const timer = setTimeout(() => { this.waiting.delete(id); w.terminate(); fail(new Error('replay took too long')); }, REPLAY_TIMEOUT);
      this.waiting.set(id, { ok: (m) => { clearTimeout(timer); ok(m); }, fail: (e) => { clearTimeout(timer); fail(e); } });
      w.postMessage({ id, state });
    });
  }

  // ---------- reading ----------

  forAccount(accountId) {
    return this.s.accountResults.all(accountId).map((r) => ({ ...r, won: !!r.won, tally: JSON.parse(r.tally), summary: JSON.parse(r.summary) }));
  }

  async close() { if (this.worker) { const w = this.worker; this.worker = null; await w.terminate(); } }
}
