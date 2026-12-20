'use server';

import { refresh } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createSession, createUser, deleteSession, verifyUser } from '@/lib/accounts';
import { BetError, placeBet, topUp } from '@/lib/betting';
import { getDb } from '@/lib/db';
import { credits, decimal, parseStake } from '@/lib/format';
import type { BetType } from '@/lib/racing';
import { currentUser, SESSION_COOKIE, setSessionCookie } from '@/lib/session';

export type FormState = { error?: string; message?: string; name?: string; at?: number };

const text = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
};

export async function register(_: FormState, form: FormData): Promise<FormState> {
  const name = text(form, 'name').trim();
  const password = text(form, 'password');
  if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) {
    return { name, error: 'Use 3 to 20 letters, numbers or underscores for your username.' };
  }
  if (password.length < 8 || password.length > 200) {
    return { name, error: 'Your password needs at least 8 characters.' };
  }
  if (form.get('adult') !== 'on') return { name, error: 'You must be 18 or over to play.' };

  const db = getDb();
  const id = await createUser(db, name, password, Date.now());
  if (id === null) return { name, error: 'That username is taken. Try another.' };
  await setSessionCookie(createSession(db, id, Date.now()));
  redirect('/');
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const name = text(form, 'name').trim().slice(0, 20);
  const password = text(form, 'password').slice(0, 200);
  const db = getDb();
  const result = await verifyUser(db, name, password, Date.now());
  if ('error' in result) {
    return {
      name,
      error:
        result.error === 'locked'
          ? 'Too many attempts. Wait 10 minutes and try again.'
          : 'That username and password don’t match.',
    };
  }
  await setSessionCookie(createSession(db, result.id, Date.now()));
  redirect('/');
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) deleteSession(getDb(), token);
  jar.delete(SESSION_COOKIE);
  redirect('/');
}

export async function submitBet(_: FormState, form: FormData): Promise<FormState> {
  const user = await currentUser();
  if (!user) return { error: 'Sign in to place a bet.' };
  const stake = parseStake(text(form, 'stake'));
  if (stake === null) return { error: 'Enter your stake as a number, such as 10 or 2.50.' };
  const type = text(form, 'type');
  if (!['WIN', 'PLACE', 'EXACTA'].includes(type)) return { error: 'Pick a dog first.' };
  const second = text(form, 'second');

  try {
    // The odds come from the server's own copy of the race, never from the form.
    const { odds } = placeBet(
      getDb(), user.id, Number(text(form, 'raceId')),
      { type: type as BetType, first: Number(text(form, 'first')), second: second === '' ? null : Number(second) },
      stake, Date.now(),
    );
    refresh();
    return { message: `Bet placed: ${credits(stake)} at ${decimal(odds)}.`, at: Date.now() };
  } catch (error) {
    if (error instanceof BetError) return { error: error.message };
    throw error;
  }
}

export async function topUpBalance() {
  const user = await currentUser();
  if (user) topUp(getDb(), user.id);
  refresh();
}
