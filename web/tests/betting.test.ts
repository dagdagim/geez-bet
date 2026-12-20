import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSession, createUser, deleteSession, getUser, sessionUserId, verifyUser } from '../lib/accounts.ts';
import { BetError, canTopUp, getRace, listBets, placeBet, settleBets, START_BALANCE, topUp } from '../lib/betting.ts';
import { openDatabase } from '../lib/db.ts';
import { parseStake } from '../lib/format.ts';
import { scheduleOf } from '../lib/racing.ts';
import { buildRoom } from '../lib/room.ts';

const RACE = 20_000_000;
const times = scheduleOf(RACE);
const open = times.opensAt + 1000;

async function setup() {
  const db = openDatabase(':memory:');
  const id = (await createUser(db, 'Tester', 'correct horse', open))!;
  return { db, id, race: getRace(db, RACE), balance: () => getUser(db, id)!.balance };
}

test('a winning bet is paid once, and only after the race', async () => {
  const { db, id, race, balance } = await setup();
  const winner = race.result.order[0];
  placeBet(db, id, RACE, { type: 'WIN', first: winner, second: null }, 1000, open);
  assert.equal(balance(), START_BALANCE - 1000);
  settleBets(db, id, times.settlesAt - 1);
  assert.equal(balance(), START_BALANCE - 1000);
  settleBets(db, id, times.settlesAt);
  settleBets(db, id, times.settlesAt + 5000);
  assert.equal(balance(), START_BALANCE - 1000 + race.runners[winner - 1].win * 10);
  assert.equal(listBets(db, id)[0].status, 'WON');
});

test('a losing bet pays nothing', async () => {
  const { db, id, race, balance } = await setup();
  placeBet(db, id, RACE, { type: 'PLACE', first: race.result.order[2], second: null }, 2500, open);
  settleBets(db, id, times.endsAt);
  assert.equal(balance(), START_BALANCE - 2500);
  assert.equal(listBets(db, id)[0].status, 'LOST');
});

test('bad bets are refused and cost nothing', async () => {
  const { db, id, balance } = await setup();
  const win = { type: 'WIN', first: 1, second: null } as const;
  const refused = [
    () => placeBet(db, id, RACE, win, 1000, times.closesAt),
    () => placeBet(db, id, RACE - 1, win, 1000, open),
    () => placeBet(db, id, RACE + 1, win, 1000, open),
    () => placeBet(db, id, NaN, win, 1000, open),
    () => placeBet(db, id, RACE, win, 0, open),
    () => placeBet(db, id, RACE, win, -500, open),
    () => placeBet(db, id, RACE, win, 50_001, open),
    () => placeBet(db, id, RACE, win, 150.5, open),
    () => placeBet(db, id, RACE, { type: 'WIN', first: 9, second: null }, 1000, open),
    () => placeBet(db, id, RACE, { type: 'EXACTA', first: 2, second: 2 }, 1000, open),
  ];
  for (const attempt of refused) assert.throws(attempt, BetError);
  placeBet(db, id, RACE, win, 50_000, open);
  placeBet(db, id, RACE, win, 50_000, open);
  assert.throws(() => placeBet(db, id, RACE, win, 100, open), /enough credits/);
  assert.equal(balance(), 0);
  assert.equal(listBets(db, id).length, 2);
});

test('top up only works when nearly out with no open bets', async () => {
  const { db, id, race, balance } = await setup();
  topUp(db, id);
  assert.equal(balance(), START_BALANCE);
  const loser = { type: 'WIN', first: race.result.order[5], second: null } as const;
  placeBet(db, id, RACE, loser, 50_000, open);
  placeBet(db, id, RACE, loser, 50_000, open);
  assert.equal(canTopUp(db, id), false);
  settleBets(db, id, times.settlesAt);
  topUp(db, id);
  assert.equal(balance(), START_BALANCE);
});

test('accounts, sessions and sign-in lockout', async () => {
  const { db, id } = await setup();
  assert.equal(await createUser(db, 'tester', 'another password', open), null);
  assert.deepEqual(await verifyUser(db, 'TESTER', 'correct horse', open), { id });
  const token = createSession(db, id, open);
  assert.equal(sessionUserId(db, token, open), id);
  assert.equal(sessionUserId(db, token, open + 31 * 86_400_000), null);
  deleteSession(db, token);
  assert.equal(sessionUserId(db, token, open), null);
  for (let i = 0; i < 8; i++) assert.deepEqual(await verifyUser(db, 'Tester', 'wrong', open), { error: 'wrong' });
  assert.deepEqual(await verifyUser(db, 'Tester', 'correct horse', open), { error: 'locked' });
  assert.deepEqual(await verifyUser(db, 'Tester', 'correct horse', open + 11 * 60_000), { id });
});

test('stakes are read as exact cents', () => {
  assert.equal(parseStake('10'), 1000);
  assert.equal(parseStake(' 2.5 '), 250);
  assert.equal(parseStake('19.99'), 1999);
  for (const bad of ['', '-5', '1e3', '1.234', 'abc', '0x10']) assert.equal(parseStake(bad), null);
});

test('the result stays hidden until the race starts', async () => {
  const { db, id, race } = await setup();
  const before = buildRoom(db, { id, balance: 0 }, times.startsAt - 1);
  assert.equal(before.result, null);
  const sent = JSON.stringify(before);
  assert.ok(!sent.includes(race.seed) && !sent.includes('chance'));
  assert.deepEqual(buildRoom(db, null, times.startsAt).result, race.result);
});
