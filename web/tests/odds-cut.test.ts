import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setOdds } from '../lib/admin.ts';
import { createUser } from '../lib/accounts.ts';
import { BetError, getRace, listBets, OddsMoved, settleBets } from '../lib/betting.ts';
import {
  both, cutRace, DEFAULT_ODDS_RULES, lowered, offerRace, raceLosses, runnerCut, shopCut, shopNet, spinLosses,
} from '../lib/odds-cut.ts';
import { oddsFor } from '../lib/payout.ts';
import { buildRoom } from '../lib/room.ts';
import { raceIdAt, scheduleOf } from '../lib/schedule.ts';
import { sellTicket } from '../lib/tickets.ts';
import { placeBet, testDatabase } from './helpers.ts';

const RULES = { on: true, runnerLoss: 10_000, runnerCut: 50, shopLoss: 10_000, shopCut: 20 };

test('a cut starts at the loss set, grows with it, and stops at the most', () => {
  assert.equal(runnerCut(10_000, RULES), 0);
  assert.equal(runnerCut(20_000, RULES), 25);
  assert.equal(runnerCut(30_000, RULES), 50);
  assert.equal(runnerCut(90_000, RULES), 50);
  assert.equal(runnerCut(90_000, { ...RULES, on: false }), 0);
  assert.equal(shopCut(-10_000, RULES), 0);
  assert.equal(shopCut(-10_001, RULES), 20);
  assert.equal(shopCut(50_000, RULES), 0);
  assert.equal(both(50, 20), 60);
  assert.equal(both(0, 0), 0);
  // A cut comes off the winnings above the stake, never the stake: 5.00 cut by half pays 3.00.
  assert.equal(lowered(500, 50), 300);
  assert.equal(lowered(500, 0), 500);
  assert.equal(lowered(120, 90), 102);
  assert.equal(lowered(101, 50), 101);
  assert.equal(lowered(102, 90), 101);
  assert.ok(DEFAULT_ODDS_RULES.on);
});

test('what the house would lose counts every stake, and each bet on the runners it needs to win', () => {
  const losses = raceLosses([1, 2, 3], [
    { type: 'WIN', first: 1, second: null, stake: 1000, odds: 400 },
    { type: 'QUINELLA', first: 1, second: 2, stake: 1000, odds: 1000 },
    { type: 'EXACTA', first: 3, second: 1, stake: 1000, odds: 2000 },
  ]);
  assert.deepEqual([...losses.entries()], [[1, 4000 + 10_000 - 3000], [2, 10_000 - 3000], [3, 20_000 - 3000]]);
  const spin = spinLosses([{ picks: [17], stake: 1000, odds: 3600 }, { picks: [1, 3, 17], stake: 1000, odds: 200 }]);
  assert.equal(spin[17], 36_000 + 2000 - 2000);
  assert.equal(spin[3], 2000 - 2000);
  assert.equal(spin[0], -2000);
});

test('a race keeps its odds where nothing is cut, and loses them only on the runners in the cut', () => {
  const race = {
    runners: [{ trap: 1, win: 500, place: 200 }, { trap: 2, win: 300, place: 150 }],
    quinella: [{ first: 1, second: 2, odds: 900 }], exacta: [{ first: 2, second: 1, odds: 1200 }],
  } as unknown as Parameters<typeof cutRace>[0];
  assert.deepEqual(cutRace(race, () => 0), race);
  const cut = cutRace(race, (traps) => (traps.includes(1) ? 50 : 0));
  assert.deepEqual(cut.runners.map((r) => [r.win, r.place]), [[300, 150], [300, 150]]);
  assert.equal(cut.quinella[0].odds, 500); // 1 is in it
  assert.equal(cut.exacta[0].odds, 1200); // only its winner counts, and that is 2
});

async function setup() {
  const db = await testDatabase();
  const now0 = Date.now();
  const admin = { id: (await createUser(db, 'Boss', 'correct horse', now0))!, name: 'Boss' };
  const shops = [(await createUser(db, 'Shop_One', 'correct horse', now0))!, (await createUser(db, 'Shop_Two', 'correct horse', now0))!];
  const id = (await raceIdAt(db, 'dogs', now0))!;
  const times = await scheduleOf(db, id);
  return { db, admin, shops, id, times, now: times.opensAt + 1000 };
}

test('a big bet lowers that runner’s odds for new bets only, and the odds shown are the odds sold', async () => {
  const { db, admin, shops: [one, two], id, now } = await setup();
  await setOdds(db, admin, now, { ...RULES, shopLoss: 99_999_999 });
  const race = await getRace(db, id);
  const runner = race.runners[0];
  const sold = await placeBet(db, one, id, { type: 'WIN', first: runner.trap, second: null }, 50_000, now);
  assert.equal(sold.bets[0].odds, runner.win);

  const room = (await buildRoom(db, 'dogs', { id: two, balance: 0 }, now))!;
  const shown = room.runners[0].win;
  assert.ok(shown < runner.win && shown >= 101, `${shown} should be below ${runner.win}`);
  assert.deepEqual(room.runners.slice(1).map((r) => r.win), race.runners.slice(1).map((r) => r.win));

  // Sold at the odds shown; refused if the ticket showed higher ones.
  await assert.rejects(
    () => sellTicket(db, two, id, [{ type: 'WIN', first: runner.trap, second: null, stake: 1000, seen: runner.win }], now),
    (error) => error instanceof OddsMoved && error instanceof BetError && /went down/.test(error.message),
  );
  const next = await sellTicket(db, two, id, [{ type: 'WIN', first: runner.trap, second: null, stake: 1000, seen: shown }], now);
  assert.equal(next.bets[0].odds, shown);
  // The first ticket keeps the odds printed on it, and the race itself is unchanged.
  assert.equal((await listBets(db, one))[0].odds, runner.win);
  assert.deepEqual((await getRace(db, id)).result, race.result);

  // Turned off, everyone gets the racecard's odds again.
  await setOdds(db, admin, now, { ...RULES, on: false });
  assert.equal((await buildRoom(db, 'dogs', { id: two, balance: 0 }, now))!.runners[0].win, runner.win);
  const log = await db.all("SELECT action FROM admin_log WHERE action LIKE '%odds%' OR action LIKE 'Odds%'");
  assert.deepEqual(log.length, 2); // both changes are in the Log
});

test('a shop that is down more than the loss set gets lower odds, and other shops do not', async () => {
  const { db, admin, shops: [one, two], id, times, now } = await setup();
  await setOdds(db, admin, now, { ...RULES, runnerLoss: 99_999_999 });
  const race = await getRace(db, id);
  const winner = race.result.order[0];
  await placeBet(db, one, id, { type: 'WIN', first: winner, second: null }, 50_000, now);
  await settleBets(db, times.settlesAt);
  const at = times.settlesAt;
  assert.ok((await shopNet(db, one, at)) < -10_000);
  assert.equal(await shopNet(db, two, at), 0);

  const next = await getRace(db, id + 1);
  const forOne = await offerRace(db, next, one, at);
  const forTwo = await offerRace(db, next, two, at);
  assert.deepEqual(forTwo.runners.map((r) => r.win), next.runners.map((r) => r.win));
  for (const [i, runner] of next.runners.entries()) assert.equal(forOne.runners[i].win, lowered(runner.win, 20));
  const pair = { type: 'EXACTA' as const, first: 1, second: 2 };
  assert.equal(oddsFor(forOne, pair), lowered(oddsFor(next, pair)!, 20));
});
