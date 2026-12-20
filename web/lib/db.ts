import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password TEXT NOT NULL,
    balance INTEGER NOT NULL CHECK (balance >= 0),
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS login_failures (
    name TEXT NOT NULL COLLATE NOCASE,
    at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS login_failures_name ON login_failures (name, at);
  -- Races that have bets, kept exactly as they were offered.
  CREATE TABLE IF NOT EXISTS races (
    id INTEGER PRIMARY KEY,
    data TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS bets (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    race_id INTEGER NOT NULL REFERENCES races(id),
    type TEXT NOT NULL CHECK (type IN ('WIN', 'PLACE', 'EXACTA')),
    first INTEGER NOT NULL,
    second INTEGER,
    stake INTEGER NOT NULL CHECK (stake > 0),
    odds INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'WON', 'LOST')),
    paid INTEGER NOT NULL DEFAULT 0,
    placed_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS bets_user ON bets (user_id, id);
  CREATE INDEX IF NOT EXISTS bets_open ON bets (user_id, race_id) WHERE status = 'OPEN';
`;

export function openDatabase(file: string) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  return db;
}

/** Runs work in one transaction. Nothing is saved if it throws. */
export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = work();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/** The secret that decides every race. Made once and kept in the database unless RACE_SECRET is set. */
export function raceSecret(db: DatabaseSync) {
  if (process.env.RACE_SECRET) return process.env.RACE_SECRET;
  db.prepare("INSERT OR IGNORE INTO settings VALUES ('race_secret', ?)").run(randomBytes(32).toString('hex'));
  return String(db.prepare("SELECT value FROM settings WHERE key = 'race_secret'").get()!.value);
}

// Kept on globalThis so that hot reloads in development reuse one connection.
const store = globalThis as typeof globalThis & { greyhouseDb?: DatabaseSync };

export function getDb() {
  if (!store.greyhouseDb) {
    const file = process.env.DATABASE_FILE ?? path.join(process.cwd(), 'data', 'greyhouse.db');
    mkdirSync(path.dirname(file), { recursive: true });
    store.greyhouseDb = openDatabase(file);
  }
  return store.greyhouseDb;
}
