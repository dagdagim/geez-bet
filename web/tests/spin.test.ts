import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setAccess } from '../lib/admin.ts';
import { createUser, getUser } from '../lib/accounts.ts';
import { BetError, listBets, settleBets } from '../lib/betting.ts';
import { turnover } from '../lib/cashier.ts';
import { askFor } from '../lib/game-access.ts';
import { buildSpin } from '../lib/room.ts';
import { createSpin, getSpin } from '../lib/spin.ts';
import {
  colourOf, GROUP_SPOTS, isSpot, mostSpin, numbersOf, POCKETS, spinIdAt, spinNumber, spinOdds, spinSchedule, spotName, spotOf,
  WHEEL, type Spot,
} from '../lib/spin-rules.ts';
import { payTicket, sellSpin } from '../lib/tickets.ts';
import { START_BALANCE, testDatabase } from './helpers.ts';

const ALL_SPOTS: Spot[] = [...WHEEL.map((n): Spot => `N${n}`), ...GROUP_SPOTS];

test('the wheel has every number once, 18 red, 18 black and a green zero', () => {
  assert.equal(POCKETS, 37);
  assert.deepEqual(WHEEL.toSorted((a, b) => a - b), Array.from({ length: 37 }, (_, i) => i));
  const colours = WHEEL.map(colourOf);
  assert.deepEqual([colours.filter((c) => c === 'red').length, colours.filter((c) => c === 'black').length], [18, 18]);
  assert.equal(colourOf(0), 'green');
  // Red and black take turns round the wheel.
  for (let i = 2; i < POCKETS; i++) assert.notEqual(colours[i], colours[i - 1]);
});

test('every bet gives back 36 of each 37 staked, and only zero wins on zero', () => {
  for (const spot of ALL_SPOTS) {
    const numbers = numbersOf(spot);
    assert.equal(spotOf(numbers), spot);
    assert.ok(isSpot(spot));
    const odds = spinOdds(numbers);
    assert.ok(Number.isInteger(odds));
    assert.equal(numbers.length * odds, 36 * 100); // so 37 numbers staked return 36
    assert.equal(numbers.includes(0), spot === 'N0');
  }
  assert.deepEqual([spinOdds(numbersOf('N17')), spinOdds(numbersOf('RED')), spinOdds(numbersOf('D2'))], [3600, 200, 300]);
  assert.deepEqual([spotName('N19'), spotName('N0'), spotName('N4'), spotName('D3')], ['19 Red', 'Zero', '4 Black', '25 to 36']);
  for (const bad of ['N37', 'N-1', 'N01', 'GREEN', 'N', 17, null]) assert.ok(!isSpot(bad), String(bad));
  // A number and its colour can both win; red and black can not.
  assert.equal(mostSpin([{ picks: numbersOf('N3'), top: 3600 }, { picks: numbersOf('RED'), top: 200 }]), 3800);
  assert.equal(mostSpin([{ picks: numbersOf('RED'), top: 200 }, { picks: numbersOf('BLACK'), top: 200 }]), 200);
});

test('every number comes up about as often, and a spin is the same each time', () => {
  const counts = new Map<number, number>();
  const spins = 37_000;
  for (let i = 0; i < spins; i++) {
    const { number } = createSpin(1_000_000_000 + i, 'spin-secret');
    counts.set(number, (counts.get(number) ?? 0) + 1);
  }
  for (const n of WHEEL) assert.ok(Math.abs(counts.get(n)! - 1000) < 140, `${n} came up ${counts.get(n)} times`);
  assert.deepEqual(createSpin(1_000_000_005, 'spin-secret'), createSpin(1_000_000_005, 'spin-secret'));
});

test('spins follow each other every 3 minutes and have a number each', () => {
  const now = Date.UTC(2026, 11, 22, 10, 1, 30);
  const id = spinIdAt(now);
  const times = spinSchedule(id);
  assert.ok(times.opensAt <= now && now < times.endsAt);
  assert.equal(spinSchedule(id + 1).opensAt, times.endsAt);
  assert.ok(times.closesAt < times.startsAt && times.startsAt < times.settlesAt && times.settlesAt < times.endsAt);
  assert.equal(spinNumber(id + 1), (spinNumber(id) % 480) + 1);
});

async function setup() {
  const db = await testDatabase();
  const id = spinIdAt(Date.now());
  const times = spinSchedule(id);
  const now = times.opensAt + 1000;
  const shop = (await createUser(db, 'Spin_Shop', 'correct horse', now))!;
  const admin = { id: (await createUser(db, 'Boss', 'correct horse', now))!, name: 'Boss' };
  return { db, id, times, now, shop, admin, result: (await getSpin(db, id)).number };
}

