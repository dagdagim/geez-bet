// Everything the admin pages read and change. Every change is written to the log in the same transaction.
import { randomUUID } from 'node:crypto';
import { createUser, isUsername, resetPassword, type Role } from './accounts.ts';
import { getRace, isVoid, keepRace, openBets, readBets, refund, settleBets, type Bet } from './betting.ts';
import { getBingo, getBingoRules, keepBingo, saveBingoRules, type BingoRules } from './bingo.ts';
import { bingoIdAt, bingoNumber, bingoSchedule } from './bingo-rules.ts';
import { logCredits } from './credit-log.ts';
import type { Db, Queries } from './db.ts';
import { CREDITS_PER_BIRR, isUsed, PROMOTION_CREDITS_PER_BIRR, readReference } from './deposits.ts';
import { credits, startOfDay, zoneOffset } from './format.ts';
import { getHouse, saveHouse, type House } from './house.ts';
import { saveOddsRules, type OddsRules } from './odds-cut.ts';
import { describeAccount, listPayAccounts, MAX_PAY_ACCOUNTS, readPayAccount } from './pay-accounts.ts';
import { getDraw, getKenoRules, keepDraw, saveKenoRules, voidDraws, type KenoRules } from './keno.ts';
import { requestOf, rightsOf } from './game-access.ts';
import { GAMES, type Access, type Game, type Rights } from './games.ts';
import { drawIdAt, drawNumber, drawSchedule } from './keno-rules.ts';
import { PACES, type Animal, type Margins, type Rules } from './racing.ts';
import { changeRules, nextRules, raceIdAt, scheduleOf } from './schedule.ts';
import { getSpin, getSpinRules, keepSpin, saveSpinRules, type SpinRules } from './spin.ts';
import { spinIdAt, spinNumber, spinSchedule } from './spin-rules.ts';
import { isMotor, raceName, sportOf, SIZE, SPORTS, type BetType, type Sport } from './sports.ts';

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

/**
 * The admin's profit: the birr places have paid in for credits, counted once the payment is accepted. Phone top-ups
 * count too. The birr that arrived is the credits given at the payment's rate, which the admin may have corrected.
 */
const PROFIT = "count(*) AS payments, coalesce(sum(credited / rate), 0) AS birr FROM deposits WHERE status = 'ACCEPTED'";
const readProfit = (row: Record<string, unknown>) => ({ payments: Number(row.payments), birr: Number(row.birr) });

/** Midnight at the start of this month, local time. */
function startOfMonth(now: number) {
  const today = startOfDay(now);
  const date = new Date(now + zoneOffset(now)).getUTCDate();
  return startOfDay(today + 43_200_000 - (date - 1) * 86_400_000);
}

