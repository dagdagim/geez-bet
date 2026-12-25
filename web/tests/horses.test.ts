import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUser, getUser } from '../lib/accounts.ts';
import { AdminError, overview, raceBook, saveAnimal, setAccess, setPaused, setRules } from '../lib/admin.ts';
import { accessTo, askFor, countRequests, rightsOf } from '../lib/game-access.ts';
import { BetError, getRace, listBets, settleBets } from '../lib/betting.ts';
import { openDatabase } from '../lib/db.ts';
import { DEFAULT_RULES, FASTER, newAnimal } from '../lib/racing.ts';
import { buildRoom } from '../lib/room.ts';
import { lastFinished, nextRules, raceIdAt, scheduleOf } from '../lib/schedule.ts';
import { idsOf, SPORTS, sportOf, type Selection } from '../lib/sports.ts';
import { sellTicket } from '../lib/tickets.ts';
import { liteSource, START_BALANCE, testDatabase } from './helpers.ts';

async function setup() {
  const db = await testDatabase();
  const id = (await raceIdAt(db, 'horses', Date.now()))!;
  const times = await scheduleOf(db, id);
  const now = times.opensAt + 1000;
  const shop = (await createUser(db, 'Shop', 'correct horse', now))!;
  const admin = { id: (await createUser(db, 'Boss', 'correct horse', now))!, name: 'Boss' };
  await askFor(db, shop, ['horses'], now);
  await setAccess(db, admin, now, shop, 'horses', true, true);
  return { db, id, times, now, shop, admin, race: await getRace(db, id), balance: async () => (await getUser(db, shop))!.balance };
}

test('every kind of horse bet is sold, kept in order and paid', async () => {
  const { db, id, times, now, shop, race, balance } = await setup();
  assert.equal(sportOf(id), 'horses');
  const [a, b, c, d] = race.result.order;
  const won: Selection[] = [
    { type: 'WIN', first: a, second: null },
    { type: 'PLACE', first: b, second: null },
    { type: 'SHOW', first: c, second: null },
    { type: 'QUINELLA', first: Math.min(a, b), second: Math.max(a, b) },
    { type: 'EXACTA', first: a, second: b },
    { type: 'TRIFECTA', first: a, second: b, third: c },
  ];
  const lost: Selection[] = [
    { type: 'SHOW', first: d, second: null },
    { type: 'TRIFECTA', first: a, second: c, third: b },
  ];
  await sellTicket(db, shop, id, [...won, ...lost].map((bet) => ({ ...bet, stake: 1000 })), now);
  assert.equal(await balance(), START_BALANCE - 8000);

  const book = (await raceBook(db, 'horses', now))!;
  assert.equal(book.staked, 8000);
  assert.equal(book.runners[c - 1].bets.find((bet) => bet.type === 'SHOW')!.staked, 1000);
  assert.equal(book.exotic.find((bet) => bet.type === 'TRIFECTA')!.staked, 2000);

  await settleBets(db, times.settlesAt - 1);
  assert.equal(await balance(), START_BALANCE - 8000);
  await settleBets(db, times.settlesAt);
  await settleBets(db, times.settlesAt + 1);
  const bets = await listBets(db, shop);
  assert.deepEqual(bets.map((bet) => bet.status).sort(), [...won.map(() => 'WON'), ...lost.map(() => 'LOST')].sort());
  const trifecta = bets.find((bet) => bet.type === 'TRIFECTA' && bet.status === 'WON')!;
  assert.ok('names' in trifecta);
  assert.deepEqual(trifecta.names, [a, b, c].map((n) => race.runners[n - 1].name));
  assert.equal(trifecta.paid, trifecta.odds * 10);
  assert.equal(await balance(), START_BALANCE - 8000 + bets.reduce((sum, bet) => sum + (bet.paid ?? 0), 0));
  assert.equal((await overview(db, times.settlesAt)).open.bets, 0);
});

