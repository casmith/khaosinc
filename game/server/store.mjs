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
  `);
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
