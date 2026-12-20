import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSession, createUser, getUser, sessionUserId, verifyUser } from '../lib/accounts.ts';
import {
  adjustBalance, AdminError, getPlayer, listAllBets, listPlayers, newPassword, overview, raceBook, readLog, saveAnimal,
  setBlocked, setHouse, setPaused, setRole, setRules, voidBet, voidRace,
} from '../lib/admin.ts';
import { BetError, getRace, listBets, settleBets } from '../lib/betting.ts';
import { newAnimal } from '../lib/racing.ts';
import { buildRoom } from '../lib/room.ts';
import { placeBet, testDatabase } from './helpers.ts';
import { lastFinished, nextRules, raceIdAt, scheduleOf } from '../lib/schedule.ts';

const RACE = 20_000_000;
const win = (first: number) => ({ type: 'WIN', first, second: null }) as const;

async function setup() {
  const db = await testDatabase();
  const times = await scheduleOf(db, RACE);
  const now = times.opensAt + 1000;
  const id = (await createUser(db, 'Player', 'correct horse', now))!;
  const admin = { id: (await createUser(db, 'Boss', 'correct horse', now))!, name: 'Boss' };
  return { db, times, now, id, admin, balance: async () => (await getUser(db, id))!.balance };
}

test('the schedule runs in order and lines up with race ids', async () => {
  const { db, times: s } = await setup();
  assert.ok(s.opensAt < s.closesAt && s.closesAt < s.startsAt && s.startsAt < s.settlesAt && s.settlesAt < s.endsAt);
  assert.equal(await raceIdAt(db, 'dogs', s.opensAt), RACE);
  assert.equal(await raceIdAt(db, 'dogs', s.endsAt), RACE + 1);
  assert.equal(await lastFinished(db, 'dogs', s.settlesAt - 1), RACE - 1);
  assert.equal(await lastFinished(db, 'dogs', s.settlesAt), RACE);
});

test('new timings start with the next race and leave earlier races alone', async () => {
  const { db, times, now, admin } = await setup();
  const before = [await getRace(db, RACE - 5), await getRace(db, RACE)];
  const margins = { win: 30, place: 30, show: 30, quinella: 30, exacta: 30, trifecta: 30 };
  await setRules(db, admin, now, 'dogs', { betting: 30_000, results: 20_000, margins });
  await setRules(db, admin, now + 1, 'dogs', { betting: 120_000, results: 10_000, margins }); // a second thought
  assert.deepEqual(await scheduleOf(db, RACE), times);
  assert.deepEqual([await getRace(db, RACE - 5), await getRace(db, RACE)], before);
  const next = await scheduleOf(db, RACE + 1);
  assert.equal(next.opensAt, times.endsAt);
  assert.equal(next.closesAt - next.opensAt, 120_000);
  assert.equal(next.endsAt - next.settlesAt, 10_000);
  for (const at of [next.opensAt, next.endsAt - 1]) assert.equal(await raceIdAt(db, 'dogs', at), RACE + 1);
  assert.equal(await raceIdAt(db, 'dogs', next.endsAt), RACE + 2);
  const race = await getRace(db, RACE + 1);
  const favourite = race.runners.reduce((a, b) => (a.chance > b.chance ? a : b));
  assert.ok((favourite.chance * favourite.win) / 100 <= 1 / 1.3);
  await assert.rejects(() => setRules(db, admin, now, 'dogs', { betting: 1000, results: 10_000, margins }), AdminError);
  await assert.rejects(() => setRules(db, admin, now, 'dogs', { betting: NaN, results: 10_000, margins }), AdminError);
});

