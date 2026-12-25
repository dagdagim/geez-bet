import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUser } from '../lib/accounts.ts';
import { getBingo, keepBingo } from '../lib/bingo.ts';
import { bingoIdAt, bingoSchedule, cardOf } from '../lib/bingo-rules.ts';
import { getRace } from '../lib/betting.ts';
import { getDraw, keepDraw } from '../lib/keno.ts';
import { drawIdAt, drawSchedule } from '../lib/keno-rules.ts';
import { buildRoom } from '../lib/room.ts';
import { raceIdAt, scheduleOf } from '../lib/schedule.ts';
import { getSpin, keepSpin } from '../lib/spin.ts';
import { spinIdAt, spinSchedule } from '../lib/spin-rules.ts';
import {
  applyAutomaticTestPicks, listTestPicks, pickLeastStaked, setSandboxTestMode, setTestMode, testModeLock, testModeOn,
  testSandboxOn,
} from '../lib/test-mode.ts';
import { registerTestEvent, testSandboxAvailable } from '../lib/test-mode-state.ts';
import { ensureSandboxShop } from '../lib/test-sandbox.ts';
import { sellTicket } from '../lib/tickets.ts';
import { testDatabase } from './helpers.ts';

const OPEN = { GEEZ_TEST_MODE: '1', DATABASE_URL: 'postgres://me:pw@localhost:5432/greyhouse' };
type Environment = { GEEZ_TEST_MODE?: string; DATABASE_URL?: string; VERCEL?: string };

async function withTestEnvironment<T>(work: () => Promise<T>) {
  const env = process.env as Environment;
  const before = { GEEZ_TEST_MODE: env.GEEZ_TEST_MODE, DATABASE_URL: env.DATABASE_URL, VERCEL: env.VERCEL };
  env.GEEZ_TEST_MODE = OPEN.GEEZ_TEST_MODE;
  env.DATABASE_URL = OPEN.DATABASE_URL;
  delete env.VERCEL;
  try {
    return await work();
  } finally {
    for (const key of Object.keys(before) as (keyof Environment)[]) {
      if (before[key] === undefined) delete env[key];
      else env[key] = before[key];
    }
  }
}

async function setup() {
  const db = await testDatabase();
  const now = Date.now();
  const shop = (await createUser(db, 'Test_Shop', 'correct horse', now))!;
  const admin = { id: (await createUser(db, 'Boss', 'correct horse', now))!, name: 'Boss' };
  return { db, shop, admin };
}

async function openRace(db: Awaited<ReturnType<typeof testDatabase>>, now: number) {
  let id = (await raceIdAt(db, 'dogs', now))!;
  let schedule = await scheduleOf(db, id);
  if (now >= schedule.closesAt) {
    id++;
    schedule = await scheduleOf(db, id);
    now = schedule.opensAt + 1000;
  } else {
    now = Math.max(now, schedule.opensAt + 1000);
  }
  return { id, schedule, now };
}

test('test mode stays locked on the live site, without the flag, and with a database elsewhere', () => {
  assert.equal(testModeLock(OPEN), null);
  assert.equal(testModeLock({ ...OPEN, DATABASE_URL: 'postgres://me:pw@127.0.0.1/greyhouse' }), null);
  assert.match(testModeLock({ ...OPEN, VERCEL: '1' })!, /never works on the live site/);
  assert.match(testModeLock({ DATABASE_URL: OPEN.DATABASE_URL })!, /GEEZ_TEST_MODE=1/);
  assert.match(testModeLock({ ...OPEN, GEEZ_TEST_MODE: 'yes' })!, /GEEZ_TEST_MODE=1/);
  assert.match(testModeLock({ ...OPEN, DATABASE_URL: 'postgres://me:pw@db.example.com/greyhouse' })!, /on this computer/);
  assert.match(testModeLock({ ...OPEN, DATABASE_URL: 'postgres://me:pw@localhost.example.com/x' })!, /on this computer/);
  assert.match(testModeLock({ ...OPEN, DATABASE_URL: '' })!, /on this computer/);
  assert.equal(testSandboxAvailable({ VERCEL: '1' }), true);
  assert.equal(testSandboxAvailable(OPEN), true);
  assert.equal(testSandboxAvailable({}), false);
});

