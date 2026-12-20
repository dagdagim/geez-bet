import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUser, getUser } from '../lib/accounts.ts';
import { AdminError, kenoBook, listAllBets, overview, setHouse, setKeno, setAccess, setRole, voidDraw } from '../lib/admin.ts';
import { BetError, getRace } from '../lib/betting.ts';
import { createDraw, getDraw } from '../lib/keno.ts';
import { accessTo, allowedFor, askFor, countRequests, waitingRequests } from '../lib/game-access.ts';
import {
  drawIdAt, drawNumber, drawSchedule, hitChance, lastDrawn, MAX_PICKS, MOST, mostKeno, payTable, returned,
} from '../lib/keno-rules.ts';
import { payout } from '../lib/payout.ts';
import { sha256 } from '../lib/racing.ts';
import { buildKeno } from '../lib/room.ts';
import { raceIdAt, scheduleOf } from '../lib/schedule.ts';
import { cancelTicket, findTicket, payTicket, sellKeno, sellTicket, tillOf } from '../lib/tickets.ts';
import { START_BALANCE, testDatabase } from './helpers.ts';

const DRAW = 10_000_000;
const times = drawSchedule(DRAW);
const NOW = times.opensAt + 1000;
const PICKS = Array.from({ length: MAX_PICKS }, (_, i) => i + 1);

async function setup() {
  const db = await testDatabase();
  const id = (await createUser(db, 'Corner_Shop', 'correct horse', NOW))!;
  const admin = { id: 99, name: 'Boss' };
  await setAccess(db, admin, NOW, id, 'keno', true);
  const draw = await getDraw(db, DRAW);
  const losers = Array.from({ length: 80 }, (_, i) => i + 1).filter((n) => !draw.numbers.includes(n));
  const sell = (picks: number[], stake = 1000, now = NOW) => sellKeno(db, id, DRAW, [{ picks, stake }], now);
  return { db, id, draw, losers, sell, admin, balance: async () => (await getUser(db, id))!.balance };
}

test('every draw is 20 different numbers, the same each time, and every number comes up as often', () => {
  const seen = new Array(81).fill(0);
  const firsts = new Array(81).fill(0);
  for (let id = 1; id <= 8000; id++) {
    const { numbers, seed, hash } = createDraw(id, 'secret', 15);
    assert.equal(new Set(numbers).size, 20);
    assert.ok(numbers.every((n) => Number.isInteger(n) && n >= 1 && n <= 80));
    assert.equal(hash, sha256(seed));
    for (const n of numbers) seen[n]++;
    firsts[numbers[0]]++;
  }
  assert.deepEqual(createDraw(7, 'secret', 15).numbers, createDraw(7, 'secret', 40).numbers);
  assert.notDeepEqual(createDraw(7, 'secret', 15).numbers, createDraw(7, 'other', 15).numbers);
  // 2,000 times each and 100 times each expected. 5 standard deviations either way.
  for (let n = 1; n <= 80; n++) {
    assert.ok(Math.abs(seen[n] - 2000) < 5 * Math.sqrt(8000 * 0.25 * 0.75), `${n} came up ${seen[n]} times`);
    assert.ok(Math.abs(firsts[n] - 100) < 50, `${n} came first ${firsts[n]} times`);
  }
});

test('the house always keeps its share, and more hits never pay less', () => {
  for (const picks of PICKS) {
    const total = Array.from({ length: picks + 1 }, (_, hits) => hitChance(picks, hits)).reduce((a, b) => a + b);
    assert.ok(Math.abs(total - 1) < 1e-9);
    for (const share of [5, 15, 25, 50]) {
      const table = payTable(share);
      assert.ok(returned(table, picks) <= 1 - share / 100 + 1e-9);
      assert.ok(table[picks].every((pays, i, row) => pays >= (row[i - 1] ?? 0) && (pays === 0 || (pays >= 100 && pays <= MOST))));
      assert.ok(table[picks][picks] > 100);
    }
    assert.ok(returned(payTable(15), picks) > 0.8);
  }
  // Real draws agree with the sums.
  const table = payTable(15);
  const draws = Array.from({ length: 20_000 }, (_, id) => createDraw(id, 'check', 15).numbers);
  for (const picks of [1, 2, 3]) {
    const paid = draws.reduce((sum, numbers) => sum + table[picks][PICKS.slice(0, picks).filter((n) => numbers.includes(n)).length], 0);
    assert.ok(Math.abs(paid / 100 / draws.length - returned(table, picks)) < 0.12);
  }
});

