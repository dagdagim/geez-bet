import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSession, createUser, deleteSession, getUser, sessionUserId, verifyUser } from '../lib/accounts.ts';
import { BetError, getRace, keepRace, listBets, settleBets } from '../lib/betting.ts';
import { parseStake } from '../lib/format.ts';
import { DEFAULT_RULES, raceLength, scheduleFrom } from '../lib/racing.ts';
import { buildRoom } from '../lib/room.ts';
import { placeBet, START_BALANCE, testDatabase } from './helpers.ts';

const RACE = 20_000_000;
const times = scheduleFrom('dogs', RACE * raceLength('dogs', DEFAULT_RULES.dogs), DEFAULT_RULES.dogs);
const open = times.opensAt + 1000;

async function setup() {
  const db = await testDatabase();
  const id = (await createUser(db, 'Tester', 'correct horse', open))!;
  return { db, id, race: await getRace(db, RACE), balance: async () => (await getUser(db, id))!.balance };
}

test('a winning bet is paid once, and only after the race', async () => {
  const { db, id, race, balance } = await setup();
  const winner = race.result.order[0];
  await placeBet(db, id, RACE, { type: 'WIN', first: winner, second: null }, 1000, open);
  assert.equal(await balance(), START_BALANCE - 1000);
  await settleBets(db, times.settlesAt - 1, id);
  assert.equal(await balance(), START_BALANCE - 1000);
  await settleBets(db, times.settlesAt, id);
  await settleBets(db, times.settlesAt + 5000, id);
  assert.equal(await balance(), START_BALANCE - 1000 + race.runners[winner - 1].win * 10);
  assert.equal((await listBets(db, id))[0].status, 'WON');
});

test('a losing bet pays nothing', async () => {
  const { db, id, race, balance } = await setup();
  await placeBet(db, id, RACE, { type: 'PLACE', first: race.result.order[2], second: null }, 2500, open);
  await settleBets(db, times.endsAt, id);
  assert.equal(await balance(), START_BALANCE - 2500);
  assert.equal((await listBets(db, id))[0].status, 'LOST');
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
  for (const attempt of refused) await assert.rejects(attempt, BetError);
  await placeBet(db, id, RACE, win, 50_000, open);
  await placeBet(db, id, RACE, win, 50_000, open);
  await assert.rejects(() => placeBet(db, id, RACE, win, 100, open), /enough credits/);
  assert.equal(await balance(), 0);
  assert.equal((await listBets(db, id)).length, 2);
});

test('accounts, sessions and sign-in lockout', async () => {
  const { db, id } = await setup();
  assert.equal(await createUser(db, 'tester', 'another password', open), null);
  assert.deepEqual(await verifyUser(db, 'TESTER', 'correct horse', open), { id });
  const token = await createSession(db, id, open);
  assert.equal(await sessionUserId(db, token, open), id);
  assert.equal(await sessionUserId(db, token, open + 31 * 86_400_000), null);
  await deleteSession(db, token);
  assert.equal(await sessionUserId(db, token, open), null);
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
  const before = (await buildRoom(db, 'dogs', { id, balance: 0 }, times.startsAt - 1))!;
  assert.equal(before.result, null);
  const sent = JSON.stringify(before);
  assert.ok(!sent.includes(race.seed) && !sent.includes('chance'));
  assert.deepEqual((await buildRoom(db, 'dogs', null, times.startsAt))!.result, race.result);
});

test('races and rules kept before there were quinellas still work', async () => {
  const { db, id, race } = await setup();
  const { quinella, ...old } = race;
  await keepRace(db, old as typeof race);
  await db.run('UPDATE programmes SET card = $1', JSON.stringify({ margins: { win: 10, place: 6, exacta: 18 }, dogs: DEFAULT_RULES.dogs.animals }));
  assert.deepEqual((await getRace(db, RACE)).quinella, quinella);
  assert.equal((await getRace(db, RACE + 1)).quinella.length, 15);
  await placeBet(db, id, RACE, { type: 'QUINELLA', first: 2, second: 5 }, 1000, open);
  assert.equal((await listBets(db, id))[0].odds, quinella.find((q) => q.first === 2 && q.second === 5)!.odds);
});
