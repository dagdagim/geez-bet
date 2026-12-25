'use server';

import { refresh } from 'next/cache';
import { headers } from 'next/headers';
import { after } from 'next/server';
import type { FormState } from '@/app/actions';
import type { Role } from '@/lib/accounts';
import {
  acceptDeposit, addAccount, addPayAccount, addPhonePayment, idOfName, editPayAccount, removePayAccount, adjustBalance, AdminError, newPassword, refuseDeposit, saveAnimal, setBlocked, setHouse, setKeno, setOdds,
  setAccess, setBingo, setPaused, setRole, setRules, setSpin, voidBet, voidBingo, voidDraw, voidRace, voidSpin,
} from '@/lib/admin';
import { getDb, type Db } from '@/lib/db';
import { isGame } from '@/lib/games';
import { parseStake } from '@/lib/format';
import { requireAdmin } from '@/lib/session';
import { ALL_SPORTS, SPORTS, type Sport } from '@/lib/sports';
import { closeDeposit, closeRequest, connectBot, removeBot, sendTest } from '@/lib/telegram';
import { chooseBingo, chooseKeno, chooseRace, chooseSpin, setTestMode } from '@/lib/test-mode';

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

const sportIn = (form: FormData): Sport => ALL_SPORTS.find((sport) => sport === text(form, 'sport')) ?? 'dogs';

function roleOf(form: FormData): Role {
  const role = text(form, 'role');
  if (role !== 'player' && role !== 'admin') throw new AdminError('Pick a role.');
  return role;
}

export async function pauseRacing(_: FormState, form: FormData) {
  return run((db, admin, now) => setPaused(db, admin, now, sportIn(form), text(form, 'paused') === 'yes'));
}

export async function cancelRace(_: FormState, form: FormData) {
  return run((db, admin, now) => voidRace(db, admin, now, id(form)));
}

export async function cancelDraw(_: FormState, form: FormData) {
  return run((db, admin, now) => voidDraw(db, admin, now, id(form)));
}

export async function saveKeno(_: FormState, form: FormData) {
  return run((db, admin, now) =>
    setKeno(db, admin, now, { open: form.get('open') === 'on', share: number(form, 'share'), maxStake: money(form, 'maxStake') }),
  );
}

export async function cancelBingo(_: FormState, form: FormData) {
  return run((db, admin, now) => voidBingo(db, admin, now, id(form)));
}

export async function saveBingo(_: FormState, form: FormData) {
  return run((db, admin, now) =>
    setBingo(db, admin, now, { open: form.get('open') === 'on', share: number(form, 'share'), maxStake: money(form, 'maxStake') }),
  );
}

export async function cancelSpin(_: FormState, form: FormData) {
  return run((db, admin, now) => voidSpin(db, admin, now, id(form)));
}

export async function saveSpin(_: FormState, form: FormData) {
  return run((db, admin, now) => setSpin(db, admin, now, { open: form.get('open') === 'on', maxStake: money(form, 'maxStake') }));
}

/** Answers a place that asked to sell a game, or changes its mind about one later. */
export async function decideGame(_: FormState, form: FormData) {
  return run(async (db, admin, now) => {
    const game = text(form, 'game');
    if (!isGame(game)) throw new AdminError('There is no such game.');
    const done = await setAccess(db, admin, now, id(form), game, text(form, 'allowed') === 'yes', text(form, 'asked') === 'yes');
    after(() => closeRequest(db, id(form), game, admin.name));
    return done;
  });
}

export async function saveRules(_: FormState, form: FormData) {
  return run((db, admin, now) =>
    setRules(db, admin, now, sportIn(form), {
      betting: Math.round(number(form, 'betting') * 1000),
      results: Math.round(number(form, 'results') * 1000),
      ...(form.has('pace') && { pace: number(form, 'pace') }),
      margins: Object.fromEntries(
        SPORTS[sportIn(form)].bets.map((type) => [type.toLowerCase(), number(form, type.toLowerCase())]),
      ),
    }),
  );
}

export async function editAnimal(_: FormState, form: FormData) {
  return run((db, admin, now) =>
    saveAnimal(db, admin, now, sportIn(form), text(form, 'old') || null, {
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
      announcement: text(form, 'announcement'),
      promotion: form.get('promotion') === 'on',
    }),
  );
}

export async function saveOdds(_: FormState, form: FormData) {
  return run((db, admin, now) =>
    setOdds(db, admin, now, {
      on: form.get('on') === 'on',
      runnerLoss: money(form, 'runnerLoss'),
      runnerCut: number(form, 'runnerCut'),
      shopLoss: money(form, 'shopLoss'),
      shopCut: number(form, 'shopCut'),
    }),
  );
}

const accountIn = (form: FormData) => ({ bank: text(form, 'bank'), number: text(form, 'number'), holder: text(form, 'holder') });

export async function newPayAccount(_: FormState, form: FormData) {
  return run((db, admin, now) => addPayAccount(db, admin, now, accountIn(form)));
}

export async function savePayAccount(_: FormState, form: FormData) {
  return run((db, admin, now) => editPayAccount(db, admin, now, id(form), accountIn(form)));
}

export async function deletePayAccount(_: FormState, form: FormData) {
  return run((db, admin, now) => removePayAccount(db, admin, now, id(form)));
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
    const done = await acceptDeposit(
      db, admin, now, id(form), money(form, 'amount'), text(form, 'reference'), form.get('promotion') === 'on',
    );
    after(() => closeDeposit(db, id(form), admin.name));
    return done;
  });
}

export async function addByPhone(_: FormState, form: FormData) {
  return run(async (db, admin, now) => {
    const player = id(form) || await idOfName(db, text(form, 'player'));
    const account = text(form, 'account');
    return addPhonePayment(db, admin, now, player, {
      amount: money(form, 'amount'), account: account ? Number(account) : null,
      promotion: form.get('promotion') === 'on', note: text(form, 'note'),
    });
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

// ------------------------------------------------------------------ test mode: never on the live site, see lib/test-mode

export async function switchTestMode(_: FormState, form: FormData) {
  return run((db, admin, now) => setTestMode(db, admin, now, text(form, 'on') === 'yes'));
}

export async function testRace(_: FormState, form: FormData) {
  const second = number(form, 'second');
  return run((db, admin, now) =>
    chooseRace(db, admin, now, sportIn(form), number(form, 'first'), Number.isInteger(second) ? second : null));
}

export async function testKeno(_: FormState, form: FormData) {
  return run((db, admin, now) => chooseKeno(db, admin, now, text(form, 'numbers')));
}

export async function testSpin(_: FormState, form: FormData) {
  return run((db, admin, now) => chooseSpin(db, admin, now, number(form, 'number')));
}

export async function testBingo(_: FormState, form: FormData) {
  return run((db, admin, now) => chooseBingo(db, admin, now, number(form, 'card')));
}