test('draws follow each other and have a number each', () => {
  assert.ok(times.opensAt < times.closesAt && times.closesAt < times.startsAt && times.startsAt < times.settlesAt && times.settlesAt < times.endsAt);
  assert.equal(drawIdAt(times.opensAt), DRAW);
  assert.equal(drawIdAt(times.endsAt), DRAW + 1);
  assert.equal(lastDrawn(times.settlesAt - 1), DRAW - 1);
  assert.equal(lastDrawn(times.settlesAt), DRAW);
  assert.equal(drawNumber(0), 1);
  assert.equal(drawNumber(479), 480);
  assert.equal(drawNumber(480), 1);
});

test('a ticket pays by how many numbers came up, once', async () => {
  const { db, id, draw, losers, sell, balance } = await setup();
  const all = await sell(draw.numbers.slice(0, 5));
  assert.deepEqual([all.event, all.state, all.most], [`Keno ${drawNumber(DRAW)}`, 'RUNNING', 655_000]);
  const some = await sell([...draw.numbers.slice(0, 3), ...losers.slice(0, 2)]);
  const none = await sell(losers.slice(0, 5));
  const two = await sell([...draw.numbers.slice(0, 2), ...losers.slice(0, 3)]); // too few to pay
  assert.equal(await balance(), START_BALANCE - 4000);
  assert.equal((await findTicket(db, id, all.code, times.settlesAt - 1)).state, 'RUNNING');
  await assert.rejects(() => payTicket(db, id, all.code, times.settlesAt - 1), BetError);

  const now = times.settlesAt;
  assert.equal((await findTicket(db, id, all.code, now)).due, 655_000);
  const found = await findTicket(db, id, some.code, now);
  assert.deepEqual([found.state, found.due], ['WON', 2500]);
  const [bet] = found.bets;
  assert.ok(bet.type === 'KENO' && bet.hits!.length === 3);
  for (const { code } of [none, two]) assert.equal((await findTicket(db, id, code, now)).state, 'LOST');
  assert.equal(await balance(), START_BALANCE - 4000 + 657_500);
  assert.equal((await payTicket(db, id, all.code, now)).state, 'PAID');
  await assert.rejects(() => payTicket(db, id, all.code, now), BetError);
  assert.equal(await balance(), START_BALANCE - 4000 + 657_500);
  assert.deepEqual(await tillOf(db, id, 0), { tickets: 4, taken: 4000, paid: 655_000, waiting: 2500 });
  assert.deepEqual((await kenoBook(db, now)).all, { bets: 4, staked: 4000, paid: 657_500 });
  assert.equal((await listAllBets(db, now, {}, 1)).length, 4);
});

test('races and Keno share one balance and one set of figures', async () => {
  const { db, id, draw, sell, balance } = await setup();
  const raceId = (await raceIdAt(db, 'dogs', NOW))!;
  const race = await getRace(db, raceId);
  const schedule = await scheduleOf(db, raceId);
  const { code } = await sellTicket(db, id, raceId, [{ type: 'WIN', first: race.result.order[0], second: null, stake: 1000 }], schedule.opensAt);
  await sell([draw.numbers[0]]);
  const after = Math.max(schedule.settlesAt, times.settlesAt);
  const won = payout(1000, race.runners[race.result.order[0] - 1].win);
  assert.equal((await findTicket(db, id, code, after)).due, won);
  assert.equal(await balance(), START_BALANCE - 2000 + won + 3400);
  assert.deepEqual((await overview(db, after)).all, { bets: 2, staked: 2000, paid: won + 3400 });
  assert.equal((await kenoBook(db, after)).all.bets, 1);
});

test('a place sells Keno only after it has asked and an admin has approved it', async () => {
  const { db, admin, draw } = await setup();
  const id = (await createUser(db, 'New_Shop', 'correct horse', NOW))!;
  const sell = () => sellKeno(db, id, DRAW, [{ picks: [draw.numbers[0]], stake: 1000 }], NOW);
  const refused = () => assert.rejects(sell, /not approved your place/);
  assert.equal(await accessTo(db, id, 'keno'), 'NONE');
  await refused();
  await askFor(db, id, ['keno'], NOW);
  await assert.rejects(() => askFor(db, id, ['keno'], NOW), BetError);
  await refused();
  assert.deepEqual((await waitingRequests(db)).map((place) => place.name), ['New_Shop']);
  await setAccess(db, admin, NOW, id, 'keno', false, true);
  await refused();
  await assert.rejects(() => setAccess(db, admin, NOW, id, 'keno', true, true), /already been approved or refused/);
  await askFor(db, id, ['keno'], NOW);
  await setAccess(db, admin, NOW, id, 'keno', true, true);
  await assert.rejects(() => askFor(db, id, ['keno'], NOW), BetError);
  assert.equal(await countRequests(db), 0);
  assert.deepEqual((await allowedFor(db, 'keno')).map((place) => place.name), ['Corner_Shop', 'New_Shop']);
  const { code } = await sell();
  // Stopping it later leaves the tickets it has sold.
  await setAccess(db, admin, NOW, id, 'keno', false);
  await refused();
  assert.equal((await payTicket(db, id, code, times.settlesAt)).due, 3400);
  assert.equal((await getUser(db, id))!.balance, START_BALANCE - 1000 + 3400);
  // Admins don't sell, so they can't ask.
  await setRole(db, admin, NOW, id, 'admin');
  await assert.rejects(() => askFor(db, id, ['keno'], NOW), BetError);
  await assert.rejects(() => setAccess(db, admin, NOW, 12345, 'keno', true), AdminError);
});

