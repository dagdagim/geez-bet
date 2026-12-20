// Everything the admin pages read and change. Every change is written to the log in the same transaction.
import { randomUUID } from 'node:crypto';
import { createUser, isUsername, resetPassword, type Role } from './accounts.ts';
import { getRace, isVoid, keepRace, openBets, readBets, refund, settleBets, type Bet } from './betting.ts';
import type { Db, Queries } from './db.ts';
import { CREDITS_PER_BIRR, isUsed, readReference } from './deposits.ts';
import { credits, METHOD, startOfDay, zoneOffset } from './format.ts';
import { getHouse, saveHouse, type House } from './house.ts';
import { FIELD, raceNumber, type Dog, type Rules } from './racing.ts';
import { changeRules, nextRules, raceIdAt, scheduleOf } from './schedule.ts';

/** A change that can't be made, with a reason the admin can act on. */
export class AdminError extends Error {}

type Admin = { id: number; name: string };
export const PAGE = 50;

/** Makes a change and writes down who did what. `work` returns the sentence for the log. */
export async function act(db: Db, admin: Admin, now: number, work: (db: Queries) => string | Promise<string>) {
  return db.transaction(async (db) => {
    const action = await work(db);
    await db.run('INSERT INTO admin_log (at, admin, action) VALUES ($1, $2, $3)', now, admin.name, action);
    return action;
  });
}

// ------------------------------------------------------------------ overview

type Money = { bets: number; staked: number; paid: number };
/** What the house kept. Cancelled bets count for nothing. */
const MONEY = 'count(*) AS bets, coalesce(sum(stake), 0) AS staked, coalesce(sum(paid), 0) AS paid';
const readMoney = (row: Record<string, unknown>): Money => ({
  bets: Number(row.bets), staked: Number(row.staked), paid: Number(row.paid),
});

export async function overview(db: Db, now: number) {
  await settleBets(db, now);
  const today = startOfDay(now);
  const users = (await db.get(
    `SELECT count(*) AS total, count(*) FILTER (WHERE created_at >= $1) AS fresh, coalesce(sum(balance), 0) AS held
     FROM users`,
    today,
  ))!;
  const open = (await db.get("SELECT count(*) AS bets, coalesce(sum(stake), 0) AS staked FROM bets WHERE status = 'OPEN'"))!;
  const days = await db.all(
    `SELECT to_char(to_timestamp((placed_at + $1) / 1000) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, ${MONEY} FROM bets
     WHERE status IN ('WON', 'LOST') AND placed_at >= $2 GROUP BY 1 ORDER BY 1 DESC`,
    zoneOffset(now), startOfDay(now - 13 * 86_400_000),
  );
  return {
    users: Number(users.total),
    newToday: Number(users.fresh),
    held: Number(users.held),
    open: { bets: Number(open.bets), staked: Number(open.staked) },
    all: readMoney((await db.get(`SELECT ${MONEY} FROM bets WHERE status IN ('WON', 'LOST')`))!),
    today: readMoney(
      (await db.get(`SELECT ${MONEY} FROM bets WHERE status IN ('WON', 'LOST') AND placed_at >= $1`, today))!,
    ),
    days: days.map((row) => ({ ...readMoney(row), day: String(row.day) })),
  };
}

/** The race on now, with what has been bet on each dog. The result is left out, for admins too. */
export async function raceBook(db: Queries, now: number) {
  const id = await raceIdAt(db, now);
  if (id === null) return null;
  const race = await getRace(db, id);
  const bets = await db.all("SELECT type, first, stake, odds FROM bets WHERE race_id = $1 AND status <> 'VOID'", id);
  const total = (type: string, trap?: number) => {
    const some = bets.filter((b) => b.type === type && (trap === undefined || b.first === trap));
    return {
      staked: some.reduce((sum, b) => sum + Number(b.stake), 0),
      pays: some.reduce((sum, b) => sum + Math.floor((Number(b.stake) * Number(b.odds)) / 100), 0),
    };
  };
  return {
    id,
    number: raceNumber(id),
    schedule: await scheduleOf(db, id),
    void: await isVoid(db, id),
    bets: bets.length,
    staked: bets.reduce((sum, b) => sum + Number(b.stake), 0),
    runners: race.runners.map((r) => ({
      trap: r.trap, name: r.name, winOdds: r.win, placeOdds: r.place,
      win: total('WIN', r.trap), place: total('PLACE', r.trap),
    })),
    quinella: total('QUINELLA'),
    exacta: total('EXACTA'),
  };
}

// ------------------------------------------------------------------ races

export async function setPaused(db: Db, admin: Admin, now: number, paused: boolean) {
  return act(db, admin, now, async (db) => {
    await changeRules(db, now, { paused });
    return paused ? 'Paused racing after the current race.' : 'Started racing again.';
  });
}

