import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUser, getUser } from '../lib/accounts.ts';
import { setAccess, setPaused } from '../lib/admin.ts';
import { getRace, listBets, settleBets } from '../lib/betting.ts';
import { ticketsToday } from '../lib/cashier.ts';
import { DRIVER_NAMES } from '../lib/drivers.ts';
import { askFor, rightsOf } from '../lib/game-access.ts';
import { openDatabase } from '../lib/db.ts';
import { createRace, DEFAULT_RULES } from '../lib/racing.ts';
import { RIDER_NAMES } from '../lib/riders.ts';
import { buildRoom } from '../lib/room.ts';
import { nextRules, raceIdAt, scheduleOf } from '../lib/schedule.ts';
import { idsOf, numberOf, numbersTo, raceName, runnersOf, SPORTS, sportOf } from '../lib/sports.ts';
import { sellTicket } from '../lib/tickets.ts';
import { liteSource, START_BALANCE, testDatabase } from './helpers.ts';

const MOTOR = ['motorbikes', 'cars'] as const;

test('each sport has its own race numbers, and they never meet', () => {
  assert.equal(sportOf(idsOf('horses')[1]), 'horses');
  assert.equal(sportOf(SPORTS.motorbikes.firstId), 'motorbikes');
  assert.equal(sportOf(idsOf('motorbikes')[1]), 'motorbikes');
  assert.equal(sportOf(SPORTS.cars.firstId + 12), 'cars');
  assert.equal(raceName(SPORTS.cars.firstId), `Car race ${(SPORTS.cars.firstId % 960) + 1}`);
  assert.equal(raceName(SPORTS.motorbikes.firstId + 5), `Motorbike race ${((SPORTS.motorbikes.firstId + 5) % 960) + 1}`);
});

test('six riders and six drivers race, drawn from their own names, at a believable pace', () => {
  for (const sport of MOTOR) {
    const names = new Set<string>(sport === 'cars' ? DRIVER_NAMES : RIDER_NAMES);
    const times = [];
    for (let i = 0; i < 400; i++) {
      const { runners, result } = createRace(SPORTS[sport].firstId + i, 'motor-secret', DEFAULT_RULES[sport]);
      assert.equal(runners.length, 6);
      assert.ok(runners.every((runner) => names.has(runner.name)));
      assert.equal(new Set(runners.map((runner) => runner.name)).size, 6);
      assert.deepEqual([...result.order].sort(), [1, 2, 3, 4, 5, 6]);
      times.push(result.times[0]);
    }
    const fastest = Math.min(...times), slowest = Math.max(...times);
    assert.ok(fastest > SPORTS[sport].time.FAST - 2 && slowest < SPORTS[sport].time.HEAVY + 3, `${sport} ${fastest} ${slowest}`);
  }
});