test('horse bets that cannot be right are refused', async () => {
  const { db, id, times, now, shop, balance } = await setup();
  const bad: Selection[] = [
    { type: 'WIN', first: 9, second: null },
    { type: 'TRIFECTA', first: 1, second: 2 },
    { type: 'TRIFECTA', first: 1, second: 2, third: 1 },
    { type: 'EXACTA', first: 1, second: 2, third: 3 },
  ];
  for (const bet of bad) await assert.rejects(() => sellTicket(db, shop, id, [{ ...bet, stake: 1000 }], now), BetError);
  const win = { type: 'WIN', first: 8, second: null, stake: 1000 } as const;
  await assert.rejects(() => sellTicket(db, shop, id, [win], times.closesAt), BetError);
  const dogs = (await raceIdAt(db, 'dogs', now))!;
  const dogsOpen = (await scheduleOf(db, dogs)).opensAt + 1;
  // Dogs have no trap 8, no show and no trifecta.
  for (const bet of [win, { ...win, type: 'SHOW', first: 1 }, { ...win, type: 'TRIFECTA', first: 1, second: 2, third: 3 }] as const) {
    await assert.rejects(() => sellTicket(db, shop, dogs, [bet], dogsOpen), BetError);
  }
  assert.equal(await balance(), START_BALANCE);
});

test('dogs and horses are run apart from each other', async () => {
  const { db, id, times, now, admin } = await setup();
  await setPaused(db, admin, now, 'horses', true);
  assert.equal(await raceIdAt(db, 'horses', times.endsAt), null);
  assert.equal(await buildRoom(db, 'horses', null, times.endsAt + 1), null);
  assert.equal(await lastFinished(db, 'horses', times.endsAt + 1), id);
  assert.equal((await buildRoom(db, 'dogs', null, times.endsAt + 1))!.sport, 'dogs');
  await setPaused(db, admin, times.endsAt + 5000, 'horses', false);
  assert.equal(await raceIdAt(db, 'horses', times.endsAt + 5000), id + 1);

  const dogs = (await nextRules(db, 'dogs')).rules;
  await saveAnimal(db, admin, now, 'horses', null, newAnimal('horses', 'Brand New'));
  assert.equal((await nextRules(db, 'horses')).rules.animals.length, 41);
  assert.deepEqual((await nextRules(db, 'dogs')).rules, dogs);
});

test('a horse race keeps its result to itself until the off', async () => {
  const { db, times, race } = await setup();
  const before = (await buildRoom(db, 'horses', null, times.startsAt - 1))!;
  assert.equal(before.result, null);
  assert.equal(before.trifecta!.length, 120);
  const sent = JSON.stringify(before);
  assert.ok(!sent.includes(race.seed) && !sent.includes('chance'));
  assert.deepEqual((await buildRoom(db, 'horses', null, times.startsAt))!.result, race.result);
});

test('a place sells horse races only once the admin has approved it, and Keno is asked for apart', async () => {
  const { db, id, now, admin, shop } = await setup();
  const other = (await createUser(db, 'Other_Shop', 'correct horse', now))!;
  const sell = () => sellTicket(db, other, id, [{ type: 'WIN', first: 1, second: null, stake: 1000 }], now);
  await assert.rejects(sell, /not approved your place for horse racing/);
  assert.deepEqual(await askFor(db, other, ['horses', 'keno', 'dogs', 'horses'], now), ['horses', 'keno']);
  await assert.rejects(() => askFor(db, other, ['horses'], now), BetError);
  assert.equal(await countRequests(db), 2);
  await setAccess(db, admin, now, other, 'horses', true, true);
  assert.deepEqual(await rightsOf(db, other), { horses: 'ALLOWED', keno: 'ASKED', spin: 'NONE', bingo: 'NONE', motorbikes: 'NONE', cars: 'NONE' });
  await sell();
  await setAccess(db, admin, now, other, 'keno', false, true);
  assert.equal(await accessTo(db, other, 'keno'), 'REFUSED');
  await setAccess(db, admin, now, other, 'horses', false);
  await assert.rejects(sell, BetError);
  // Dog races need nobody's leave, and the first place is still approved.
  const dogs = (await raceIdAt(db, 'dogs', now))!;
  await sellTicket(db, other, dogs, [{ type: 'WIN', first: 1, second: null, stake: 1000 }], (await scheduleOf(db, dogs)).opensAt + 1);
  assert.equal(await accessTo(db, shop, 'horses'), 'ALLOWED');
});

