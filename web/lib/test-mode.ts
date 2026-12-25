// Test mode: the admin chooses who wins the next race or draw, so tickets, results, payouts and reports can be checked
// from start to end. Only for a copy of the site on the tester's own computer: it never works on the live site, and never
// with a database anywhere else, because there every ticket is real money and one result is every shop's result.
//
// A chosen result is kept as the race or draw itself, before any ticket is on it, so everything after it works as
// usual. Each one is written to test_picks, so tickets and results on it say TEST, and to the admin log.
import type { Db, Queries } from './db.ts';
import { act, AdminError } from './admin.ts';
import { getRace } from './betting.ts';
import { cardOf, bingoIdAt, bingoNumber, bingoSchedule, CARDS, DRAWN as BINGO_DRAWN } from './bingo-rules.ts';
import { getBingo } from './bingo.ts';
import { getDraw } from './keno.ts';
import { drawIdAt, drawNumber, drawSchedule, DRAWN as KENO_DRAWN, MAX_PICKS, NUMBERS } from './keno-rules.ts';
import type { Race, Schedule } from './racing.ts';
import { raceIdAt, scheduleOf } from './schedule.ts';
import { getSpin } from './spin.ts';
import { spinIdAt, spinNumber, spinSchedule } from './spin-rules.ts';
import { numberOf, raceName, SPORTS, type Sport } from './sports.ts';
import type { Kind } from './test-picks.ts';

export { listTestPicks, testIds, type Kind, type TestPick } from './test-picks.ts';

type Env = Record<string, string | undefined>;
const HERE = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** Why test mode can't be used on this server, or null if it can. All three locks must be open. */
export function testModeLock(env: Env = process.env): string | null {
  if (env.VERCEL) return 'Test mode never works on the live site.';
  if (env.GEEZ_TEST_MODE !== '1') return 'Test mode works only on a copy started with GEEZ_TEST_MODE=1.';
  let host = '';
  try {
    host = new URL(env.DATABASE_URL ?? '').hostname;
  } catch {}
  if (!HERE.has(host)) return 'Test mode works only with a database on this computer, never the live one.';
  return null;
}

/** Whether the switch is on. Off until an admin turns it on, and always off where the locks are shut. */
export async function testModeOn(db: Queries, env: Env = process.env) {
  if (testModeLock(env)) return false;
  return (await db.get("SELECT value FROM settings WHERE key = 'test_mode'"))?.value === 'on';
}

type Admin = { id: number; name: string };

async function mustBeOn(db: Queries, env: Env) {
  const lock = testModeLock(env);
  if (lock) throw new AdminError(lock);
  if (!(await testModeOn(db, env))) throw new AdminError('Turn test mode on first.');
}

export async function setTestMode(db: Db, admin: Admin, now: number, on: boolean, env: Env = process.env) {
  const lock = testModeLock(env);
  if (lock) throw new AdminError(lock);
  return act(db, admin, now, async (db) => {
    await db.run(
      "INSERT INTO settings VALUES ('test_mode', $1) ON CONFLICT (key) DO UPDATE SET value = $1", on ? 'on' : 'off',
    );
    return on ? 'TEST MODE: turned on.' : 'TEST MODE: turned off.';
  });
}

// ------------------------------------------------------------------ which race or draw

export type Target = { id: number; name: string; schedule: Schedule };

/** Leave time to sell a ticket on it after choosing. */
const LEAST = 15_000;

async function unsold(db: Queries, kind: Kind, id: number) {
  return !(await db.get(`SELECT 1 FROM tickets WHERE ${kind}_id = $1 LIMIT 1`, id));
}

/** The race or draw open now if nothing is sold on it yet and betting stays open a while, or else the one after it. */
async function nextOf(
  db: Queries, kind: Kind, now: number, current: number, schedule: (id: number) => Schedule | Promise<Schedule>,
  name: (id: number) => string,
) {
  const open = await schedule(current);
  const id = now < open.closesAt - LEAST && (await unsold(db, kind, current)) ? current : current + 1;
  return { id, name: name(id), schedule: await schedule(id) };
}

export async function raceTarget(db: Queries, sport: Sport, now: number): Promise<Target | null> {
  const current = await raceIdAt(db, sport, now);
  if (current === null) return null; // paused
  return nextOf(db, 'race', now, current, (id) => scheduleOf(db, id), raceName);
}
export const kenoTarget = (db: Queries, now: number) =>
  nextOf(db, 'draw', now, drawIdAt(now), drawSchedule, (id) => `Keno ${drawNumber(id)}`);
export const spinTarget = (db: Queries, now: number) =>
  nextOf(db, 'draw', now, spinIdAt(now), spinSchedule, (id) => `Spin ${spinNumber(id)}`);
export const bingoTarget = (db: Queries, now: number) =>
  nextOf(db, 'draw', now, bingoIdAt(now), bingoSchedule, (id) => `Bingo ${bingoNumber(id)}`);

