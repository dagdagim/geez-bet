'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { createSession, createUser, deleteSession, getUser, isUsername, verifyUser } from '@/lib/accounts';
import { getDb } from '@/lib/db';
import { getHouse } from '@/lib/house';
import { SESSION_COOKIE, setSessionCookie, SIGN_UP_COOKIE } from '@/lib/session';
import { finishSignUp, resendCode, SIGN_UP_LASTS, SignUpError, startSignUp } from '@/lib/sign-up';
import { readPhone, sendSms, SmsError, smsIsOn } from '@/lib/sms';

export type FormState = { error?: string; message?: string; name?: string; phone?: string; at?: number };

const text = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
};

/** Where a request came from. Vercel sets this itself, whatever the visitor says. */
const visitorIp = async () => (await headers()).get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown';

/** Runs work, and turns a reason that the visitor can act on into a message. */
async function explain<T>(work: () => Promise<T>) {
  try {
    return { value: await work() };
  } catch (error) {
    if (error instanceof SignUpError || error instanceof SmsError) return { error: error.message };
    throw error;
  }
}

/** The first step of joining. The account is made once the code has been typed in. Without SMS, it is made here. */
export async function register(_: FormState, form: FormData): Promise<FormState> {
  const name = text(form, 'name').trim();
  const password = text(form, 'password');
  const typed = text(form, 'phone').trim().slice(0, 30);
  const closed = await registrationClosed();
  if (closed) return { name, phone: typed, error: closed };
  if (!isUsername(name)) {
    return { name, phone: typed, error: 'Use 3 to 20 letters, numbers or underscores for your username.' };
  }
  if (password.length < 8 || password.length > 200) {
    return { name, phone: typed, error: 'Your password needs at least 8 characters.' };
  }
  if (form.get('adult') !== 'on') return { name, phone: typed, error: 'You must be 18 or over to play.' };

  const db = await getDb();
  if (smsIsOn()) {
    const phone = readPhone(typed);
    if (!phone) return { name, phone: typed, error: 'Enter an Ethiopian mobile number, such as 0911234567.' };
    const ip = await visitorIp();
    const { value: token, error } = await explain(() => startSignUp(db, { name, password, phone }, ip, Date.now(), sendSms));
    if (error) return { name, phone: typed, error };
    (await cookies()).set(SIGN_UP_COOKIE, token!, {
      httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: SIGN_UP_LASTS / 1000,
    });
    redirect('/register');
  }
  const id = await createUser(db, name, password, Date.now());
  if (id === null) return { name, error: 'That username is taken. Try another.' };
  await setSessionCookie(await createSession(db, id, Date.now()));
  redirect('/');
}

async function registrationClosed() {
  return (await getHouse(await getDb())).registration ? undefined : 'New accounts are closed at the moment.';
}

const signUpToken = async () => (await cookies()).get(SIGN_UP_COOKIE)?.value ?? '';

/** The last step of joining: the code from the text message. */
export async function confirmCode(_: FormState, form: FormData): Promise<FormState> {
  const closed = await registrationClosed();
  if (closed) return { error: closed };
  const db = await getDb();
  const token = await signUpToken();
  const { value: id, error } = await explain(() => finishSignUp(db, token, text(form, 'code').slice(0, 20), Date.now()));
  if (error) return { error };
  (await cookies()).delete(SIGN_UP_COOKIE);
  await setSessionCookie(await createSession(db, id!, Date.now()));
  redirect('/');
}

export async function sendCodeAgain(): Promise<FormState> {
  const [db, token, ip] = [await getDb(), await signUpToken(), await visitorIp()];
  const { error } = await explain(() => resendCode(db, token, ip, Date.now(), sendSms));
  return error ? { error } : { message: 'We sent a new code. The one before no longer works.', at: Date.now() };
}

/** Back to the first step, to change the phone number or anything else. */
export async function leaveSignUp() {
  (await cookies()).delete(SIGN_UP_COOKIE);
  redirect('/register');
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
