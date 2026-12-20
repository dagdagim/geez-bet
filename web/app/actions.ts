'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createSession, createUser, deleteSession, getUser, isUsername, verifyUser } from '@/lib/accounts';
import { getDb } from '@/lib/db';
import { getHouse } from '@/lib/house';
import { SESSION_COOKIE, setSessionCookie } from '@/lib/session';

export type FormState = { error?: string; message?: string; name?: string; at?: number };

const text = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
};

export async function register(_: FormState, form: FormData): Promise<FormState> {
  const name = text(form, 'name').trim();
  const password = text(form, 'password');
  if (!(await getHouse(await getDb())).registration) return { name, error: 'New accounts are closed at the moment.' };
  if (!isUsername(name)) {
    return { name, error: 'Use 3 to 20 letters, numbers or underscores for your username.' };
  }
  if (password.length < 8 || password.length > 200) {
    return { name, error: 'Your password needs at least 8 characters.' };
  }
  if (form.get('adult') !== 'on') return { name, error: 'You must be 18 or over to play.' };

  const db = await getDb();
  const id = await createUser(db, name, password, Date.now());
  if (id === null) return { name, error: 'That username is taken. Try another.' };
  await setSessionCookie(await createSession(db, id, Date.now()));
  redirect('/');
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const name = text(form, 'name').trim().slice(0, 20);
  const password = text(form, 'password').slice(0, 200);
  const db = await getDb();
  const result = await verifyUser(db, name, password, Date.now());
  if (result.error) {
    return {
      name,
      error: {
        locked: 'Too many attempts. Wait 10 minutes and try again.',
        blocked: 'This account is blocked. Please contact us.',
        wrong: 'That username and password don’t match.',
      }[result.error],
    };
  }
  await setSessionCookie(await createSession(db, result.id, Date.now()));
  redirect((await getUser(db, result.id))!.role === 'admin' ? '/admin' : '/');
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await deleteSession(await getDb(), token);
  jar.delete(SESSION_COOKIE);
  redirect('/');
}