test('a place sells Spin only once approved, and winning bets are paid once', async () => {
  const { db, id, times, now, shop, admin, result } = await setup();
  const sell = (spots: Spot[], at = now) => sellSpin(db, shop, id, spots.map((spot) => ({ spot, stake: 1000 })), at);
  await assert.rejects(() => sell(['N1']), /not approved your place for Spin/);
  await askFor(db, shop, ['spin'], now);
  await setAccess(db, admin, now, shop, 'spin', true, true);

  const colour = colourOf(result);
  const winners: Spot[] = [`N${result}`, ...(result === 0 ? [] : [colour === 'red' ? 'RED' : 'BLACK', result % 2 ? 'ODD' : 'EVEN'] as Spot[])];
  const losers: Spot[] = [`N${(result + 1) % 37}`, ...(result === 0 ? ['RED', 'BLACK', 'D1'] as Spot[] : [])];
  const ticket = await sell([...winners, ...losers]);
  assert.match(ticket.event, /^Spin \d+$/);
  assert.equal(ticket.bets.length, winners.length + losers.length);
  assert.equal(ticket.state, 'RUNNING');
  assert.equal((await getUser(db, shop))!.balance, START_BALANCE - ticket.staked);
  assert.equal(ticket.most, mostSpin(ticket.bets.map((bet) => ({ picks: numbersOf((bet as { spot: Spot }).spot), top: bet.odds * 10 }))));

  // The number stays hidden until the ball goes in.
  assert.equal((await buildSpin(db, { id: shop, balance: 0 }, times.startsAt - 1)).result, null);
  assert.equal((await buildSpin(db, { id: shop, balance: 0 }, times.startsAt)).result, result);

  await assert.rejects(() => sell(['RED'], times.closesAt), BetError);
  await assert.rejects(() => sellSpin(db, shop, id, [{ spot: 'N37' as Spot, stake: 1000 }], now), BetError);
  await settleBets(db, times.settlesAt - 1);
  assert.ok((await listBets(db, shop)).every((bet) => bet.status === 'OPEN'));
  await settleBets(db, times.settlesAt);
  await settleBets(db, times.settlesAt + 1);
  const bets = await listBets(db, shop);
  const won = bets.filter((bet) => bet.status === 'WON');
  assert.equal(won.length, winners.length);
  const due = won.reduce((sum, bet) => sum + bet.paid, 0);
  assert.equal(due, 36_000 + (result === 0 ? 0 : 2 * 2000));
  assert.equal((await getUser(db, shop))!.balance, START_BALANCE - ticket.staked + due);
  for (const bet of bets) if (bet.type === 'SPIN') assert.equal(bet.number, result);

  const paid = await payTicket(db, shop, ticket.code, times.settlesAt + 2);
  assert.equal(paid.state, 'PAID');
  await assert.rejects(() => payTicket(db, shop, ticket.code, times.settlesAt + 3), BetError);
  const till = await turnover(db, shop, times.settlesAt + 4);
  assert.equal(till.games.spin.taken, ticket.staked);
  assert.equal(till.games.spin.paid, due);
  assert.equal(till.games.keno.tickets, 0);
});

test('the ball rolls without jumping and always stops in the pocket of the number', async () => {
  const { planSpin, rotorAngle } = await import('../lib/spin-view.ts');
  const step = (2 * Math.PI) / POCKETS;
  const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
  for (let i = 0; i < 400; i++) {
    const id = 1_000_000_000 + i * 31;
    const result = WHEEL[i % POCKETS];
    const startsAt = spinSchedule(id).startsAt;
    const path = planSpin(id, result, startsAt);
    assert.ok(path.drop > 6 && path.rest < 12.5, `${path.drop} ${path.rest}`);
    let last = path.at(0);
    for (let t = 1 / 60; t < path.rest + 1; t += 1 / 60) {
      const now = path.at(t);
      const x = now.r * Math.sin(now.angle) - last.r * Math.sin(last.angle);
      const y = now.r * Math.cos(now.angle) - last.r * Math.cos(last.angle);
      assert.ok(Math.hypot(x, y) < 0.11, `spin ${id} jumps ${Math.hypot(x, y).toFixed(3)} m at ${t.toFixed(2)} s`);
      assert.ok(now.r > 0.18 && now.r < 0.4);
      last = now;
    }
    for (const t of [path.rest, path.rest + 0.5, 20]) {
      const end = path.at(t);
      const rotor = rotorAngle(startsAt + t * 1000);
      assert.ok(Math.abs(wrap(end.angle - rotor - WHEEL.indexOf(result) * step)) < 1e-6, `spin ${id} stops in the wrong pocket`);
    }
  }
});