test('test mode is off until an admin turns it on, and a shut lock keeps it off', async () => {
  const { db, admin } = await setup();
  const now = Date.now();
  const LIVE = { ...OPEN, VERCEL: '1' };
  assert.equal(await testModeOn(db, OPEN), false);
  await assert.rejects(() => setTestMode(db, admin, now, true, LIVE), /live site/);

  await setTestMode(db, admin, now, true, OPEN);
  assert.equal(await testModeOn(db, OPEN), true);
  assert.equal(await testModeOn(db, LIVE), false);
  await assert.rejects(() => setTestMode(db, admin, now, false, LIVE), /live site/);

  await setTestMode(db, admin, now, false, OPEN);
  assert.equal(await testModeOn(db, OPEN), false);
  const log = (await db.all('SELECT admin, action FROM admin_log ORDER BY id')).map((row) => `${row.admin}: ${row.action}`);
  assert.deepEqual(log, ['Boss: TEST MODE: turned on.', 'Boss: TEST MODE: turned off.']);
});

test('the system picks randomly among outcomes tied for the lowest stake, including zero', () => {
  const tied = pickLeastStaked([1, 2, 3], new Map([[1, 50], [2, 0], [3, 0]]), 1, () => 0);
  assert.deepEqual(tied, [3]);
  const zeroes = pickLeastStaked([1, 2, 3], new Map([[1, 50]]), 2, () => 0);
  assert.deepEqual(new Set(zeroes), new Set([2, 3]));
  assert.throws(() => pickLeastStaked([1], new Map(), 2), RangeError);
});

test('the live sandbox picks only inside its separate database and remains available behind the production lock', async () => {
  const live = await testDatabase();
  const sandbox = await testDatabase();
  const now = Date.now();
  const LIVE = { ...OPEN, VERCEL: '1' };
  const admin = { id: (await createUser(sandbox, 'Sandbox_Admin', 'correct horse', now))!, name: 'Sandbox_Admin' };
  await setSandboxTestMode(sandbox, admin, now, true);
  const shop = await ensureSandboxShop(sandbox, now);
  const { id, schedule, now: saleAt } = await openRace(sandbox, now);
  const race = await getRace(sandbox, id);
  const stakedRunner = race.runners[0];
  const ticket = await sellTicket(
    sandbox, shop, id, [{ type: 'WIN', first: stakedRunner.trap, second: null, stake: 1000 }], saleAt, true,
  );
  assert.equal(ticket.test, true);
  assert.equal(await testSandboxOn(sandbox), true);
  assert.equal(await testModeOn(sandbox, LIVE), false);
  assert.equal(await testModeOn(live, LIVE), false);

  const liveRaceBefore = (await getRace(live, id)).result.order;
  await applyAutomaticTestPicks(sandbox, schedule.startsAt, LIVE, true);
  await applyAutomaticTestPicks(live, schedule.startsAt, LIVE);
  assert.notEqual((await getRace(sandbox, id)).result.order[0], stakedRunner.trap);
  assert.deepEqual((await getRace(live, id)).result.order, liveRaceBefore);
  assert.equal((await listTestPicks(sandbox)).length, 1);
  assert.deepEqual(await listTestPicks(live), []);
});

test('race results are picked after betting closes, marked as test, and logged; test events reject sales when mode is off', async () =>
  withTestEnvironment(async () => {
    const { db, shop, admin } = await setup();
    const now = Date.now();
    const { id, schedule, now: saleAt } = await openRace(db, now);
    const race = await getRace(db, id);
    const winner = race.runners[0].trap;
    const lines = race.runners.filter((runner) => runner.trap !== winner)
      .map((runner) => ({ type: 'WIN' as const, first: runner.trap, second: null, stake: 1000 }));
    await setTestMode(db, admin, saleAt, true, OPEN);

    const ticket = await sellTicket(db, shop, id, lines, saleAt);
    assert.equal(ticket.test, true);
    const before = (await getRace(db, id)).result.order;
    await applyAutomaticTestPicks(db, schedule.startsAt - 1, OPEN);
    assert.deepEqual((await getRace(db, id)).result.order, before);
    assert.deepEqual(await listTestPicks(db), []);

    await setTestMode(db, admin, saleAt + 1, false, OPEN);
    await assert.rejects(() => sellTicket(db, shop, id, lines, saleAt + 2), /Test mode is off/);
    await applyAutomaticTestPicks(db, schedule.startsAt, OPEN);

    const result = await getRace(db, id);
    assert.equal(result.result.order[0], winner);
    assert.equal(result.test, true);
    assert.equal((await buildRoom(db, 'dogs', null, schedule.startsAt))!.test, true);
    const [pick] = await listTestPicks(db);
    assert.equal(pick.admin, 'System');
    assert.match(pick.chosen, new RegExp(`${winner}`));
    const log = await db.all("SELECT action FROM admin_log WHERE admin = 'System'");
    assert.equal(log.length, 1);
    assert.match(String(log[0].action), /automatically picked/);
  }));