test('bad numbers, late bets and wrong stakes sell nothing', async () => {
  const { db, id, sell, balance, admin } = await setup();
  const bad = [
    () => sell([]), () => sell([0]), () => sell([81]), () => sell([1.5]), () => sell([NaN]), () => sell([3, 3]),
    () => sell(Array.from({ length: 11 }, (_, i) => i + 1)), () => sell([1], 0), () => sell([1], 10_001), () => sell([1], NaN),
    () => sell([1], 1000, times.closesAt), () => sellKeno(db, id, DRAW + 1, [{ picks: [1], stake: 1000 }], NOW),
    () => sellKeno(db, id, NaN, [{ picks: [1], stake: 1000 }], NOW), () => sellKeno(db, id, DRAW, [], NOW),
    () => sellKeno(db, id, DRAW, Array(9).fill({ picks: [1], stake: 1000 }), NOW),
    // One bad line spoils the whole ticket.
    () => sellKeno(db, id, DRAW, [{ picks: [1], stake: 1000 }, { picks: [99], stake: 1000 }], NOW),
  ];
  for (const attempt of bad) await assert.rejects(attempt, BetError);
  await setKeno(db, admin, NOW, { open: false, share: 15, maxStake: 10_000 });
  await assert.rejects(() => sell([1]), /switched off/);
  await setKeno(db, admin, NOW, { open: true, share: 15, maxStake: 10_000 });
  await setHouse(db, admin, NOW, { betting: false });
  await assert.rejects(() => sell([1]), /switched off/);
  assert.equal(await balance(), START_BALANCE);
  assert.equal((await db.get('SELECT count(*) AS n FROM bets'))!.n, 0);
});

test('a ticket can be cancelled until betting closes, and a void draw gives every stake back', async () => {
  const { db, id, draw, sell, balance, admin } = await setup();
  const [a, b] = [await sell([1, 2]), await sell([draw.numbers[0]])];
  assert.equal((await cancelTicket(db, id, a.code, NOW)).state, 'CANCELLED');
  await assert.rejects(() => cancelTicket(db, id, b.code, times.closesAt), BetError);
  await voidDraw(db, admin, times.startsAt, DRAW);
  await assert.rejects(() => voidDraw(db, admin, times.startsAt, DRAW), AdminError);
  await assert.rejects(() => voidDraw(db, admin, times.settlesAt, DRAW), AdminError);
  assert.equal((await findTicket(db, id, b.code, times.settlesAt)).state, 'REFUND');
  assert.equal(await balance(), START_BALANCE);
  assert.equal((await buildKeno(db, null, times.startsAt + 5000)).result, null);
});

test('the numbers stay hidden until the draw, and what a draw pays never changes', async () => {
  const { db, id, draw, sell, admin } = await setup();
  const room = (now: number) => buildKeno(db, { id, balance: 0 }, now);
  for (const now of [NOW, times.closesAt, times.startsAt - 1]) {
    const seen = await room(now);
    assert.equal(seen.result, null);
    assert.ok(!JSON.stringify(seen).includes(draw.seed));
  }
  assert.deepEqual((await room(times.startsAt)).result, draw.numbers);
  await setKeno(db, admin, NOW, { open: true, share: 40, maxStake: 5000 });
  assert.deepEqual((await room(NOW)).pays, draw.pays);
  assert.equal((await sell([draw.numbers[0]])).bets[0].odds, 340);
  assert.deepEqual((await room(times.endsAt)).pays, payTable(40));
  for (const rules of [{ share: 4 }, { share: 51 }, { share: NaN }, { maxStake: 0 }, { maxStake: NaN }, {}]) {
    await assert.rejects(() => setKeno(db, admin, NOW, { open: true, share: 40, maxStake: 5000, ...rules }), AdminError);
  }
});

test('the most a ticket can win is only named when it can happen', () => {
  const picks = (from: number) => Array.from({ length: 10 }, (_, i) => from + i);
  assert.equal(mostKeno([{ picks: picks(1), top: 5 }, { picks: picks(11), top: 7 }]), 12);
  assert.equal(mostKeno([{ picks: picks(1), top: 5 }, { picks: picks(11), top: 7 }, { picks: [80], top: 1 }]), null);
});
