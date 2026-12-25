import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setAccess } from '../lib/admin.ts';
import { createUser } from '../lib/accounts.ts';
import { getRace, listBets, settleBets } from '../lib/betting.ts';
import { getBingo } from '../lib/bingo.ts';
import { cardOf } from '../lib/bingo-rules.ts';
import { askFor } from '../lib/game-access.ts';
import { getDraw } from '../lib/keno.ts';
import { buildRoom, buildSpin } from '../lib/room.ts';
import { raceIdAt, scheduleOf } from '../lib/schedule.ts';
import { getSpin } from '../lib/spin.ts';
import { spinIdAt, spinSchedule } from '../lib/spin-rules.ts';
import {
  chooseBingo, chooseKeno, chooseRace, chooseSpin, listTestPicks, raceTarget, setTestMode, testModeLock, testModeOn,
} from '../lib/test-mode.ts';
import { findTicket, sellSpin } from '../lib/tickets.ts';
import { placeBet, testDatabase } from './helpers.ts';

const OPEN = { GEEZ_TEST_MODE: '1', DATABASE_URL: 'postgres://me:pw@localhost:5432/greyhouse' };

test('test mode stays locked on the live site, without the flag, and with a database elsewhere', () => {
  assert.equal(testModeLock(OPEN), null);
  assert.equal(testModeLock({ ...OPEN, DATABASE_URL: 'postgres://me:pw@127.0.0.1/greyhouse' }), null);
  assert.match(testModeLock({ ...OPEN, VERCEL: '1' })!, /never works on the live site/);
  assert.match(testModeLock({ DATABASE_URL: OPEN.DATABASE_URL })!, /GEEZ_TEST_MODE=1/);
  assert.match(testModeLock({ ...OPEN, GEEZ_TEST_MODE: 'yes' })!, /GEEZ_TEST_MODE=1/);
  assert.match(testModeLock({ ...OPEN, DATABASE_URL: 'postgres://me:pw@db.example.com/greyhouse' })!, /on this computer/);
  assert.match(testModeLock({ ...OPEN, DATABASE_URL: 'postgres://me:pw@localhost.example.com/x' })!, /on this computer/);
  assert.match(testModeLock({ ...OPEN, DATABASE_URL: '' })!, /on this computer/);
});

async function setup() {
  const db = await testDatabase();
  const now = Date.now();
  const shop = (await createUser(db, 'Test_Shop', 'correct horse', now))!;
  const admin = { id: (await createUser(db, 'Boss', 'correct horse', now))!, name: 'Boss' };
  return { db, shop, admin };
}

test('test mode is off until an admin turns it on, and a shut lock keeps it off', async () => {
  const { db, admin } = await setup();
  const now = Date.now();
  const LIVE = { ...OPEN, VERCEL: '1' };
  assert.equal(await testModeOn(db, OPEN), false);
  await assert.rejects(() => chooseSpin(db, admin, now, 17, OPEN), /Turn test mode on first/);
  await assert.rejects(() => setTestMode(db, admin, now, true, LIVE), /live site/);

  await setTestMode(db, admin, now, true, OPEN);
  assert.equal(await testModeOn(db, OPEN), true);
  // The same database on the live site: still off, and nothing can be chosen.
  assert.equal(await testModeOn(db, LIVE), false);
  await assert.rejects(() => chooseSpin(db, admin, now, 17, LIVE), /live site/);
  await assert.rejects(() => chooseSpin(db, admin, now, 17, {}), /GEEZ_TEST_MODE/);
  assert.deepEqual(await listTestPicks(db), []);

  await setTestMode(db, admin, now, false, OPEN);
  assert.equal(await testModeOn(db, OPEN), false);
  const log = (await db.all('SELECT admin, action FROM admin_log ORDER BY id')).map((row) => `${row.admin}: ${row.action}`);
  assert.deepEqual(log, ['Boss: TEST MODE: turned on.', 'Boss: TEST MODE: turned off.']);
});