export async function overview(db: Db, now: number) {
  await settleBets(db, now);
  const today = startOfDay(now);
  const fortnight = startOfDay(now - 13 * 86_400_000);
  const users = (await db.get(
    `SELECT count(*) AS total, count(*) FILTER (WHERE created_at >= $1) AS fresh, coalesce(sum(balance), 0) AS held
     FROM users`,
    today,
  ))!;
  const open = (await db.get("SELECT count(*) AS bets, coalesce(sum(stake), 0) AS staked FROM bets WHERE status = 'OPEN'"))!;
  const days = await db.all(
    `SELECT to_char(to_timestamp((placed_at + $1) / 1000) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, ${MONEY} FROM bets
     WHERE status IN ('WON', 'LOST') AND placed_at >= $2 GROUP BY 1`,
    zoneOffset(now), fortnight,
  );
  const paidIn = await db.all(
    `SELECT to_char(to_timestamp((decided_at + $1) / 1000) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, ${PROFIT}
     AND decided_at >= $2 GROUP BY 1`,
    zoneOffset(now), fortnight,
  );
  const byDay = new Map<string, Money & { profit: number }>();
  const dayOf = (day: string) => byDay.get(day) ?? byDay.set(day, { bets: 0, staked: 0, paid: 0, profit: 0 }).get(day)!;
  for (const row of days) Object.assign(dayOf(String(row.day)), readMoney(row));
  for (const row of paidIn) dayOf(String(row.day)).profit = readProfit(row).birr;
  return {
    users: Number(users.total),
    newToday: Number(users.fresh),
    held: Number(users.held),
    open: { bets: Number(open.bets), staked: Number(open.staked) },
    all: readMoney((await db.get(`SELECT ${MONEY} FROM bets WHERE status IN ('WON', 'LOST')`))!),
    today: readMoney(
      (await db.get(`SELECT ${MONEY} FROM bets WHERE status IN ('WON', 'LOST') AND placed_at >= $1`, today))!,
    ),
    profit: {
      today: readProfit((await db.get(`SELECT ${PROFIT} AND decided_at >= $1`, today))!),
      month: readProfit((await db.get(`SELECT ${PROFIT} AND decided_at >= $1`, startOfMonth(now)))!),
      all: readProfit((await db.get(`SELECT ${PROFIT}`))!),
    },
    /** Every account that has bought credits, with what it paid and the credits it holds now. */
    buyers: (await db.all(
      `SELECT users.id, name, balance, count(*) AS payments, sum(credited / rate) AS birr, sum(credited) AS bought,
         max(decided_at) AS last
       FROM users JOIN deposits ON user_id = users.id AND status = 'ACCEPTED'
       GROUP BY users.id, name, balance ORDER BY balance DESC, lower(name)`,
    )).map((row) => ({
      id: Number(row.id), name: String(row.name), balance: Number(row.balance), payments: Number(row.payments),
      birr: Number(row.birr), bought: Number(row.bought), last: Number(row.last),
    })),
    days: [...byDay].sort(([a], [b]) => b.localeCompare(a)).map(([day, money]) => ({ ...money, day })),
  };
}

/** The race on now, with what has been bet on each runner. The result is left out, for admins too. */
export async function raceBook(db: Queries, sport: Sport, now: number) {
  const id = await raceIdAt(db, sport, now);
  if (id === null) return null;
  const race = await getRace(db, id);
  const bets = await db.all("SELECT type, first, stake, odds FROM bets WHERE race_id = $1 AND status <> 'VOID'", id);
  const total = (type: BetType, trap?: number) => {
    const some = bets.filter((b) => b.type === type && (trap === undefined || b.first === trap));
    return {
      staked: some.reduce((sum, b) => sum + Number(b.stake), 0),
      pays: some.reduce((sum, b) => sum + Math.floor((Number(b.stake) * Number(b.odds)) / 100), 0),
    };
  };
  return {
    id,
    name: raceName(id),
    schedule: await scheduleOf(db, id),
    void: await isVoid(db, id),
    bets: bets.length,
    staked: bets.reduce((sum, b) => sum + Number(b.stake), 0),
    runners: race.runners.map((r) => ({
      trap: r.trap, name: r.name,
      bets: [['WIN', r.win] as const, ['PLACE', r.place] as const, ['SHOW', r.show] as const].flatMap(([type, odds]) =>
        (odds === undefined ? [] : [{ type, odds, ...total(type, r.trap) }])),
    })),
    /** On two or three runners. */
    exotic: SPORTS[sport].bets.filter((type) => SIZE[type] > 1).map((type) => ({ type, ...total(type) })),
  };
}

// ------------------------------------------------------------------ races

export async function setPaused(db: Db, admin: Admin, now: number, sport: Sport, paused: boolean) {
  return act(db, admin, now, async (db) => {
    await changeRules(db, sport, now, { paused });
    const { One } = SPORTS[sport];
    return paused ? `Paused ${One.toLowerCase()} racing after the current race.` : `Started ${One.toLowerCase()} racing again.`;
  });
}

/** Cancels the race on now and returns every stake. Not possible once bets have been paid. */
export async function voidRace(db: Db, admin: Admin, now: number, raceId: number) {
  return act(db, admin, now, async (db) => {
    if (raceId !== await raceIdAt(db, sportOf(raceId), now) || now >= (await scheduleOf(db, raceId)).settlesAt) {
      throw new AdminError('That race has already finished, so it can’t be made void.');
    }
    if (await isVoid(db, raceId)) throw new AdminError('That race is already void.');
    await keepRace(db, await getRace(db, raceId));
    await db.run('UPDATE races SET void = true WHERE id = $1', raceId);
    const bets = await openBets(db, 'race_id', raceId);
    const total = await refund(db, bets, now, `${raceName(raceId)} made void`);
    return `Made ${raceName(raceId).toLowerCase()} void. Refunded ${count(bets.length, 'bet')}, ${credits(total)} credits.`;
  });
}

