import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { getUser, SESSION_DAYS, sessionUserId, type Role } from './accounts.ts';
import { settleBets } from './betting.ts';
import { getDb } from './db.ts';

export const SESSION_COOKIE = 'greyhouse_session';
/** Held between giving a phone number and typing in the code sent to it. */
export const SIGN_UP_COOKIE = 'greyhouse_sign_up';

export async function setSessionCookie(token: string) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_DAYS * 86_400,
  });
}

/** The signed-in user, with any finished bets paid first so the balance is current. */
export const currentUser = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  const now = Date.now();
  const id = await sessionUserId(db, token, now);
  if (id === null) return null;
  await settleBets(db, now, id);
  return getUser(db, id);
});

async function requireRole(role: Role) {
  const user = await currentUser();
  if (!user) redirect('/login');
  if (user.role !== role) notFound();
  return user;
}

/** For every admin page and action. Anyone else is sent to sign in, or told there is no such page. */
export const requireAdmin = () => requireRole('admin');
/** For selling, checking and paying tickets. Admins run the house, so they don't bet against it. */
export const requirePlayer = () => requireRole('player');