test('pausing lets the current race finish, and no race number is used twice', async () => {
  const { db, times, now, admin, id } = await setup();
  await placeBet(db, id, RACE, win(1), 1000, now);
  await setPaused(db, admin, now, 'dogs', true);
  assert.equal(await raceIdAt(db, 'dogs', times.endsAt - 1), RACE);
  assert.equal(await raceIdAt(db, 'dogs', times.endsAt), null);
  assert.equal(await buildRoom(db, 'dogs', null, times.endsAt + 5000), null);
  assert.equal(await lastFinished(db, 'dogs', times.endsAt + 5000), RACE);
  assert.equal((await scheduleOf(db, RACE + 1)).settlesAt, Infinity);
  await settleBets(db, times.endsAt + 5000);
  assert.notEqual((await listBets(db, id))[0].status, 'OPEN');

  const later = times.endsAt + 7_654_321;
  await setPaused(db, admin, later, 'dogs', false);
  assert.equal(await raceIdAt(db, 'dogs', later), RACE + 1);
  assert.equal((await scheduleOf(db, RACE + 1)).opensAt, later);
  // Changing your mind before the pause begins changes nothing.
  await setPaused(db, admin, later + 10, 'dogs', true);
  await setPaused(db, admin, later + 20, 'dogs', false);
  assert.equal(await raceIdAt(db, 'dogs', (await scheduleOf(db, RACE + 1)).endsAt), RACE + 2);
});

test('a void race returns every stake, takes no more bets and shows no result', async () => {
  const { db, times, now, admin, id, balance } = await setup();
  const start = await balance();
  await placeBet(db, id, RACE, win(1), 1000, now);
  await placeBet(db, id, RACE, win(2), 2000, now);
  await voidRace(db, admin, times.startsAt, RACE);
  assert.equal(await balance(), start);
  assert.ok((await listBets(db, id)).every((bet) => bet.status === 'VOID' && bet.paid === bet.stake));
  await assert.rejects(() => placeBet(db, id, RACE, win(1), 1000, now), BetError);
  await settleBets(db, times.endsAt);
  assert.equal(await balance(), start);
  const room = (await buildRoom(db, 'dogs', null, times.settlesAt))!;
  assert.ok(room.void && room.result === null);
  await assert.rejects(() => voidRace(db, admin, times.startsAt, RACE), /already void/);
  await assert.rejects(() => voidRace(db, admin, times.settlesAt, RACE), AdminError);
  await assert.rejects(() => voidRace(db, admin, now, RACE + 1), AdminError);
});

test('one bet can be refunded, but not once it has been paid', async () => {
  const { db, times, now, admin, id, balance } = await setup();
  const start = await balance();
  await placeBet(db, id, RACE, win(1), 1000, now);
  await voidBet(db, admin, now, (await listBets(db, id))[0].id);
  assert.equal(await balance(), start);
  await placeBet(db, id, RACE, win(1), 1000, now);
  const [bet] = await listBets(db, id);
  await assert.rejects(() => voidBet(db, admin, times.settlesAt, bet.id), AdminError);
});

test('switches, limits and starting balance take effect at once', async () => {
  const { db, now, admin, id } = await setup();
  await setHouse(db, admin, now, { betting: false });
  await assert.rejects(() => placeBet(db, id, RACE, win(1), 1000, now), /switched off/);
  await setHouse(db, admin, now, { betting: true, minStake: 2000, maxStake: 3000, startBalance: 777, cbe: '10002000300' });
  assert.match((await readLog(db, 1))[0].action, /smallest stake to 20\.00, largest stake to 30\.00/);
  for (const bad of [{ minStake: 5000 }, { minStake: 0 }, { maxStake: NaN }, { telebirr: '09-pay-me' }, { startBalance: -1 }, {}]) {
    await assert.rejects(() => setHouse(db, admin, now, bad), AdminError);
  }
  await assert.rejects(() => placeBet(db, id, RACE, win(1), 1999, now), BetError);
  await assert.rejects(() => placeBet(db, id, RACE, win(1), 3001, now), BetError);
  await placeBet(db, id, RACE, win(1), 2000, now);
  const other = (await createUser(db, 'Later', 'correct horse', now))!;
  assert.equal((await getUser(db, other))!.balance, 777);
});