// ------------------------------------------------------------------ keno

/** The draw on now with what has been bet on it, and what Keno has earned. The numbers are left out, for admins too. */
export async function kenoBook(db: Db, now: number) {
  await settleBets(db, now);
  const id = drawIdAt(now);
  const bets = (await db.get(
    "SELECT count(*) AS bets, coalesce(sum(stake), 0) AS staked FROM bets WHERE draw_id = $1 AND status <> 'VOID'", id,
  ))!;
  const money = async (since: number) => readMoney(
    (await db.get(`SELECT ${MONEY} FROM bets WHERE type = 'KENO' AND status IN ('WON', 'LOST') AND placed_at >= $1`, since))!,
  );
  return {
    id,
    number: drawNumber(id),
    schedule: drawSchedule(id),
    void: (await voidDraws(db, [id])).has(id),
    bets: Number(bets.bets),
    staked: Number(bets.staked),
    today: await money(startOfDay(now)),
    all: await money(0),
  };
}

/** Cancels the draw on now and returns every stake. Not possible once bets have been paid. */
export async function voidDraw(db: Db, admin: Admin, now: number, drawId: number) {
  return act(db, admin, now, async (db) => {
    if (drawId !== drawIdAt(now) || now >= drawSchedule(drawId).settlesAt) {
      throw new AdminError('That draw has already finished, so it can’t be made void.');
    }
    if ((await voidDraws(db, [drawId])).has(drawId)) throw new AdminError('That draw is already void.');
    await keepDraw(db, await getDraw(db, drawId));
    await db.run('UPDATE draws SET void = true WHERE id = $1', drawId);
    const bets = await openBets(db, 'draw_id', drawId);
    const total = await refund(db, bets, now, `Keno draw ${drawNumber(drawId)} made void`);
    return `Made Keno draw ${drawNumber(drawId)} void. Refunded ${count(bets.length, 'bet')}, ${credits(total)} credits.`;
  });
}

export async function setKeno(db: Db, admin: Admin, now: number, rules: KenoRules) {
  const { open, share, maxStake } = rules;
  if (!Number.isFinite(share) || share < 5 || share > 50) throw new AdminError('The house’s share must be from 5 to 50 percent.');
  if (!Number.isSafeInteger(maxStake) || maxStake > 99_999_999) throw new AdminError('Enter the largest stake as a number, such as 100.');
  return act(db, admin, now, async (db) => {
    if (maxStake < (await getHouse(db)).minStake) throw new AdminError('The largest stake can’t be below the smallest one on the Settings page.');
    const before = await getKenoRules(db);
    if (before.open === open && before.share === share && before.maxStake === maxStake) throw new AdminError('Nothing has changed.');
    await keepDraw(db, await getDraw(db, drawIdAt(now))); // what it pays never changes while people are betting on it
    await saveKenoRules(db, { open, share, maxStake });
    return `Set Keno to ${open ? 'on' : 'off'}, the house’s share to ${share}% and the largest stake to ${credits(maxStake)}.`;
  });
}

// ------------------------------------------------------------------ spin

/** The spin on now with what has been bet on it, and what Spin has earned. The number is left out, for admins too. */
export async function spinBook(db: Db, now: number) {
  await settleBets(db, now);
  const id = spinIdAt(now);
  const bets = (await db.get(
    "SELECT count(*) AS bets, coalesce(sum(stake), 0) AS staked FROM bets WHERE draw_id = $1 AND status <> 'VOID'", id,
  ))!;
  const money = async (since: number) => readMoney(
    (await db.get(`SELECT ${MONEY} FROM bets WHERE type = 'SPIN' AND status IN ('WON', 'LOST') AND placed_at >= $1`, since))!,
  );
  return {
    id,
    number: spinNumber(id),
    schedule: spinSchedule(id),
    void: (await voidDraws(db, [id])).has(id),
    bets: Number(bets.bets),
    staked: Number(bets.staked),
    today: await money(startOfDay(now)),
    all: await money(0),
  };
}

