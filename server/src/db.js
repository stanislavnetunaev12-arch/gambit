import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultDataDir = path.resolve(__dirname, '..', 'data');

const requestedPath = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(defaultDataDir, 'chess-trainer.db');

fs.mkdirSync(path.dirname(requestedPath), { recursive: true });

export const dbPath = requestedPath;
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nickname TEXT NOT NULL,
    token TEXT NOT NULL UNIQUE,
    rating INTEGER NOT NULL DEFAULT 1200,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS puzzles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    fen TEXT NOT NULL,
    side_to_move TEXT NOT NULL CHECK (side_to_move IN ('w', 'b')),
    theme TEXT NOT NULL CHECK (theme IN ('tactics', 'pawn_endgame', 'rook_endgame')),
    difficulty INTEGER NOT NULL CHECK (difficulty BETWEEN 1 AND 3),
    rating INTEGER NOT NULL,
    solution TEXT NOT NULL,
    hint TEXT NOT NULL,
    explanation TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    puzzle_id INTEGER NOT NULL REFERENCES puzzles(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'in_progress'
      CHECK (status IN ('in_progress', 'solved', 'failed', 'abandoned')),
    current_fen TEXT NOT NULL,
    move_index INTEGER NOT NULL DEFAULT 0,
    moves TEXT NOT NULL DEFAULT '[]',
    success INTEGER,
    time_spent INTEGER,
    rating_delta INTEGER NOT NULL DEFAULT 0,
    started_at TEXT NOT NULL,
    finished_at TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_attempts_user_status
    ON attempts(user_id, status);
  CREATE INDEX IF NOT EXISTS idx_attempts_user_finished
    ON attempts(user_id, finished_at DESC);
  CREATE INDEX IF NOT EXISTS idx_puzzles_filter
    ON puzzles(theme, difficulty);
`);

export function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
