import { cookies } from 'next/headers';
import { cache } from 'react';
import { getUser, SESSION_DAYS, sessionUserId } from './accounts.ts';
import { settleBets } from './betting.ts';
import { getDb } from './db.ts';

export const SESSION_COOKIE = 'greyhouse_session';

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
  const db = getDb();
  const now = Date.now();
  const id = sessionUserId(db, token, now);
  if (id === null) return null;
  settleBets(db, id, now);
  return getUser(db, id);
});