test('a chosen spin is the result, and its tickets, room and log say TEST', async () => {
  const { db, shop, admin } = await setup();
  const id = spinIdAt(Date.now());
  const times = spinSchedule(id);
  const now = times.opensAt + 1000;
  await askFor(db, shop, ['spin'], now);
  await setAccess(db, admin, now, shop, 'spin', true, true);
  await setTestMode(db, admin, now, true, OPEN);

  const number = ((await getSpin(db, id)).number + 1) % 37; // not what it would have been
  assert.match(await chooseSpin(db, admin, now, number, OPEN), new RegExp(`will end with the ball on ${number}`));
  assert.equal((await getSpin(db, id)).number, number);
  assert.equal((await buildSpin(db, null, now)).test, true);

  const ticket = await sellSpin(db, shop, id, [{ spot: `N${number}`, stake: 1000 }], now);
  assert.equal(ticket.test, true);
  await settleBets(db, times.settlesAt);
  const [bet] = await listBets(db, shop);
  assert.equal(bet.status, 'WON');
  assert.equal(bet.paid, 36_000);
  assert.equal((await findTicket(db, shop, ticket.code, times.settlesAt)).test, true);
  // Once a ticket is sold on it, the next choice is for the spin after.
  await chooseSpin(db, admin, now, 5, OPEN);
  assert.equal((await getSpin(db, id)).number, number);
  assert.equal((await getSpin(db, id + 1)).number, 5);

  const picks = await listTestPicks(db);
  assert.deepEqual(picks.map((pick) => [pick.kind, pick.id, pick.admin]), [['draw', id + 1, 'Boss'], ['draw', id, 'Boss']]);
  assert.match(picks[1].chosen, new RegExp(`^Spin \\d+: the ball on ${number}$`));
  const log = await db.all("SELECT action FROM admin_log WHERE action LIKE 'TEST MODE: Spin%'");
  assert.equal(log.length, 2);
});

test('chosen runners finish first and second, the rest keep their order, and bets are paid on it', async () => {
  const { db, shop, admin } = await setup();
  const id = (await raceIdAt(db, 'dogs', Date.now()))!;
  const times = await scheduleOf(db, id);
  const now = times.opensAt + 1000;
  await setTestMode(db, admin, now, true, OPEN);
  const before = (await getRace(db, id)).result.order;
  const [first, second] = before.toReversed(); // the last two finish first
  assert.equal((await raceTarget(db, 'dogs', now))!.id, id);

  await chooseRace(db, admin, now, 'dogs', first, second, OPEN);
  const race = await getRace(db, id);
  assert.deepEqual(race.result.order, [first, second, ...before.filter((t) => t !== first && t !== second)]);
  assert.equal(race.hash, (await getRace(db, id)).hash);
  assert.equal(race.test, true);
  assert.equal((await buildRoom(db, 'dogs', null, now))!.test, true);
  await assert.rejects(() => chooseRace(db, admin, now, 'dogs', first, first, OPEN), /Pick runners/);

  const ticket = await placeBet(db, shop, id, { type: 'EXACTA', first, second }, 1000, now);
  assert.equal(ticket.test, true);
  await settleBets(db, times.settlesAt);
  assert.equal((await listBets(db, shop))[0].status, 'WON');
  assert.equal((await raceTarget(db, 'dogs', now))!.id, id + 1); // sold on, so the next race
});

test('chosen Keno numbers and a chosen Bingo card come out first', async () => {
  const { db, admin } = await setup();
  const now = Date.now();
  await setTestMode(db, admin, now, true, OPEN);
  const kenoMessage = await chooseKeno(db, admin, now, '7, 23 60', OPEN);
  const drawId = Number((await listTestPicks(db))[0].id);
  const draw = await getDraw(db, drawId);
  assert.deepEqual(draw.numbers.slice(0, 3), [7, 23, 60]);
  assert.equal(new Set(draw.numbers).size, 20);
  assert.match(kenoMessage, /numbers 7, 23, 60 drawn/);
  await assert.rejects(() => chooseKeno(db, admin, now, '81', OPEN), /1 to 80/);

  await chooseBingo(db, admin, now, 57, OPEN);
  const bingo = await getBingo(db, Number((await listTestPicks(db))[0].id));
  const top = cardOf(57).slice(0, 5).filter((n) => n > 0);
  assert.deepEqual(bingo.numbers.slice(0, top.length), top);
  assert.equal(new Set(bingo.numbers).size, 35);
  assert.equal(bingo.test, true);
});