/** Cancels the spin on now and returns every stake. Not possible once bets have been paid. */
export async function voidSpin(db: Db, admin: Admin, now: number, spinId: number) {
  return act(db, admin, now, async (db) => {
    if (spinId !== spinIdAt(now) || now >= spinSchedule(spinId).settlesAt) {
      throw new AdminError('That spin has already finished, so it can’t be made void.');
    }
    if ((await voidDraws(db, [spinId])).has(spinId)) throw new AdminError('That spin is already void.');
    await keepSpin(db, await getSpin(db, spinId));
    await db.run('UPDATE draws SET void = true WHERE id = $1', spinId);
    const bets = await openBets(db, 'draw_id', spinId);
    const total = await refund(db, bets, now, `Spin ${spinNumber(spinId)} made void`);
    return `Made spin ${spinNumber(spinId)} void. Refunded ${count(bets.length, 'bet')}, ${credits(total)} credits.`;
  });
}

export async function setSpin(db: Db, admin: Admin, now: number, rules: SpinRules) {
  const { open, maxStake } = rules;
  if (!Number.isSafeInteger(maxStake) || maxStake > 99_999_999) throw new AdminError('Enter the largest stake as a number, such as 100.');
  return act(db, admin, now, async (db) => {
    if (maxStake < (await getHouse(db)).minStake) throw new AdminError('The largest stake can’t be below the smallest one on the Settings page.');
    const before = await getSpinRules(db);
    if (before.open === open && before.maxStake === maxStake) throw new AdminError('Nothing has changed.');
    await saveSpinRules(db, { open, maxStake });
    return `Set Spin to ${open ? 'on' : 'off'} and the largest stake to ${credits(maxStake)}.`;
  });
}

// ------------------------------------------------------------------ bingo

/** The Bingo draw on now with what has been bet on it, and what Bingo has earned. The balls are left out, for admins too. */
export async function bingoBook(db: Db, now: number) {
  await settleBets(db, now);
  const id = bingoIdAt(now);
  const bets = (await db.get(
    "SELECT count(*) AS bets, coalesce(sum(stake), 0) AS staked FROM bets WHERE draw_id = $1 AND status <> 'VOID'", id,
  ))!;
  const money = async (since: number) => readMoney(
    (await db.get(`SELECT ${MONEY} FROM bets WHERE type = 'BINGO' AND status IN ('WON', 'LOST') AND placed_at >= $1`, since))!,
  );
  return {
    id,
    number: bingoNumber(id),
    schedule: bingoSchedule(id),
    void: (await voidDraws(db, [id])).has(id),
    bets: Number(bets.bets),
    staked: Number(bets.staked),
    today: await money(startOfDay(now)),
    all: await money(0),
  };
}

/** Cancels the Bingo draw on now and returns every stake. Not possible once bets have been paid. */
export async function voidBingo(db: Db, admin: Admin, now: number, drawId: number) {
  return act(db, admin, now, async (db) => {
    if (drawId !== bingoIdAt(now) || now >= bingoSchedule(drawId).settlesAt) {
      throw new AdminError('That draw has already finished, so it can’t be made void.');
    }
    if ((await voidDraws(db, [drawId])).has(drawId)) throw new AdminError('That draw is already void.');
    await keepBingo(db, await getBingo(db, drawId));
    await db.run('UPDATE draws SET void = true WHERE id = $1', drawId);
    const bets = await openBets(db, 'draw_id', drawId);
    const total = await refund(db, bets, now, `Bingo ${bingoNumber(drawId)} made void`);
    return `Made Bingo draw ${bingoNumber(drawId)} void. Refunded ${count(bets.length, 'bet')}, ${credits(total)} credits.`;
  });
}