for (const sport of MOTOR) {
  test(`${sport}: a place needs approval, then sells, and the race pays out`, async () => {
    const db = await testDatabase();
    const id = (await raceIdAt(db, sport, Date.now()))!;
    assert.equal(sportOf(id), sport);
    const times = await scheduleOf(db, id);
    const now = times.opensAt + 1000;
    const shop = (await createUser(db, 'Shop', 'correct horse', now))!;
    const admin = { id: (await createUser(db, 'Boss', 'correct horse', now))!, name: 'Boss' };
    const win = { type: 'WIN', first: 1, second: null, stake: 1000 } as const;
    await assert.rejects(() => sellTicket(db, shop, id, [win], now), new RegExp(`not approved your place for ${sport === 'cars' ? 'car' : 'motorbike'} racing`));
    await askFor(db, shop, [sport], now);
    assert.equal((await rightsOf(db, shop))[sport], 'ASKED');
    await setAccess(db, admin, now, shop, sport, true, true);

    const race = await getRace(db, id);
    const [a, b, c] = race.result.order;
    await sellTicket(db, shop, id, [
      { type: 'WIN', first: a, second: null, stake: 1000 },
      { type: 'TRIFECTA', first: a, second: b, third: c, stake: 500 },
      { type: 'SHOW', first: race.result.order[5], second: null, stake: 1000 },
    ], now);
    const balance = async () => (await getUser(db, shop))!.balance;
    assert.equal(await balance(), START_BALANCE - 2500);
    assert.equal((await ticketsToday(db, shop, sport, now)).length, 1);
    assert.equal((await ticketsToday(db, shop, 'horses', now)).length, 0);

    // The result stays hidden until the lights go out.
    assert.equal((await buildRoom(db, sport, null, times.startsAt - 1))!.result, null);
    await settleBets(db, times.settlesAt);
    const bets = await listBets(db, shop);
    // Tickets show the numbers the bikes or cars wear.
    for (const bet of bets) {
      assert.ok('numbers' in bet);
      assert.deepEqual(bet.numbers, runnersOf(bet).map((n) => numberOf(race.runners[n - 1])));
    }
    assert.deepEqual(bets.map((bet) => bet.status).sort(), ['LOST', 'WON', 'WON']);
    assert.equal(await balance(), START_BALANCE - 2500 + bets.reduce((sum, bet) => sum + (bet.paid ?? 0), 0));

    // Paused, it stops on its own without touching the others.
    await setPaused(db, admin, now, sport, true);
    assert.equal(await raceIdAt(db, sport, times.endsAt + 1), null);
    assert.notEqual(await raceIdAt(db, 'dogs', times.endsAt + 1), null);
  });
}

for (const sport of MOTOR) {
  test(`${sport}: each race draws six of the fifteen, a different six each time, and they all take turns`, () => {
    const seen = new Set<number>(), lineups = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const id = SPORTS[sport].firstId + i;
      const race = createRace(id, 'pool-secret', DEFAULT_RULES[sport]);
      const numbers = race.runners.map(numberOf);
      assert.equal(new Set(numbers).size, 6);
      assert.ok(numbers.every((n) => Number.isInteger(n) && n >= 1 && n <= 15));
      assert.deepEqual(numbers, [...numbers].sort((a, b) => a - b), 'they line up in the order of their numbers');
      numbers.forEach((n) => seen.add(n));
      lineups.add(numbers.join());
      // They are drawn apart from everything else, so a race is the same as it would be without the pool.
      const without = createRace(id, 'pool-secret', { ...DEFAULT_RULES[sport], pool: undefined });
      assert.deepEqual(race.runners.map(({ number, ...rest }) => rest), without.runners);
      assert.deepEqual(race.result, without.result);
      assert.deepEqual(without.runners.map(numberOf), numbersTo(6));
    }
    assert.deepEqual([...seen].sort((a, b) => a - b), numbersTo(15));
    assert.ok(lineups.size > 300, `${lineups.size} different line-ups`);
  });
}

test('a site that raced bikes and cars 1 to 6 draws them from fifteen from the next race on', async () => {
  const source = await liteSource();
  const db = await openDatabase(source);
  // As the site was before: no pools in the rules.
  for (const sport of MOTOR) {
    await db.run(`UPDATE programmes SET card = (card::jsonb - 'pool')::text WHERE first_id = $1`, SPORTS[sport].firstId);
  }
  await db.run('DELETE FROM steps WHERE id >= (SELECT max(id) - 4 FROM steps)'); // the pools, the pace of dogs and horses, test picks and test events
  const ids = await Promise.all(MOTOR.map(async (sport) => (await raceIdAt(db, sport, Date.now()))!));
  for (const id of ids) assert.deepEqual((await getRace(db, id)).runners.map(numberOf), numbersTo(6));

  const upgraded = await openDatabase(source);
  for (const [i, sport] of MOTOR.entries()) {
    assert.deepEqual((await getRace(upgraded, ids[i])).runners.map(numberOf), numbersTo(6));
    const next = (await getRace(upgraded, ids[i] + 1)).runners;
    assert.equal(next.length, 6);
    assert.ok(next.every((r) => r.number! >= 1 && r.number! <= 15));
    assert.equal((await nextRules(upgraded, sport)).rules.pool, 15);
  }
  assert.equal((await nextRules(upgraded, 'horses')).rules.pool, undefined);
  await upgraded.close();
});