/** Cancels the race on now and returns every stake. Not possible once bets have been paid. */
export async function voidRace(db: Db, admin: Admin, now: number, raceId: number) {
  return act(db, admin, now, async (db) => {
    if (raceId !== await raceIdAt(db, now) || now >= (await scheduleOf(db, raceId)).settlesAt) {
      throw new AdminError('That race has already finished, so it can’t be made void.');
    }
    if (await isVoid(db, raceId)) throw new AdminError('That race is already void.');
    await keepRace(db, await getRace(db, raceId));
    await db.run('UPDATE races SET void = true WHERE id = $1', raceId);
    const bets = await openBets(db, 'race_id', raceId);
    const total = await refund(db, bets);
    return `Made race ${raceNumber(raceId)} void. Refunded ${count(bets.length, 'bet')}, ${credits(total)} credits.`;
  });
}

export async function voidBet(db: Db, admin: Admin, now: number, betId: number) {
  await settleBets(db, now); // so that a bet on a finished race is paid, not refunded
  return act(db, admin, now, async (db) => {
    const bets = await openBets(db, 'id', betId);
    if (bets.length === 0) throw new AdminError('Only open bets can be refunded. This one is finished.');
    const total = credits(await refund(db, bets));
    return `Refunded bet ${betId} of ${await nameOf(db, bets[0].user_id)}, ${total} credits.`;
  });
}