export async function setBingo(db: Db, admin: Admin, now: number, rules: BingoRules) {
  const { open, share, maxStake } = rules;
  if (!Number.isFinite(share) || share < 5 || share > 50) throw new AdminError('The house’s share must be from 5 to 50 percent.');
  if (!Number.isSafeInteger(maxStake) || maxStake > 99_999_999) throw new AdminError('Enter the largest stake as a number, such as 100.');
  return act(db, admin, now, async (db) => {
    if (maxStake < (await getHouse(db)).minStake) throw new AdminError('The largest stake can’t be below the smallest one on the Settings page.');
    const before = await getBingoRules(db);
    if (before.open === open && before.share === share && before.maxStake === maxStake) throw new AdminError('Nothing has changed.');
    await keepBingo(db, await getBingo(db, bingoIdAt(now))); // what it pays never changes while people are betting on it
    await saveBingoRules(db, { open, share, maxStake });
    return `Set Bingo to ${open ? 'on' : 'off'}, the house’s share to ${share}% and the largest stake to ${credits(maxStake)}.`;
  });
}

/** Lets a place sell a game, or stops it. With `asked`, only if the place is still waiting for an answer. */
export async function setAccess(
  db: Db, admin: Admin, now: number, id: number, game: Game, allowed: boolean, asked = false,
) {
  return act(db, admin, now, async (db) => {
    if (!Object.hasOwn(GAMES, game)) throw new AdminError('There is no such game.');
    const place = await requestOf(db, id, game);
    if (!place) throw new AdminError('That player no longer exists.');
    if (asked && place.access !== 'ASKED') throw new AdminError('That request has already been approved or refused.');
    const access: Access = allowed ? 'ALLOWED' : 'REFUSED';
    if (place.access === access) throw new AdminError('Nothing has changed.');
    await db.run(
      `INSERT INTO game_access (user_id, game, access) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, game) DO UPDATE SET access = excluded.access`,
      id, game, access,
    );
    const name = GAMES[game].inText;
    if (allowed) return `Approved ${place.name} for ${name}.`;
    return place.access === 'ASKED' ? `Refused ${name} for ${place.name}.` : `Stopped ${name} for ${place.name}.`;
  });
}

// ------------------------------------------------------------------ bets and timing

export async function voidBet(db: Db, admin: Admin, now: number, betId: number) {
  await settleBets(db, now); // so that a bet on a finished race or draw is paid, not refunded
  return act(db, admin, now, async (db) => {
    const bets = await openBets(db, 'id', betId);
    if (bets.length === 0) throw new AdminError('Only open bets can be refunded. This one is finished.');
    const total = credits(await refund(db, bets, now, 'Bet refunded by the admin'));
    return `Refunded bet ${betId} of ${await nameOf(db, bets[0].user_id)}, ${total} credits.`;
  });
}