test('only events whose first ticket was sold in test mode get automatic results', async () =>
  withTestEnvironment(async () => {
    const { db, shop, admin } = await setup();
    const { id, schedule, now } = await openRace(db, Date.now());
    const race = await getRace(db, id);
    const line = { type: 'WIN' as const, first: race.runners[0].trap, second: null, stake: 1000 };
    const ordinary = await sellTicket(db, shop, id, [line], now);
    await setTestMode(db, admin, now, true, OPEN);
    const alsoOrdinary = await sellTicket(db, shop, id, [line], now + 1);
    const before = (await getRace(db, id)).result.order;

    assert.equal(ordinary.test, false);
    assert.equal(alsoOrdinary.test, false);
    await applyAutomaticTestPicks(db, schedule.startsAt, OPEN);
    assert.deepEqual((await getRace(db, id)).result.order, before);
    assert.deepEqual(await listTestPicks(db), []);
  }));

test('Keno, Spin and Bingo choose their least-staked numbers and log each result', async () => {
  const { db, shop, admin } = await setup();
  const now = Date.now();
  await setTestMode(db, admin, now, true, OPEN);

  const kenoId = drawIdAt(now);
  const kenoAt = drawSchedule(kenoId).opensAt + 1000;
  await keepDraw(db, await getDraw(db, kenoId));
  await registerTestEvent(db, 'draw', kenoId, OPEN);
  await db.run(
    `INSERT INTO bets (user_id, draw_id, type, picks, stake, odds, placed_at)
     VALUES ($1, $2, 'KENO', $3, $4, $5, $6)`,
    shop, kenoId, [1], 1000, 100, kenoAt,
  );

  const spinId = spinIdAt(now);
  const spinAt = spinSchedule(spinId).opensAt + 1000;
  await keepSpin(db, await getSpin(db, spinId));
  await registerTestEvent(db, 'draw', spinId, OPEN);
  await db.run(
    `INSERT INTO bets (user_id, draw_id, type, picks, stake, odds, placed_at)
     VALUES ($1, $2, 'SPIN', $3, $4, $5, $6)`,
    shop, spinId, [0], 1000, 3600, spinAt,
  );

  const bingoId = bingoIdAt(now);
  const bingoAt = bingoSchedule(bingoId).opensAt + 1000;
  const card = 57;
  const cardNumbers = cardOf(card).filter((number) => number > 0);
  await keepBingo(db, await getBingo(db, bingoId));
  await registerTestEvent(db, 'draw', bingoId, OPEN);
  await db.run(
    `INSERT INTO bets (user_id, draw_id, type, picks, stake, odds, placed_at)
     VALUES ($1, $2, 'BINGO', $3, $4, $5, $6)`,
    shop, bingoId, [card, ...cardOf(card)], 1000, 100, bingoAt,
  );

  await applyAutomaticTestPicks(
    db,
    Math.max(drawSchedule(kenoId).startsAt, spinSchedule(spinId).startsAt, bingoSchedule(bingoId).startsAt),
    OPEN,
  );

  const keno = await getDraw(db, kenoId);
  assert.equal(keno.numbers.length, 20);
  assert.ok(!keno.numbers.includes(1));
  assert.equal(keno.test, true);

  const spin = await getSpin(db, spinId);
  assert.notEqual(spin.number, 0);
  assert.equal(spin.test, true);

  const bingo = await getBingo(db, bingoId);
  assert.equal(bingo.numbers.length, 35);
  assert.ok(bingo.numbers.every((number) => !cardNumbers.includes(number)));
  assert.equal(bingo.test, true);

  const picks = await listTestPicks(db);
  assert.equal(picks.length, 3);
  assert.ok(picks.every((pick) => pick.admin === 'System'));
  assert.equal((await db.all("SELECT id FROM admin_log WHERE admin = 'System'")).length, 3);
});
