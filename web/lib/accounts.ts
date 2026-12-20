import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { getHouse } from './house.ts';

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export type Role = 'player' | 'admin';
export const SESSION_DAYS = 30;
const MAX_FAILURES = 8;
const FAILURE_WINDOW = 10 * 60_000;

export const isUsername = (name: string) => /^[A-Za-z0-9_]{3,20}$/.test(name);

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt, 64)).toString('hex')}`;
}

async function checkPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await derive(password, salt, 64), hash);
}

/** Returns the new user's id, or null if the name is taken. */
export async function createUser(db: DatabaseSync, name: string, password: string, now: number) {
  const hash = await hashPassword(password);
  const row = db
    .prepare(
      'INSERT INTO users (name, password, balance, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id',
    )
    .get(name, hash, getHouse(db).startBalance, now);
  return row ? Number(row.id) : null;
}

export async function verifyUser(db: DatabaseSync, name: string, password: string, now: number) {
  db.prepare('DELETE FROM login_failures WHERE at < ?').run(now - FAILURE_WINDOW);
  const failures = db.prepare('SELECT count(*) AS n FROM login_failures WHERE name = ?').get(name)!;
  if (Number(failures.n) >= MAX_FAILURES) return { error: 'locked' as const };

  const user = db.prepare('SELECT id, password, blocked FROM users WHERE name = ?').get(name);
  // Hash something even for unknown names, so response time does not reveal which names exist.
  const ok = user ? await checkPassword(password, String(user.password)) : (await hashPassword(password), false);
  if (!user || !ok) {
    db.prepare('INSERT INTO login_failures VALUES (?, ?)').run(name, now);
    return { error: 'wrong' as const };
  }
  db.prepare('DELETE FROM login_failures WHERE name = ?').run(name);
  if (user.blocked) return { error: 'blocked' as const };
  return { id: Number(user.id) };
}

export function createSession(db: DatabaseSync, userId: number, now: number) {
  const token = randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hashToken(token), userId, now + SESSION_DAYS * 86_400_000);
  return token;
}

export function deleteSession(db: DatabaseSync, token: string) {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

export function sessionUserId(db: DatabaseSync, token: string, now: number) {
  const row = db.prepare('SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?').get(hashToken(token), now);
  return row ? Number(row.user_id) : null;
}

export function getUser(db: DatabaseSync, id: number) {
  const row = db.prepare('SELECT id, name, balance, role FROM users WHERE id = ? AND blocked = 0').get(id);
  return row
    ? { id: Number(row.id), name: String(row.name), balance: Number(row.balance), role: row.role as Role }
    : null;
}

/** Gives an account a new random password, signs it out everywhere, and returns the password. */
export async function resetPassword(db: DatabaseSync, id: number) {
  const password = randomBytes(9).toString('base64url');
  db.prepare('UPDATE users SET password = ? WHERE id = ?').run(await hashPassword(password), id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM login_failures WHERE name = (SELECT name FROM users WHERE id = ?)').run(id);
  return password;
}