const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? '' : 's'}`;

export async function setRules(db: Db, admin: Admin, now: number, change: Omit<Rules, 'dogs'>) {
  const { betting, results, margins } = change;
  const within = (value: number, low: number, high: number) => Number.isFinite(value) && value >= low && value <= high;
  if (!within(betting, 15_000, 3_600_000)) throw new AdminError('Betting time must be from 15 to 3,600 seconds.');
  if (!within(results, 8_500, 300_000)) throw new AdminError('Result time must be from 8.5 to 300 seconds.');
  if (![margins.win, margins.place, margins.quinella, margins.exacta].every((m) => within(m, 0, 50))) {
    throw new AdminError('Margins must be from 0 to 50 percent.');
  }
  return act(db, admin, now, async (db) => {
    await changeRules(db, now, { betting, results, margins });
    return `Set betting to ${betting / 1000}s, result to ${results / 1000}s, margins to ${margins.win}% win, ${margins.place}% place, ${margins.quinella}% quinella, ${margins.exacta}% exacta.`;
  });
}

// ------------------------------------------------------------------ dogs

/** Adds a dog, or changes the one called `name`. */
export async function saveDog(db: Db, admin: Admin, now: number, name: string | null, dog: Dog) {
  if (!/^[\p{L}\d][\p{L}\d '’-]{1,23}$/u.test(dog.name)) {
    throw new AdminError('A dog’s name needs 2 to 24 letters, numbers, spaces, hyphens or apostrophes.');
  }
  for (const value of [dog.speed, dog.acceleration, dog.stamina, dog.consistency]) {
    if (!Number.isInteger(value) || value < 50 || value > 100) throw new AdminError('Ratings must be whole numbers from 50 to 100.');
  }
  if (!Number.isInteger(dog.trapPreference) || dog.trapPreference < 1 || dog.trapPreference > FIELD) {
    throw new AdminError('The favourite trap must be from 1 to 6.');
  }
  return act(db, admin, now, async (db) => {
    const { dogs } = (await nextRules(db)).rules;
    const at = name === null ? dogs.length : dogs.findIndex((d) => d.name === name);
    if (at === -1) throw new AdminError('That dog is no longer in the kennel.');
    if (dogs.some((d, i) => i !== at && d.name.toLowerCase() === dog.name.toLowerCase())) {
      throw new AdminError('There is already a dog with that name.');
    }
    const next = [...dogs];
    next[at] = dog;
    if (next.filter((d) => d.active).length < FIELD) throw new AdminError('At least 6 dogs must be racing.');
    await changeRules(db, now, { dogs: next });
    if (name === null) return `Added the dog ${dog.name}.`;
    return `Changed the dog ${name}${dog.name === name ? '' : `, now called ${dog.name}`}. ${dog.active ? 'Racing' : 'Resting'}.`;
  });
}

// ------------------------------------------------------------------ house

const SETTING: Record<keyof House, string> = {
  betting: 'taking bets', registration: 'new accounts', minStake: 'smallest stake',
  maxStake: 'largest stake', startBalance: 'starting balance', telebirr: 'Telebirr number', cbe: 'CBE account',
  announcement: 'announcement',
};
const say = (value: string | number | boolean) => {
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  if (typeof value === 'string') return value ? `“${value}”` : 'none';
  return credits(value);
};

export async function setHouse(db: Db, admin: Admin, now: number, change: Partial<House>) {
  return act(db, admin, now, async (db) => {
    const before = await getHouse(db);
    const after = { ...before, ...change };
    const amounts = [after.minStake, after.maxStake, after.startBalance];
    if (!amounts.every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 99_999_999)) {
      throw new AdminError('Enter amounts as numbers, such as 10 or 2.50.');
    }
    if (after.minStake < 1 || after.minStake > after.maxStake) {
      throw new AdminError('The smallest stake must be above zero and no more than the largest.');
    }
    for (const account of [after.telebirr, after.cbe]) {
      if (!/^(\+?\d{8,20})?$/.test(account)) throw new AdminError('Enter account numbers with digits only.');
    }
    if (after.announcement.length > 200) throw new AdminError('Keep the announcement under 200 letters.');
    const changed = (Object.keys(SETTING) as (keyof House)[]).filter((key) => before[key] !== after[key]);
    if (changed.length === 0) throw new AdminError('Nothing has changed.');
    await saveHouse(db, change);
    return `Set ${changed.map((key) => `${SETTING[key]} to ${say(after[key])}`).join(', ')}.`;
  });
}

// ------------------------------------------------------------------ players

export type Player = {
  id: number; name: string; balance: number; phone: string | null; createdAt: number; role: Role; blocked: boolean; money: Money;
};

const PLAYERS = `SELECT users.id, name, phone, balance, created_at, role, blocked,
  count(bets.id) AS bets, coalesce(sum(stake), 0) AS staked, coalesce(sum(paid), 0) AS paid
  FROM users LEFT JOIN bets ON bets.user_id = users.id AND bets.status IN ('WON', 'LOST')`;
const readPlayer = (row: Record<string, unknown>): Player => ({
  id: Number(row.id),
  name: String(row.name),
  phone: row.phone === null ? null : String(row.phone),
  balance: Number(row.balance),
  createdAt: Number(row.created_at),
  role: row.role as Role,
  blocked: Boolean(row.blocked),
  money: readMoney(row),
});

export async function listPlayers(db: Db, now: number, search: string, page: number) {
  await settleBets(db, now);
  const rows = await db.all(
    `${PLAYERS} WHERE strpos(lower(name), lower($1)) > 0 GROUP BY users.id ORDER BY users.id DESC LIMIT $2 OFFSET $3`,
    search, PAGE, (page - 1) * PAGE,
  );
  return rows.map(readPlayer);
}

export async function getPlayer(db: Db, now: number, id: number) {
  await settleBets(db, now);
  const row = await db.get(`${PLAYERS} WHERE users.id = $1 GROUP BY users.id`, id);
  return row ? readPlayer(row) : null;
}

async function nameOf(db: Queries, id: number) {
  const row = await db.get('SELECT name FROM users WHERE id = $1', id);
  if (!row) throw new AdminError('That player no longer exists.');
  return String(row.name);
}

export async function adjustBalance(db: Db, admin: Admin, now: number, id: number, amount: number, reason: string) {
  if (!Number.isSafeInteger(amount) || amount === 0) throw new AdminError('Enter an amount, such as 50 or 12.50.');
  return act(db, admin, now, async (db) => {
    const name = await nameOf(db, id);
    const changed = await db.run('UPDATE users SET balance = balance + $1 WHERE id = $2 AND balance + $1 >= 0', amount, id);
    if (changed !== 1) throw new AdminError('They don’t have that many credits to take.');
    const what = amount > 0 ? `Gave ${credits(amount)} credits to ${name}.` : `Took ${credits(-amount)} credits from ${name}.`;
    return reason ? `${what} Reason: ${reason}` : what;
  });
}

export async function setBlocked(db: Db, admin: Admin, now: number, id: number, blocked: boolean) {
  if (id === admin.id) throw new AdminError('You can’t block your own account.');
  return act(db, admin, now, async (db) => {
    const name = await nameOf(db, id);
    await db.run('UPDATE users SET blocked = $1 WHERE id = $2', blocked, id);
    if (blocked) await db.run('DELETE FROM sessions WHERE user_id = $1', id);
    return blocked ? `Blocked ${name}.` : `Unblocked ${name}.`;
  });
}

export async function setRole(db: Db, admin: Admin, now: number, id: number, role: Role) {
  // This also means there is always at least one admin left.
  if (id === admin.id) throw new AdminError('You can’t change your own role. Ask another admin.');
  return act(db, admin, now, async (db) => {
    const name = await nameOf(db, id);
    await db.run('UPDATE users SET role = $1 WHERE id = $2', role, id);
    return `Made ${name} ${role === 'admin' ? 'an admin' : `a ${role}`}.`;
  });
}

/** Makes an account for someone else. Returns its password, which is not kept anywhere. */
export async function addAccount(db: Db, admin: Admin, now: number, name: string, role: Role) {
  if (!isUsername(name)) throw new AdminError('Use 3 to 20 letters, numbers or underscores for the username.');
  const id = await createUser(db, name, randomUUID(), now);
  if (id === null) throw new AdminError('That username is taken. Try another.');
  const password = await resetPassword(db, id);
  await act(db, admin, now, async (db) => {
    await db.run('UPDATE users SET role = $1 WHERE id = $2', role, id);
    return `Created the ${role} account ${name}.`;
  });
  return password;
}

/** Returns the new password, which is not kept anywhere. */
export async function newPassword(db: Db, admin: Admin, now: number, id: number) {
  if (id === admin.id) throw new AdminError('You can’t reset your own password here.');
  const name = await nameOf(db, id);
  const password = await resetPassword(db, id);
  await act(db, admin, now, () => `Reset the password of ${name}.`);
  return password;
}

// ------------------------------------------------------------------ payments

/** The payment, if nobody has decided on it yet. */
async function waitingDeposit(db: Queries, id: number) {
  const row = await db.get(
    "SELECT user_id, name, method FROM deposits JOIN users ON users.id = user_id WHERE deposits.id = $1 AND status = 'PENDING'", id,
  );
  if (!row) throw new AdminError('That payment has already been accepted or refused.');
  return { userId: Number(row.user_id), name: String(row.name), method: METHOD[row.method as keyof typeof METHOD] };
}

/** Gives the player credits for money that has arrived. `amount` is the birr that arrived, whatever the player said. */
export async function acceptDeposit(db: Db, admin: Admin, now: number, id: number, amount: number, typed: string) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new AdminError('Enter the birr that arrived, such as 500.');
  const reference = readReference(typed);
  if (!reference) throw new AdminError('Enter the transaction ID from the payment. It stops the same payment being used twice.');
  return act(db, admin, now, async (db) => {
    const { userId, name, method } = await waitingDeposit(db, id);
    const bought = amount * CREDITS_PER_BIRR;
    if (await isUsed(db, reference)) throw new AdminError(`Credits were already given for ${reference}. Refuse this one.`);
    await db.run(
      "UPDATE deposits SET status = 'ACCEPTED', credited = $1, reference = $2, decided_at = $3 WHERE id = $4",
      bought, reference, now, id,
    );
    await db.run('UPDATE users SET balance = balance + $1 WHERE id = $2', bought, userId);
    return `Accepted ${method} payment ${reference} from ${name}. ${credits(amount)} birr arrived, added ${credits(bought)} credits.`;
  });
}

export async function refuseDeposit(db: Db, admin: Admin, now: number, id: number, reason: string) {
  if (!reason) throw new AdminError('Say why, so that the player knows what to do.');
  return act(db, admin, now, async (db) => {
    const { name, method } = await waitingDeposit(db, id);
    await db.run("UPDATE deposits SET status = 'REFUSED', note = $1, decided_at = $2 WHERE id = $3", reason, now, id);
    return `Refused a ${method} payment from ${name}. Reason: ${reason}`;
  });
}

// ------------------------------------------------------------------ bets and log

export const STATUSES = ['OPEN', 'WON', 'LOST', 'VOID'] as const;

export async function listAllBets(
  db: Db, now: number, filter: { status?: Bet['status']; userId?: number }, page: number,
): Promise<(Bet & { userId: number; player: string; ticket: string | null })[]> {
  await settleBets(db, now);
  const rows = await db.all(
    `SELECT bets.*, users.name AS player, tickets.code AS ticket
     FROM bets JOIN users ON users.id = bets.user_id LEFT JOIN tickets ON tickets.id = bets.ticket_id
     WHERE ($1::text IS NULL OR status = $1) AND ($2::bigint IS NULL OR bets.user_id = $2)
     ORDER BY bets.id DESC LIMIT $3 OFFSET $4`,
    filter.status ?? null, filter.userId ?? null, PAGE, (page - 1) * PAGE,
  );
  return (await readBets(db, rows)).map((bet, i) => ({
    ...bet, userId: Number(rows[i].user_id), player: String(rows[i].player),
    ticket: rows[i].ticket === null ? null : String(rows[i].ticket),
  }));
}

export async function readLog(db: Queries, page: number) {
  const rows = await db.all('SELECT * FROM admin_log ORDER BY id DESC LIMIT $1 OFFSET $2', PAGE, (page - 1) * PAGE);
  return rows.map((row) => ({ id: Number(row.id), at: Number(row.at), admin: String(row.admin), action: String(row.action) }));
}