test('a site that ran eight horses goes to six from the next race, and dogs get four minutes of betting', async () => {
  const source = await liteSource();
  const db = await openDatabase(source);
  // As the site was before: no field in the rules, and a minute of betting on dogs.
  await db.run("UPDATE programmes SET card = (card::jsonb - 'field')::text, betting = 60000");
  await db.run('DROP TABLE credit_log'); // made by later steps, which run again
  await db.run('ALTER TABLE deposits DROP COLUMN rate, DROP COLUMN account_id, DROP COLUMN added_by');
  await db.run('DROP TABLE pay_accounts');
  await db.run('DELETE FROM steps WHERE id >= 7');
  const id = (await raceIdAt(db, 'horses', Date.now()))!;
  assert.equal((await getRace(db, id)).runners.length, 8);

  const upgraded = await openDatabase(source);
  assert.equal((await getRace(upgraded, id)).runners.length, 8);
  assert.equal((await getRace(upgraded, id + 1)).runners.length, 6);
  assert.equal((await nextRules(upgraded, 'horses')).rules.field, 6);
  assert.equal((await nextRules(upgraded, 'dogs')).rules.betting, 240_000);
  assert.equal((await nextRules(upgraded, 'horses')).rules.betting, 60_000);
  const horses = await upgraded.all('SELECT first_id FROM programmes WHERE first_id BETWEEN $1 AND $2', ...idsOf('horses'));
  assert.equal(horses.length, 2);
  await upgraded.close();
});

test('dogs and horses run faster from the next race, and the admin sets their pace', async () => {
  const source = await liteSource();
  const db = await openDatabase(source);
  // As the site was before: no pace in the rules.
  await db.run("UPDATE programmes SET card = (card::jsonb - 'pace')::text");
  await db.run('DELETE FROM steps WHERE id >= 17'); // the pace and every step after it
  const now = Date.now();
  const ids = { dogs: (await raceIdAt(db, 'dogs', now))!, horses: (await raceIdAt(db, 'horses', now))! };
  const before = await scheduleOf(db, ids.horses);

  const upgraded = await openDatabase(source);
  for (const sport of ['dogs', 'horses'] as const) {
    const room = (await buildRoom(upgraded, sport, null, now))!;
    assert.equal(room.id, ids[sport]);
    assert.equal(room.pace, 100); // the race on now is left alone
    assert.equal((await nextRules(upgraded, sport)).rules.pace, FASTER);
  }
  // Only how fast they look: the race takes as long, so the times are the same.
  assert.deepEqual(await scheduleOf(upgraded, ids.horses), before);
  assert.equal((await scheduleOf(upgraded, ids.horses + 1)).opensAt, before.endsAt);
  assert.equal((await nextRules(upgraded, 'motorbikes')).rules.pace, undefined);

  const admin = { id: (await createUser(upgraded, 'Boss', 'correct horse', now))!, name: 'Boss' };
  const { betting, results, margins } = DEFAULT_RULES.horses;
  await setRules(upgraded, admin, now, 'horses', { betting, results, margins, pace: 130 });
  assert.equal((await nextRules(upgraded, 'horses')).rules.pace, 130);
  await setRules(upgraded, admin, now, 'horses', { betting, results, margins }); // a form without it keeps it
  assert.equal((await nextRules(upgraded, 'horses')).rules.pace, 130);
  for (const pace of [59, 161, 102.5, NaN]) {
    await assert.rejects(() => setRules(upgraded, admin, now, 'horses', { betting, results, margins, pace }), AdminError);
  }
  const motor = DEFAULT_RULES.cars;
  await assert.rejects(
    () => setRules(upgraded, admin, now, 'cars', { betting: motor.betting, results: motor.results, margins: motor.margins, pace: 120 }),
    /Only dogs and horses/,
  );
  assert.equal(SPORTS.horses.seconds, 20); // races last as long as before
  await upgraded.close();
});