test('dogs can be added, renamed and rested without touching the race on now', async () => {
  const { db, now, admin } = await setup();
  const before = await getRace(db, RACE);
  await saveAnimal(db, admin, now, 'dogs', null, newAnimal('dogs', 'Brand New'));
  await saveAnimal(db, admin, now, 'dogs', 'Copper Lane', { ...newAnimal('dogs', 'Copper Road'), speed: 100 });
  assert.deepEqual(await getRace(db, RACE), before);
  assert.equal((await nextRules(db, 'dogs')).rules.animals.length, 37);
  await assert.rejects(() => saveAnimal(db, admin, now, 'dogs', null, newAnimal('dogs', 'brand new')), /already/);
  await assert.rejects(() => saveAnimal(db, admin, now, 'dogs', 'Copper Lane', newAnimal('dogs', 'X Y')), /no longer/);
  await assert.rejects(() => saveAnimal(db, admin, now, 'dogs', null, newAnimal('dogs', '<b>')), AdminError);
  await assert.rejects(() => saveAnimal(db, admin, now, 'dogs', null, { ...newAnimal('dogs', 'Too Fast'), speed: 101 }), AdminError);
  const { animals: dogs } = (await nextRules(db, 'dogs')).rules;
  for (const dog of dogs.slice(6)) await saveAnimal(db, admin, now, 'dogs', dog.name, { ...dog, active: false });
  await assert.rejects(() => saveAnimal(db, admin, now, 'dogs', dogs[0].name, { ...dogs[0], active: false }), /At least 6/);
  const racing = new Set(dogs.slice(0, 6).map((dog) => dog.name));
  for (let i = 1; i < 40; i++) assert.deepEqual(new Set((await getRace(db, RACE + i)).runners.map((r) => r.name)), racing);
});

test('players can be paid, blocked, promoted and given a new password', async () => {
  const { db, now, admin, id, balance } = await setup();
  const start = await balance();
  await adjustBalance(db, admin, now, id, 5000, 'prize');
  await adjustBalance(db, admin, now, id, -2000, '');
  assert.equal(await balance(), start + 3000);
  await assert.rejects(() => adjustBalance(db, admin, now, id, -start * 2, ''), AdminError);
  await assert.rejects(() => adjustBalance(db, admin, now, 999, 100, ''), AdminError);

  const token = await createSession(db, id, now);
  await setBlocked(db, admin, now, id, true);
  assert.equal(await sessionUserId(db, token, now), null);
  assert.equal(await getUser(db, id), null);
  assert.deepEqual(await verifyUser(db, 'Player', 'correct horse', now), { error: 'blocked' });
  await setBlocked(db, admin, now, id, false);
  const password = await newPassword(db, admin, now, id);
  assert.deepEqual(await verifyUser(db, 'Player', 'correct horse', now), { error: 'wrong' });
  assert.deepEqual(await verifyUser(db, 'Player', password, now), { id });
  await setRole(db, admin, now, id, 'admin');
  assert.equal((await getUser(db, id))!.role, 'admin');
  for (const own of [() => setBlocked(db, admin, now, admin.id, true), () => setRole(db, admin, now, admin.id, 'player')]) {
    await assert.rejects(own, AdminError);
  }
  const log = await readLog(db, 1);
  assert.match(log.at(-1)!.action, /Gave 50\.00 credits to Player\. Reason: prize/);
  assert.ok(!JSON.stringify(log).includes(password));
});

test('the figures add up, and the race book does not give the result away', async () => {
  const { db, times, now, admin, id } = await setup();
  const { seed, result: { order } } = await getRace(db, RACE);
  await placeBet(db, id, RACE, win(order[0]), 1000, now);
  await placeBet(db, id, RACE, win(order[1]), 3000, now);
  const book = (await raceBook(db, 'dogs', now))!;
  assert.equal(book.staked, 4000);
  assert.equal(book.runners[order[1] - 1].bets[0].staked, 3000);
  const sent = JSON.stringify(book);
  assert.ok(!sent.includes(seed) && !/order|result|chance/.test(sent));
  assert.equal((await overview(db, now)).open.staked, 4000);
  const done = await overview(db, times.settlesAt);
  const paid = (await listAllBets(db, times.settlesAt, { status: 'WON' }, 1))[0].paid;
  assert.deepEqual(done.all, { bets: 2, staked: 4000, paid });
  assert.equal(done.open.bets, 0);
  assert.equal((await getPlayer(db, times.settlesAt, id))!.money.paid, paid);
  assert.deepEqual((await listPlayers(db, now, 'PLAY', 1)).map((p) => p.name), ['Player']);
  assert.equal((await listPlayers(db, now, '%', 1)).length, 0);
  assert.equal((await listAllBets(db, now, { userId: admin.id }, 1)).length, 0);
});