const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? '' : 's'}`;

/** Margins that are left out, as the sport has no such bet, stay as they are. */
export async function setRules(
  db: Db, admin: Admin, now: number, sport: Sport,
  change: Pick<Rules, 'betting' | 'results' | 'pace'> & { margins: Partial<Margins> },
) {
  const { betting, results, pace } = change;
  const margins = Object.entries(change.margins);
  const within = (value: number, low: number, high: number) => Number.isFinite(value) && value >= low && value <= high;
  if (!within(betting, 15_000, 3_600_000)) throw new AdminError('Betting time must be from 15 to 3,600 seconds.');
  if (!within(results, 8_500, 300_000)) throw new AdminError('Result time must be from 8.5 to 300 seconds.');
  if (!margins.every(([, margin]) => within(margin, 0, 50))) {
    throw new AdminError('Margins must be from 0 to 50 percent.');
  }
  // Only dogs and horses have legs to speed up.
  if (pace !== undefined && (isMotor(sport) || !Number.isInteger(pace) || !within(pace, PACES.least, PACES.most))) {
    throw new AdminError(isMotor(sport) ? 'Only dogs and horses have a running speed.'
      : `Running speed must be a whole number from ${PACES.least} to ${PACES.most} percent.`);
  }
  return act(db, admin, now, async (db) => {
    const before = (await nextRules(db, sport)).rules.margins;
    await changeRules(db, sport, now, { betting, results, ...(pace !== undefined && { pace }), margins: { ...before, ...change.margins } });
    return `${SPORTS[sport].title}: set betting to ${betting / 1000}s, result to ${results / 1000}s, ${
      pace === undefined ? '' : `running speed to ${pace}%, `}margins to ${
      margins.map(([bet, margin]) => `${margin}% ${bet}`).join(', ')}.`;
  });
}

// ------------------------------------------------------------------ dogs and horses

/** Adds a dog or a horse, or changes the one called `name`. */
export async function saveAnimal(db: Db, admin: Admin, now: number, sport: Sport, name: string | null, animal: Animal) {
  const { one, many, number } = SPORTS[sport];
  if (!/^[\p{L}\d][\p{L}\d '’-]{1,23}$/u.test(animal.name)) {
    throw new AdminError(`A ${one}’s name needs 2 to 24 letters, numbers, spaces, hyphens or apostrophes.`);
  }
  for (const value of [animal.speed, animal.acceleration, animal.stamina, animal.consistency]) {
    if (!Number.isInteger(value) || value < 50 || value > 100) throw new AdminError('Ratings must be whole numbers from 50 to 100.');
  }
  return act(db, admin, now, async (db) => {
    const { animals, field } = (await nextRules(db, sport)).rules;
    if (!Number.isInteger(animal.trapPreference) || animal.trapPreference < 1 || animal.trapPreference > field) {
      throw new AdminError(`The favourite ${number === 'Trap' ? 'trap' : 'gate'} must be from 1 to ${field}.`);
    }
    const at = name === null ? animals.length : animals.findIndex((other) => other.name === name);
    if (at === -1) throw new AdminError(`That ${one} is no longer there.`);
    if (animals.some((other, i) => i !== at && other.name.toLowerCase() === animal.name.toLowerCase())) {
      throw new AdminError(`There is already a ${one} with that name.`);
    }
    const next = [...animals];
    next[at] = animal;
    if (next.filter((other) => other.active).length < field) throw new AdminError(`At least ${field} ${many} must be racing.`);
    await changeRules(db, sport, now, { animals: next });
    if (name === null) return `Added the ${one} ${animal.name}.`;
    return `Changed the ${one} ${name}${animal.name === name ? '' : `, now called ${animal.name}`}. ${animal.active ? 'Racing' : 'Resting'}.`;
  });
}

// ------------------------------------------------------------------ house

const SETTING: Record<keyof House, string> = {
  betting: 'taking bets', registration: 'new accounts', minStake: 'smallest stake',
  maxStake: 'largest stake', startBalance: 'starting balance',
  announcement: 'announcement', promotion: 'the promotion (5 credits a birr)',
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
    if (after.announcement.length > 200) throw new AdminError('Keep the announcement under 200 letters.');
    const changed = (Object.keys(SETTING) as (keyof House)[]).filter((key) => before[key] !== after[key]);
    if (changed.length === 0) throw new AdminError('Nothing has changed.');
    await saveHouse(db, change);
    return `Set ${changed.map((key) => `${SETTING[key]} to ${say(after[key])}`).join(', ')}.`;
  });
}

/** The odds that move with the money. See odds-cut.ts. */
export async function setOdds(db: Db, admin: Admin, now: number, rules: OddsRules) {
  return act(db, admin, now, async (db) => {
    const amounts = [rules.runnerLoss, rules.shopLoss];
    if (!amounts.every((n) => Number.isSafeInteger(n) && n >= 100 && n <= 99_999_999)) {
      throw new AdminError('Enter each loss as an amount of at least 1, such as 5000.');
    }
    if (![rules.runnerCut, rules.shopCut].every((n) => Number.isInteger(n) && n >= 0 && n <= 90)) {
      throw new AdminError('Enter each cut as a whole percent from 0 to 90.');
    }
    await saveOddsRules(db, rules);
    if (!rules.on) return 'Turned off odds that move with the money.';
    return `Odds move with the money: a runner or number from a loss of ${credits(rules.runnerLoss)}, down by up to `
      + `${rules.runnerCut}%; a shop down ${credits(rules.shopLoss)} today, down by ${rules.shopCut}%.`;
  });
}

// ------------------------------------------------------------------ players

export type Player = {
  id: number; name: string; balance: number; phone: string | null; createdAt: number; role: Role; blocked: boolean; money: Money;
  games: Rights;
};

const PLAYERS = `SELECT users.id, name, phone, balance, created_at, role, blocked,
  count(bets.id) AS bets, coalesce(sum(stake), 0) AS staked, coalesce(sum(paid), 0) AS paid
  FROM users LEFT JOIN bets ON bets.user_id = users.id AND bets.status IN ('WON', 'LOST')`;
const readPlayer = (row: Record<string, unknown>): Omit<Player, 'games'> => ({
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
  return Promise.all(rows.map(async (row) => ({ ...readPlayer(row), games: await rightsOf(db, Number(row.id)) })));
}

export async function getPlayer(db: Db, now: number, id: number) {
  await settleBets(db, now);
  const row = await db.get(`${PLAYERS} WHERE users.id = $1 GROUP BY users.id`, id);
  return row ? { ...readPlayer(row), games: await rightsOf(db, id) } : null;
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
    await logCredits(db, id, now, amount, 'ADMIN', null, reason || (amount > 0 ? 'Given by the admin' : 'Taken by the admin'));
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

// ------------------------------------------------------------------ accounts to pay into

type Typed = { bank: string; number: string; holder: string };

function checkAccount(typed: Typed) {
  const account = readPayAccount(typed);
  if (typeof account === 'string') throw new AdminError(account);
  return account;
}

const typedOf = (row: Record<string, unknown>): Typed => ({ bank: String(row.bank), number: String(row.number), holder: String(row.holder) });

export async function addPayAccount(db: Db, admin: Admin, now: number, typed: Typed) {
  const account = checkAccount(typed);
  return act(db, admin, now, async (db) => {
    const listed = await listPayAccounts(db);
    if (listed.length >= MAX_PAY_ACCOUNTS) throw new AdminError(`Players can choose from ${MAX_PAY_ACCOUNTS} accounts at most.`);
    if (listed.some((a) => a.bank === account.bank && a.number === account.number)) throw new AdminError('That account is already listed.');
    await db.run('INSERT INTO pay_accounts (bank, number, holder) VALUES ($1, $2, $3)', account.bank, account.number, account.holder);
    return `Added the account ${describeAccount(account)} for players to pay into.`;
  });
}

export async function editPayAccount(db: Db, admin: Admin, now: number, id: number, typed: Typed) {
  const account = checkAccount(typed);
  return act(db, admin, now, async (db) => {
    const row = await db.get('SELECT bank, number, holder FROM pay_accounts WHERE id = $1', id);
    if (!row) throw new AdminError('That account has been removed.');
    const before = typedOf(row);
    if (describeAccount(before) === describeAccount(account)) throw new AdminError('Nothing has changed.');
    await db.run('UPDATE pay_accounts SET bank = $1, number = $2, holder = $3 WHERE id = $4', account.bank, account.number, account.holder, id);
    return `Changed the account ${describeAccount(before)} to ${describeAccount(account)}.`;
  });
}

export async function removePayAccount(db: Db, admin: Admin, now: number, id: number) {
  return act(db, admin, now, async (db) => {
    const row = await db.get('DELETE FROM pay_accounts WHERE id = $1 RETURNING bank, number, holder', id);
    if (!row) throw new AdminError('That account has already been removed.');
    return `Removed the account ${describeAccount(typedOf(row))}. Players can no longer pay into it.`;
  });
}

// ------------------------------------------------------------------ payments

/** The payment, if nobody has decided on it yet. */
async function waitingDeposit(db: Queries, id: number) {
  const row = await db.get(
    "SELECT user_id, name, method, rate FROM deposits JOIN users ON users.id = user_id WHERE deposits.id = $1 AND status = 'PENDING'", id,
  );
  if (!row) throw new AdminError('That payment has already been accepted or refused.');
  return {
    userId: Number(row.user_id), name: String(row.name), method: String(row.method), rate: Number(row.rate),
  };
}

/**
 * Gives the player credits for money that has arrived. `amount` is the birr that arrived, whatever the player said.
 * `promotion` is the admin's choice of 5 credits a birr or the usual 2; left out, the payment keeps the rate it was sent at.
 */
export async function acceptDeposit(
  db: Db, admin: Admin, now: number, id: number, amount: number, typed: string, promotion?: boolean,
) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new AdminError('Enter the birr that arrived, such as 500.');
  const reference = readReference(typed);
  if (!reference) throw new AdminError('Enter the transaction ID from the payment. It stops the same payment being used twice.');
  return act(db, admin, now, async (db) => {
    const waiting = await waitingDeposit(db, id);
    const { userId, name, method } = waiting;
    const rate = promotion === undefined ? waiting.rate : promotion ? PROMOTION_CREDITS_PER_BIRR : CREDITS_PER_BIRR;
    const bought = amount * rate;
    if (await isUsed(db, reference)) throw new AdminError(`Credits were already given for ${reference}. Refuse this one.`);
    await db.run(
      "UPDATE deposits SET status = 'ACCEPTED', credited = $1, reference = $2, decided_at = $3, rate = $5 WHERE id = $4",
      bought, reference, now, id, rate,
    );
    await db.run('UPDATE users SET balance = balance + $1 WHERE id = $2', bought, userId);
    const promo = rate === CREDITS_PER_BIRR ? '' : ` with the promotion, ${rate} credits a birr`;
    await logCredits(db, userId, now, bought, 'DEPOSIT', null, `${method} payment ${reference}${promo}`);
    return `Accepted ${method} payment ${reference} from ${name}. ${credits(amount)} birr arrived, added ${credits(bought)} credits${promo}.`;
  });
}

type PhoneEntry = {
  /** Birr, in cents. */
  amount: number;
  /** The account the money went into, or null for cash and the like. */
  account: number | null;
  promotion: boolean;
  note: string;
};

/** The account with this name, for forms where the admin types it. */
export async function idOfName(db: Queries, name: string) {
  const row = await db.get('SELECT id FROM users WHERE lower(name) = lower($1)', name.trim());
  if (!row) throw new AdminError(name.trim() ? `There is no account called “${name.trim()}”.` : 'Enter the player’s name.');
  return Number(row.id);
}

/** Every name but the admins’, for picking a player. */
export const playerNames = async (db: Queries) =>
  (await db.all("SELECT name FROM users WHERE role <> 'admin' ORDER BY lower(name)")).map((row) => String(row.name));

/**
 * Credits for a player who asked by phone. There is no transaction ID or screenshot: the admin has seen the money,
 * or takes it on trust. It is kept as an accepted payment, so it shows with the others.
 */
export async function addPhonePayment(db: Db, admin: Admin, now: number, userId: number, entry: PhoneEntry) {
  const { amount, account, promotion } = entry;
  const note = entry.note.trim().slice(0, 200);
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new AdminError('Enter the birr the player paid, such as 500.');
  if (amount > 10_000_000) throw new AdminError('That is more than 100,000 birr. Check the amount.');
  if (account !== null && !Number.isSafeInteger(account)) throw new AdminError('Pick the account the money went into.');
  return act(db, admin, now, async (db) => {
    const name = await nameOf(db, userId);
    let method = 'Cash or other';
    if (account !== null) {
      const row = await db.get('SELECT bank FROM pay_accounts WHERE id = $1', account);
      if (!row) throw new AdminError('That account has been removed. Pick another.');
      method = String(row.bank);
    }
    const rate = promotion ? PROMOTION_CREDITS_PER_BIRR : CREDITS_PER_BIRR;
    const bought = amount * rate;
    await db.run(
      `INSERT INTO deposits (user_id, method, amount, status, credited, note, sent_at, decided_at, rate, account_id, added_by)
       VALUES ($1, $2, $3, 'ACCEPTED', $4, $5, $6, $6, $7, $8, $9)`,
      userId, method, amount, bought, note, now, rate, account, admin.id,
    );
    await db.run('UPDATE users SET balance = balance + $1 WHERE id = $2', bought, userId);
    const promo = promotion ? ` with the promotion, ${rate} credits a birr` : '';
    await logCredits(db, userId, now, bought, 'DEPOSIT', null, `${method} payment asked for by phone, added by ${admin.name}${promo}`);
    return `Added ${credits(bought)} credits to ${name} for ${credits(amount)} birr (${method}), asked for by phone${promo}.`
      + (note ? ` Note: ${note}` : '');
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
