import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_RULES } from './racing.ts';

// Each step runs once per database, in order. Add new steps at the end and never edit an old one.
const STEPS = [
  `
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
  `,
  `
  ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'cashier', 'admin'));
  ALTER TABLE users ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE races ADD COLUMN void INTEGER NOT NULL DEFAULT 0;
  -- Printed for customers. The code is the barcode.
  CREATE TABLE tickets (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    race_id INTEGER NOT NULL REFERENCES races(id),
    cashier_id INTEGER NOT NULL REFERENCES users(id),
    sold_at INTEGER NOT NULL,
    -- Set once, when the winnings or the refund are handed over.
    paid_at INTEGER,
    paid_by INTEGER REFERENCES users(id),
    cancelled INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX tickets_cashier ON tickets (cashier_id, id);
  -- The same bets table, with a status for cancelled bets, and the ticket a bet was printed on.
  CREATE TABLE bets_new (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    race_id INTEGER NOT NULL REFERENCES races(id),
    type TEXT NOT NULL CHECK (type IN ('WIN', 'PLACE', 'EXACTA')),
    first INTEGER NOT NULL,
    second INTEGER,
    stake INTEGER NOT NULL CHECK (stake > 0),
    odds INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'WON', 'LOST', 'VOID')),
    paid INTEGER NOT NULL DEFAULT 0,
    placed_at INTEGER NOT NULL,
    ticket_id INTEGER REFERENCES tickets(id)
  );
  INSERT INTO bets_new SELECT *, NULL FROM bets;
  DROP TABLE bets;
  ALTER TABLE bets_new RENAME TO bets;
  CREATE INDEX bets_user ON bets (user_id, id);
  CREATE INDEX bets_race ON bets (race_id);
  CREATE INDEX bets_ticket ON bets (ticket_id);
  CREATE INDEX bets_open ON bets (user_id, race_id) WHERE status = 'OPEN';
  -- The rules from one race onwards, until the next row takes over. See lib/schedule.ts.
  CREATE TABLE programmes (
    first_id INTEGER PRIMARY KEY,
    starts_at INTEGER NOT NULL,
    betting INTEGER NOT NULL,
    results INTEGER NOT NULL,
    paused INTEGER NOT NULL DEFAULT 0,
    card TEXT NOT NULL
  );
  CREATE TABLE admin_log (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    admin TEXT NOT NULL,
    action TEXT NOT NULL
  );
  `,
  `
  -- Tickets are sold by players from their own accounts. There are no separate cashiers.
  ALTER TABLE tickets RENAME COLUMN cashier_id TO user_id;
  ALTER TABLE tickets DROP COLUMN paid_by;
  UPDATE users SET role = 'player' WHERE role = 'cashier';
  `,
  `
  -- Money sent by Telebirr or CBE. It becomes credits once an admin has accepted it.
  CREATE TABLE deposits (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    method TEXT NOT NULL CHECK (method IN ('telebirr', 'cbe')),
    amount INTEGER NOT NULL CHECK (amount > 0),
    reference TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'REFUSED')),
    credited INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    sent_at INTEGER NOT NULL,
    decided_at INTEGER,
    -- Last, so that lists never have to read past it.
    screenshot BLOB,
    CHECK (reference IS NOT NULL OR screenshot IS NOT NULL)
  );
  CREATE INDEX deposits_user ON deposits (user_id, id);
  CREATE INDEX deposits_reference ON deposits (reference);
  -- One payment can't be turned into credits twice.
  CREATE UNIQUE INDEX deposits_once ON deposits (reference) WHERE status = 'ACCEPTED';
  CREATE INDEX deposits_waiting ON deposits (id) WHERE status = 'PENDING';
  `,
  `
  -- The same bets table, with one more kind of bet.
  CREATE TABLE bets_new (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    race_id INTEGER NOT NULL REFERENCES races(id),
    type TEXT NOT NULL CHECK (type IN ('WIN', 'PLACE', 'QUINELLA', 'EXACTA')),
    first INTEGER NOT NULL,
    second INTEGER,
    stake INTEGER NOT NULL CHECK (stake > 0),
    odds INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'WON', 'LOST', 'VOID')),
    paid INTEGER NOT NULL DEFAULT 0,
    placed_at INTEGER NOT NULL,
    ticket_id INTEGER REFERENCES tickets(id)
  );
  INSERT INTO bets_new SELECT * FROM bets;
  DROP TABLE bets;
  ALTER TABLE bets_new RENAME TO bets;
  CREATE INDEX bets_user ON bets (user_id, id);
  CREATE INDEX bets_race ON bets (race_id);
  CREATE INDEX bets_ticket ON bets (ticket_id);
  CREATE INDEX bets_open ON bets (user_id, race_id) WHERE status = 'OPEN';
  `,
];

export function openDatabase(file: string) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const version = () => Number(db.prepare('PRAGMA user_version').get()!.user_version);
  if (version() < STEPS.length) {
    transaction(db, () => {
      // Read again inside the transaction, in case another process has just done it.
      for (let step = version(); step < STEPS.length; step++) db.exec(STEPS[step]);
      const { betting, results, ...card } = DEFAULT_RULES;
      db.prepare('INSERT OR IGNORE INTO programmes VALUES (0, 0, ?, ?, 0, ?)').run(betting, results, JSON.stringify(card));
      db.exec(`PRAGMA user_version = ${STEPS.length}`);
    });
  }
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
