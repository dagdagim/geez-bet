import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { logCredits } from './credit-log.ts';
import type { Queries } from './db.ts';
import { getHouse } from './house.ts';

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export type Role = 'player' | 'admin';
export const SESSION_DAYS = 30;
const MAX_FAILURES = 8;
const FAILURE_WINDOW = 10 * 60_000;

export const isUsername = (name: string) => /^[A-Za-z0-9_]{3,20}$/.test(name);

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt, 64)).toString('hex')}`;
}

async function checkPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await derive(password, salt, 64), hash);
}

/** Returns the new user's id, or null if the name is taken. */
export const createUser = async (db: Queries, name: string, password: string, now: number) =>
  insertUser(db, name, await hashPassword(password), null, now);

/** Returns the new user's id, or null if the name or phone number is taken. */
export async function insertUser(db: Queries, name: string, passwordHash: string, phone: string | null, now: number) {
  const start = (await getHouse(db)).startBalance;
  const row = await db.get(
    `INSERT INTO users (name, password, phone, balance, created_at) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT DO NOTHING RETURNING id`,
    name, passwordHash, phone, start, now,
  );
  if (row) await logCredits(db, Number(row.id), now, start, 'START', null, 'Credits a new account starts with');
  return row ? Number(row.id) : null;
}

export async function verifyUser(db: Queries, name: string, password: string, now: number) {
  await db.run('DELETE FROM login_failures WHERE at < $1', now - FAILURE_WINDOW);
  const failures = (await db.get('SELECT count(*) AS n FROM login_failures WHERE lower(name) = lower($1)', name))!;
  if (Number(failures.n) >= MAX_FAILURES) return { error: 'locked' as const };

  const user = await db.get('SELECT id, password, blocked FROM users WHERE lower(name) = lower($1)', name);
  // Hash something even for unknown names, so response time does not reveal which names exist.
  const ok = user ? await checkPassword(password, String(user.password)) : (await hashPassword(password), false);
  if (!user || !ok) {
    await db.run('INSERT INTO login_failures VALUES ($1, $2)', name, now);
    return { error: 'wrong' as const };
  }
  await db.run('DELETE FROM login_failures WHERE lower(name) = lower($1)', name);
  if (user.blocked) return { error: 'blocked' as const };
  return { id: Number(user.id) };
}

export async function createSession(db: Queries, userId: number, now: number) {
  const token = randomBytes(32).toString('base64url');
  await db.run('DELETE FROM sessions WHERE expires_at < $1', now);
  await db.run('INSERT INTO sessions VALUES ($1, $2, $3)', hashToken(token), userId, now + SESSION_DAYS * 86_400_000);
  return token;
}

export async function deleteSession(db: Queries, token: string) {
  await db.run('DELETE FROM sessions WHERE token_hash = $1', hashToken(token));
}

export async function sessionUserId(db: Queries, token: string, now: number) {
  const row = await db.get('SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > $2', hashToken(token), now);
  return row ? Number(row.user_id) : null;
}

export async function getUser(db: Queries, id: number) {
  const row = await db.get('SELECT id, name, balance, role FROM users WHERE id = $1 AND NOT blocked', id);
  return row
    ? { id: Number(row.id), name: String(row.name), balance: Number(row.balance), role: row.role as Role }
    : null;
}

/** Gives an account a new random password, signs it out everywhere, and returns the password. */
export async function resetPassword(db: Queries, id: number) {
  const password = randomBytes(9).toString('base64url');
  await db.run('UPDATE users SET password = $1 WHERE id = $2', await hashPassword(password), id);
  await db.run('DELETE FROM sessions WHERE user_id = $1', id);
  await db.run('DELETE FROM login_failures WHERE lower(name) = (SELECT lower(name) FROM users WHERE id = $1)', id);
  return password;
}
