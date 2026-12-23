import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUser, getUser } from '../lib/accounts.ts';
import { setAccess, setPaused } from '../lib/admin.ts';
import { getRace, listBets, settleBets } from '../lib/betting.ts';
import { ticketsToday } from '../lib/cashier.ts';
import { DRIVER_NAMES } from '../lib/drivers.ts';
import { askFor, rightsOf } from '../lib/game-access.ts';
import { createRace, DEFAULT_RULES } from '../lib/racing.ts';
import { RIDER_NAMES } from '../lib/riders.ts';
import { buildRoom } from '../lib/room.ts';
import { raceIdAt, scheduleOf } from '../lib/schedule.ts';
import { idsOf, raceName, SPORTS, sportOf } from '../lib/sports.ts';
import { sellTicket } from '../lib/tickets.ts';
import { START_BALANCE, testDatabase } from './helpers.ts';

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
    assert.deepEqual(bets.map((bet) => bet.status).sort(), ['LOST', 'WON', 'WON']);
    assert.equal(await balance(), START_BALANCE - 2500 + bets.reduce((sum, bet) => sum + (bet.paid ?? 0), 0));

    // Paused, it stops on its own without touching the others.
    await setPaused(db, admin, now, sport, true);
    assert.equal(await raceIdAt(db, sport, times.endsAt + 1), null);
    assert.notEqual(await raceIdAt(db, 'dogs', times.endsAt + 1), null);
  });
}
