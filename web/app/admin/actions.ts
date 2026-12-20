'use server';

import { refresh } from 'next/cache';
import { headers } from 'next/headers';
import { after } from 'next/server';
import type { FormState } from '@/app/actions';
import type { Role } from '@/lib/accounts';
import {
  acceptDeposit, addAccount, adjustBalance, AdminError, newPassword, refuseDeposit, saveDog, setBlocked, setHouse, setPaused, setRole, setRules,
  voidBet, voidRace,
} from '@/lib/admin';
import { getDb, type Db } from '@/lib/db';
import { parseStake } from '@/lib/format';
import { requireAdmin } from '@/lib/session';
import { closeDeposit, connectBot, removeBot, sendTest } from '@/lib/telegram';

type Admin = { id: number; name: string };

/** Every action goes through here: checks who is asking, then says what was done or why it was not. */
async function run(work: (db: Db, admin: Admin, now: number) => string | Promise<string>): Promise<FormState> {
  const admin = await requireAdmin();
  try {
    const message = await work(await getDb(), admin, Date.now());
    refresh();
    return { message, at: Date.now() };
  } catch (error) {
    if (error instanceof AdminError) return { error: error.message };
    throw error;
  }
}

const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
/** An empty box is not a zero. */
const number = (form: FormData, key: string) => (text(form, key) === '' ? NaN : Number(text(form, key)));
const money = (form: FormData, key: string) => parseStake(text(form, key)) ?? NaN;
/** 0 is nobody's. */
const id = (form: FormData) => (Number.isSafeInteger(number(form, 'id')) ? number(form, 'id') : 0);

function roleOf(form: FormData): Role {
  const role = text(form, 'role');
  if (role !== 'player' && role !== 'admin') throw new AdminError('Pick a role.');
  return role;
}

export async function pauseRacing(_: FormState, form: FormData) {
  return run((db, admin, now) => setPaused(db, admin, now, text(form, 'paused') === 'yes'));
}

export async function cancelRace(_: FormState, form: FormData) {
  return run((db, admin, now) => voidRace(db, admin, now, id(form)));
}

export async function saveRules(_: FormState, form: FormData) {
  return run((db, admin, now) =>
    setRules(db, admin, now, {
      betting: Math.round(number(form, 'betting') * 1000),
      results: Math.round(number(form, 'results') * 1000),
      margins: {
        win: number(form, 'win'), place: number(form, 'place'),
        quinella: number(form, 'quinella'), exacta: number(form, 'exacta'),
      },
    }),
  );
}

export async function editDog(_: FormState, form: FormData) {
  return run((db, admin, now) =>
    saveDog(db, admin, now, text(form, 'old') || null, {
      name: text(form, 'name'),
      active: form.get('active') === 'on',
      speed: number(form, 'speed'),
      acceleration: number(form, 'acceleration'),
      stamina: number(form, 'stamina'),
      consistency: number(form, 'consistency'),
      trapPreference: number(form, 'trapPreference'),
    }),
  );
}

export async function saveSettings(_: FormState, form: FormData) {
  return run((db, admin, now) =>
    setHouse(db, admin, now, {
      betting: form.get('betting') === 'on',
      registration: form.get('registration') === 'on',
      minStake: money(form, 'minStake'),
      maxStake: money(form, 'maxStake'),
      startBalance: money(form, 'startBalance'),
      telebirr: text(form, 'telebirr').replace(/\s/g, ''),
      cbe: text(form, 'cbe').replace(/\s/g, ''),
      announcement: text(form, 'announcement'),
    }),
  );
}

export async function connectTelegram(_: FormState, form: FormData) {
  // Vercel names the address that visitors use. Elsewhere it is the one this page was opened at.
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? (await headers()).get('host');
  return run((db, admin, now) => connectBot(db, admin, now, text(form, 'token'), `https://${host}`));
}

export async function disconnectTelegram() {
  return run((db, admin, now) => removeBot(db, admin, now));
}

export async function testTelegram() {
  return run((db) => sendTest(db));
}

export async function createAccount(_: FormState, form: FormData) {
  return run(async (db, admin, now) => {
    const name = text(form, 'name');
    const password = await addAccount(db, admin, now, name, roleOf(form));
    return `Created ${name}. Password: ${password} (write it down, it is not shown again)`;
  });
}

export async function changeBalance(_: FormState, form: FormData) {
  return run((db, admin, now) => {
    const amount = money(form, 'amount') * (text(form, 'direction') === 'take' ? -1 : 1);
    return adjustBalance(db, admin, now, id(form), amount, text(form, 'reason').slice(0, 200));
  });
}

export async function acceptPayment(_: FormState, form: FormData) {
  return run(async (db, admin, now) => {
    const done = await acceptDeposit(db, admin, now, id(form), money(form, 'amount'), text(form, 'reference'));
    after(() => closeDeposit(db, id(form), admin.name));
    return done;
  });
}

export async function refusePayment(_: FormState, form: FormData) {
  return run(async (db, admin, now) => {
    const done = await refuseDeposit(db, admin, now, id(form), text(form, 'reason').slice(0, 200));
    after(() => closeDeposit(db, id(form), admin.name));
    return done;
  });
}

export async function blockPlayer(_: FormState, form: FormData) {
  return run((db, admin, now) => setBlocked(db, admin, now, id(form), text(form, 'blocked') === 'yes'));
}

export async function changeRole(_: FormState, form: FormData) {
  return run((db, admin, now) => setRole(db, admin, now, id(form), roleOf(form)));
}

export async function givePassword(_: FormState, form: FormData) {
  return run(async (db, admin, now) => {
    const password = await newPassword(db, admin, now, id(form));
    return `New password: ${password} (write it down, it is not shown again)`;
  });
}

export async function refundBet(_: FormState, form: FormData) {
  return run((db, admin, now) => voidBet(db, admin, now, id(form)));
}