// ------------------------------------------------------------------ choosing

/** Keeps the race or draw with the chosen result, before anything is sold on it, and writes it down. */
async function keep(db: Queries, kind: Kind, target: Target, data: object, chosen: string, admin: Admin, now: number) {
  if (now >= target.schedule.closesAt) throw new AdminError(`Betting on ${target.name} has closed. Try again.`);
  if (!(await unsold(db, kind, target.id))) throw new AdminError(`${target.name} already has tickets. Try again.`);
  const table = kind === 'race' ? 'races' : 'draws';
  await db.run(
    `INSERT INTO ${table} (id, data) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`,
    target.id, JSON.stringify({ ...data, test: true }),
  );
  await db.run(
    `INSERT INTO test_picks (kind, id, chosen, admin, at) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (kind, id) DO UPDATE SET chosen = EXCLUDED.chosen, admin = EXCLUDED.admin, at = EXCLUDED.at`,
    kind, target.id, `${target.name}: ${chosen}`, admin.name, now,
  );
  return `TEST MODE: ${target.name} will end with ${chosen}.`;
}

/** The chosen runners finish first and second, and the rest keep their places after them. */
export function withWinners(race: Race, first: number, second: number | null): Race {
  const traps = race.runners.map((r) => r.trap);
  if (!traps.includes(first) || (second !== null && (!traps.includes(second) || second === first))) {
    throw new AdminError('Pick runners from this race.');
  }
  const top = second === null ? [first] : [first, second];
  const order = [...top, ...race.result.order.filter((trap) => !top.includes(trap))];
  return { ...race, result: { ...race.result, order } };
}

export async function chooseRace(
  db: Db, admin: Admin, now: number, sport: Sport, first: number, second: number | null, env: Env = process.env,
) {
  await mustBeOn(db, env);
  return act(db, admin, now, async (db) => {
    const target = await raceTarget(db, sport, now);
    if (!target) throw new AdminError(`${SPORTS[sport].title} racing is paused.`);
    const race = withWinners(await getRace(db, target.id), first, second);
    const label = (trap: number) => {
      const runner = race.runners[trap - 1];
      return `${numberOf(runner)} ${runner.name}`;
    };
    const chosen = second === null ? `${label(first)} first` : `${label(first)} first and ${label(second)} second`;
    return keep(db, 'race', target, race, chosen, admin, now);
  });
}

/** The chosen numbers come out first, then the rest of the draw as it was. */
export function withFirst(numbers: number[], chosen: number[], drawn: number) {
  return [...chosen, ...numbers.filter((n) => !chosen.includes(n))].slice(0, drawn);
}

function numbersIn(text: string, most: number, highest: number, least = 1) {
  const numbers = [...new Set((text.match(/\d+/g) ?? []).map(Number))];
  if (numbers.length === 0) throw new AdminError('Type at least one number.');
  if (numbers.length > most) throw new AdminError(`Type up to ${most} numbers.`);
  if (numbers.some((n) => n < least || n > highest)) throw new AdminError(`Numbers go from ${least} to ${highest}.`);
  return numbers;
}

export async function chooseKeno(db: Db, admin: Admin, now: number, text: string, env: Env = process.env) {
  await mustBeOn(db, env);
  const chosen = numbersIn(text, MAX_PICKS, NUMBERS);
  return act(db, admin, now, async (db) => {
    const target = await kenoTarget(db, now);
    const draw = await getDraw(db, target.id);
    const numbers = withFirst(draw.numbers, chosen, KENO_DRAWN);
    return keep(db, 'draw', target, { ...draw, numbers }, `numbers ${chosen.join(', ')} drawn`, admin, now);
  });
}

export async function chooseSpin(db: Db, admin: Admin, now: number, number: number, env: Env = process.env) {
  await mustBeOn(db, env);
  if (!Number.isInteger(number) || number < 0 || number > 36) throw new AdminError('Pick a number from 0 to 36.');
  return act(db, admin, now, async (db) => {
    const target = await spinTarget(db, now);
    const spin = await getSpin(db, target.id);
    return keep(db, 'draw', target, { ...spin, number }, `the ball on ${number}`, admin, now);
  });
}

/** The card's top row comes out first, so it completes at least that line. */
export async function chooseBingo(db: Db, admin: Admin, now: number, card: number, env: Env = process.env) {
  await mustBeOn(db, env);
  if (!Number.isInteger(card) || card < 1 || card > CARDS) throw new AdminError(`Pick a card from 1 to ${CARDS}.`);
  return act(db, admin, now, async (db) => {
    const target = await bingoTarget(db, now);
    const draw = await getBingo(db, target.id);
    const numbers = withFirst(draw.numbers, cardOf(card).slice(0, 5).filter((n) => n > 0), BINGO_DRAWN);
    return keep(db, 'draw', target, { ...draw, numbers }, `card ${card} completing its top line`, admin, now);
  });
}
