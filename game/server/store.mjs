// SQLite persistence (node:sqlite, no dependencies).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';

export const HISTORY_KEEP = 30;

export function openStore(dataDir) {
  mkdirSync(dataDir, { recursive: true });
  // The database was called blacktide.db before the rename; carry it (and its WAL files) over once.
  const file = join(dataDir, 'khaos.db'), old = join(dataDir, 'blacktide.db');
  if (!existsSync(file) && existsSync(old)) for (const ext of ['', '-wal', '-shm']) if (existsSync(old + ext)) renameSync(old + ext, file + ext);
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS games (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      settings TEXT NOT NULL,
      status TEXT NOT NULL,            -- lobby | playing | paused | over
      host_seat INTEGER NOT NULL DEFAULT 0,
      password_hash TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS game_state (
      game_id TEXT PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
      turn INTEGER NOT NULL,
      state TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS turn_history (
      game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
      turn INTEGER NOT NULL,
      state TEXT NOT NULL,
      PRIMARY KEY (game_id, turn)
    );
    CREATE TABLE IF NOT EXISTS seats (
      game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
      seat INTEGER NOT NULL,
      type TEXT NOT NULL,              -- human | ai
      name TEXT,
      token_hash TEXT,
      key_hash TEXT,
      caretaker INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (game_id, seat)
    );
    CREATE TABLE IF NOT EXISTS drafts (
      game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
      seat INTEGER NOT NULL,
      turn INTEGER NOT NULL,
      orders TEXT NOT NULL,
      done INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (game_id, seat)
    );
    CREATE TABLE IF NOT EXISTS chat (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
      from_seat INTEGER NOT NULL,
      to_seats TEXT NOT NULL,          -- JSON array, empty = everyone
      text TEXT NOT NULL,
      turn INTEGER NOT NULL,
      at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS chat_game ON chat(game_id, id);
    CREATE INDEX IF NOT EXISTS seats_key ON seats(key_hash);
    -- Every device's token for a seat (a signed-in player may have the same seat open on several
    -- browsers). seats.token_hash stays as the "seat is claimed" marker.
    CREATE TABLE IF NOT EXISTS seat_tokens (
      token_hash TEXT PRIMARY KEY,
      game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
      seat INTEGER NOT NULL,
      key_hash TEXT,                   -- the browser it was issued to, so signing out revokes it
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS seat_tokens_seat ON seat_tokens(game_id, seat);
    CREATE INDEX IF NOT EXISTS seat_tokens_key ON seat_tokens(key_hash);
    -- Accounts. Seats and saves are keyed by an "owner hash": sha256(browser key) for anonymous
    -- players, accounts.owner_hash (random, never sent to clients) for signed-in ones.
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      email_verified INTEGER NOT NULL DEFAULT 0,
      password_hash TEXT NOT NULL,
      owner_hash TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL,
      password_changed_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS devices (
      key_hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      label TEXT,
      created_at INTEGER NOT NULL,
      last_seen INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS devices_account ON devices(account_id);
    -- Single-player/hotseat saves of signed-in players (the browser keeps its own copy). A deleted
    -- save keeps a tombstone so another browser's copy isn't uploaded again.
    CREATE TABLE IF NOT EXISTS saves (
      owner_hash TEXT NOT NULL,
      id TEXT NOT NULL,
      summary TEXT NOT NULL,
      state TEXT,
      turn INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER,
      PRIMARY KEY (owner_hash, id)
    );
    -- Finished games, one row per account per game, for profiles (and later achievements).
    -- game_ref: 'mp:<game id>' or 'solo:<hash of the game's setup>'.
    CREATE TABLE IF NOT EXISTS results (
      id INTEGER PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      game_ref TEXT NOT NULL,
      mode TEXT NOT NULL,              -- solo | multi
      scenario TEXT NOT NULL,
      time_limit INTEGER NOT NULL,
      difficulty INTEGER NOT NULL,
      players INTEGER NOT NULL,
      humans INTEGER NOT NULL,
      seat INTEGER NOT NULL,
      boss_name TEXT NOT NULL,
      face TEXT,
      won INTEGER NOT NULL,
      rank INTEGER NOT NULL,
      weeks INTEGER NOT NULL,
      score INTEGER,
      tally TEXT NOT NULL,
      summary TEXT NOT NULL,
      finished_at INTEGER NOT NULL,
      UNIQUE (account_id, game_ref)
    );
    CREATE INDEX IF NOT EXISTS results_account ON results(account_id, finished_at);
    CREATE INDEX IF NOT EXISTS results_game ON results(game_ref);
    -- Finished solo games waiting for (or done with) a server replay. state is cleared once checked.
    CREATE TABLE IF NOT EXISTS result_jobs (
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      save_id TEXT NOT NULL,
      state TEXT,
      status TEXT NOT NULL,            -- pending | recorded | rejected | duplicate
      reason TEXT,
      created_at INTEGER NOT NULL,
      done_at INTEGER,
      PRIMARY KEY (account_id, save_id)
    );
    -- Achievements earned (src/engine/achievements.js). tier: 0 for plain ones, 1-3 for tiered.
    -- result_id is the game that first earned it; if that result goes (a rollback), so does this,
    -- and it's awarded again from whatever still qualifies.
    CREATE TABLE IF NOT EXISTS achievements (
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      achievement TEXT NOT NULL,
      tier INTEGER NOT NULL DEFAULT 0,
      result_id INTEGER NOT NULL REFERENCES results(id) ON DELETE CASCADE,
      earned_at INTEGER NOT NULL,
      PRIMARY KEY (account_id, achievement, tier)
    );
    CREATE INDEX IF NOT EXISTS achievements_result ON achievements(result_id);
    -- Games played in the browser (solo and hotseat), counted anonymously: no player key, account
    -- or address, just the settings. ref is a hash of the game's seed and settings, so a game is
    -- counted once however often its page is reloaded.
    CREATE TABLE IF NOT EXISTS plays (
      kind TEXT NOT NULL,              -- start | finish
      ref TEXT NOT NULL,
      mode TEXT NOT NULL,              -- solo | hotseat
      scenario TEXT NOT NULL,
      time_limit INTEGER NOT NULL,
      difficulty INTEGER NOT NULL,
      weeks INTEGER,
      at INTEGER NOT NULL,
      PRIMARY KEY (kind, ref)
    );
    CREATE INDEX IF NOT EXISTS plays_at ON plays(kind, at);
    CREATE TABLE IF NOT EXISTS auth_tokens (
      token_hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      purpose TEXT NOT NULL,           -- reset | verify
      email TEXT,
      expires_at INTEGER NOT NULL,
      used_at INTEGER
    );
  `);
  // Added with achievements: the result a solo replay produced, to report what it earned.
  if (!db.prepare('PRAGMA table_info(result_jobs)').all().some((c) => c.name === 'result_id')) db.exec('ALTER TABLE result_jobs ADD COLUMN result_id INTEGER');
  // Added after the first release: the portrait a human seat picked.
  if (!db.prepare('PRAGMA table_info(seats)').all().some((c) => c.name === 'face')) db.exec('ALTER TABLE seats ADD COLUMN face TEXT');

  const q = (sql) => db.prepare(sql);
  const s = {
    insertGame: q(`INSERT INTO games (id, name, code, settings, status, host_seat, password_hash, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    getGame: q('SELECT * FROM games WHERE id = ?'),
    getByCode: q('SELECT * FROM games WHERE code = ?'),
    setStatus: q('UPDATE games SET status = ?, updated_at = ? WHERE id = ?'),
    setHost: q('UPDATE games SET host_seat = ?, updated_at = ? WHERE id = ?'),
    touch: q('UPDATE games SET updated_at = ? WHERE id = ?'),
    deleteGame: q('DELETE FROM games WHERE id = ?'),
    openGames: q(`SELECT * FROM games WHERE status = 'lobby' ORDER BY created_at DESC LIMIT 100`),
    myGames: q(`SELECT g.*, s.seat AS my_seat FROM games g JOIN seats s ON s.game_id = g.id
                WHERE s.key_hash = ? ORDER BY g.updated_at DESC LIMIT 100`),
    saveState: q(`INSERT INTO game_state (game_id, turn, state) VALUES (?, ?, ?)
                  ON CONFLICT(game_id) DO UPDATE SET turn = excluded.turn, state = excluded.state`),
    getState: q('SELECT * FROM game_state WHERE game_id = ?'),
    pushHistory: q('INSERT OR REPLACE INTO turn_history (game_id, turn, state) VALUES (?, ?, ?)'),
    pruneHistory: q('DELETE FROM turn_history WHERE game_id = ? AND turn <= ?'),
    listHistory: q('SELECT turn FROM turn_history WHERE game_id = ? ORDER BY turn DESC'),
    getHistory: q('SELECT state FROM turn_history WHERE game_id = ? AND turn = ?'),
    dropHistoryAfter: q('DELETE FROM turn_history WHERE game_id = ? AND turn > ?'),
    upsertSeat: q(`INSERT INTO seats (game_id, seat, type, name, token_hash, key_hash, caretaker, face) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT(game_id, seat) DO UPDATE SET type = excluded.type, name = excluded.name,
                   token_hash = excluded.token_hash, key_hash = excluded.key_hash, caretaker = excluded.caretaker, face = excluded.face`),
    getSeats: q('SELECT * FROM seats WHERE game_id = ? ORDER BY seat'),
    upsertDraft: q(`INSERT INTO drafts (game_id, seat, turn, orders, done) VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(game_id, seat) DO UPDATE SET turn = excluded.turn, orders = excluded.orders, done = excluded.done`),
    getDrafts: q('SELECT * FROM drafts WHERE game_id = ?'),
    clearDrafts: q('DELETE FROM drafts WHERE game_id = ?'),
    addChat: q('INSERT INTO chat (game_id, from_seat, to_seats, text, turn, at) VALUES (?, ?, ?, ?, ?, ?)'),
    getChat: q('SELECT * FROM chat WHERE game_id = ? ORDER BY id DESC LIMIT 300'),

    // seat tokens
    addSeatToken: q('INSERT OR IGNORE INTO seat_tokens (token_hash, game_id, seat, key_hash, created_at) VALUES (?, ?, ?, ?, ?)'),
    getSeatTokens: q('SELECT token_hash, seat, key_hash FROM seat_tokens WHERE game_id = ? ORDER BY created_at'),
    deleteSeatTokensForKey: q('DELETE FROM seat_tokens WHERE key_hash = ?'),
    deviceKeys: q('SELECT key_hash FROM devices WHERE account_id = ?'),
    clearSeatTokens: q('DELETE FROM seat_tokens WHERE game_id = ? AND seat = ?'),
    deleteSeatToken: q('DELETE FROM seat_tokens WHERE token_hash = ?'),
    gamesOfOwner: q('SELECT DISTINCT game_id FROM seats WHERE key_hash = ?'),
    repointSeats: q('UPDATE seats SET key_hash = ? WHERE key_hash = ?'),

    // accounts
    insertAccount: q(`INSERT INTO accounts (id, username, email, email_verified, password_hash, owner_hash, created_at, password_changed_at)
                      VALUES (?, ?, ?, 0, ?, ?, ?, ?)`),
    accountById: q('SELECT * FROM accounts WHERE id = ?'),
    accountByUsername: q('SELECT * FROM accounts WHERE username = ?'),
    accountByEmail: q('SELECT * FROM accounts WHERE email = ?'),
    accountByOwner: q('SELECT id, username FROM accounts WHERE owner_hash = ?'),
    accountForDevice: q('SELECT a.* FROM devices d JOIN accounts a ON a.id = d.account_id WHERE d.key_hash = ?'),
    setUsername: q('UPDATE accounts SET username = ? WHERE id = ?'),
    setPassword: q('UPDATE accounts SET password_hash = ?, password_changed_at = ? WHERE id = ?'),
    deleteAccount: q('DELETE FROM accounts WHERE id = ?'),
    upsertDevice: q(`INSERT INTO devices (key_hash, account_id, label, created_at, last_seen) VALUES (?, ?, ?, ?, ?)
                     ON CONFLICT(key_hash) DO UPDATE SET account_id = excluded.account_id, label = excluded.label, last_seen = excluded.last_seen`),
    touchDevice: q('UPDATE devices SET last_seen = ? WHERE key_hash = ?'),
    listDevices: q('SELECT key_hash, label, created_at, last_seen FROM devices WHERE account_id = ? ORDER BY last_seen DESC'),
    deleteDevice: q('DELETE FROM devices WHERE key_hash = ?'),
    deleteOtherDevices: q('DELETE FROM devices WHERE account_id = ? AND key_hash != ?'),
    setEmail: q('UPDATE accounts SET email = ?, email_verified = 1 WHERE id = ?'),
    setVerified: q('UPDATE accounts SET email_verified = 1 WHERE id = ?'),

    // saves
    insertResult: q(`INSERT INTO results (account_id, game_ref, mode, scenario, time_limit, difficulty, players, humans, seat, boss_name, face,
                       won, rank, weeks, score, tally, summary, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                     ON CONFLICT(account_id, game_ref) DO NOTHING`),
    hasResult: q('SELECT 1 FROM results WHERE account_id = ? AND game_ref = ?'),
    deleteGameResults: q('DELETE FROM results WHERE game_ref = ?'),
    accountResults: q('SELECT * FROM results WHERE account_id = ? ORDER BY finished_at DESC, id DESC'),
    insertJob: q(`INSERT INTO result_jobs (account_id, save_id, state, status, reason, created_at, done_at) VALUES (?, ?, ?, ?, ?, ?, ?)
                  ON CONFLICT(account_id, save_id) DO NOTHING`),
    getJob: q('SELECT status, reason, result_id FROM result_jobs WHERE account_id = ? AND save_id = ?'),
    resultIdByRef: q('SELECT id FROM results WHERE account_id = ? AND game_ref = ?'),
    accountsWithResults: q('SELECT DISTINCT account_id FROM results'),
    insertAchievement: q(`INSERT INTO achievements (account_id, achievement, tier, result_id, earned_at) VALUES (?, ?, ?, ?, ?)
                          ON CONFLICT(account_id, achievement, tier) DO NOTHING`),
    accountAchievements: q('SELECT achievement, tier, earned_at FROM achievements WHERE account_id = ?'),
    resultAchievements: q('SELECT achievement, tier FROM achievements WHERE result_id = ? ORDER BY achievement, tier'),
    achievementCounts: q('SELECT achievement, tier, COUNT(*) AS n FROM achievements GROUP BY achievement, tier'),
    countPlayers: q('SELECT COUNT(DISTINCT account_id) AS n FROM results'),
    nextJob: q(`SELECT account_id, save_id, state FROM result_jobs WHERE status = 'pending' ORDER BY created_at LIMIT 1`),
    finishJob: q('UPDATE result_jobs SET status = ?, reason = ?, result_id = ?, state = NULL, done_at = ? WHERE account_id = ? AND save_id = ?'),
    listSaves: q('SELECT id, summary, turn, updated_at, deleted_at FROM saves WHERE owner_hash = ? ORDER BY updated_at DESC'),
    getSave: q('SELECT * FROM saves WHERE owner_hash = ? AND id = ?'),
    upsertSave: q(`INSERT INTO saves (owner_hash, id, summary, state, turn, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, NULL)
                   ON CONFLICT(owner_hash, id) DO UPDATE SET summary = excluded.summary, state = excluded.state, turn = excluded.turn,
                   updated_at = excluded.updated_at, deleted_at = NULL`),
    tombstoneSave: q(`INSERT INTO saves (owner_hash, id, summary, state, turn, updated_at, deleted_at) VALUES (?, ?, '{}', NULL, 0, ?, ?)
                      ON CONFLICT(owner_hash, id) DO UPDATE SET state = NULL, deleted_at = excluded.deleted_at`),
    countLiveSaves: q('SELECT COUNT(*) AS n FROM saves WHERE owner_hash = ? AND deleted_at IS NULL'),
    deleteOwnerSaves: q('DELETE FROM saves WHERE owner_hash = ?'),
    pruneTombstones: q('DELETE FROM saves WHERE deleted_at IS NOT NULL AND deleted_at < ?'),

    // reset / verify tokens (stored as sha256)
    insertAuthToken: q('INSERT INTO auth_tokens (token_hash, account_id, purpose, email, expires_at) VALUES (?, ?, ?, ?, ?)'),
    getAuthToken: q('SELECT * FROM auth_tokens WHERE token_hash = ?'),
    useAuthToken: q('UPDATE auth_tokens SET used_at = ? WHERE token_hash = ?'),
    dropUnusedTokens: q('DELETE FROM auth_tokens WHERE account_id = ? AND purpose = ? AND used_at IS NULL'),
    pruneAuthTokens: q('DELETE FROM auth_tokens WHERE expires_at < ? OR used_at < ?'),
  };

  return {
    db,
    s,
    tx(fn) {
      db.exec('BEGIN');
      try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    close() { db.close(); },
  };
}
