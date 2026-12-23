import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUser, getUser } from '../lib/accounts.ts';
import { getRace } from '../lib/betting.ts';
import { cashierState, cashOut, creditLog, gamesOf, periodStart, report, ticketsToday, turnover } from '../lib/cashier.ts';
import { startOfDay } from '../lib/format.ts';
import { adjustBalance, setAccess } from '../lib/admin.ts';
import { askFor } from '../lib/game-access.ts';
import { payout } from '../lib/payout.ts';
import { raceIdAt, scheduleOf } from '../lib/schedule.ts';
import { cancelTicket, payTicket, sellTicket } from '../lib/tickets.ts';
import { testDatabase } from './helpers.ts';

const DOGS = 20_000_000;
const win = (first: number, stake: number) => ({ type: 'WIN', first, second: null, stake }) as const;

async function setup() {
  const db = await testDatabase();
  const times = await scheduleOf(db, DOGS);
  const now = times.opensAt + 1000;
  const id = (await createUser(db, 'Corner_Shop', 'correct horse', now))!;
  const other = (await createUser(db, 'Other_Shop', 'correct horse', now))!;
  const admin = { id: 0, name: 'boss' };
  for (const who of [id, other]) {
    await askFor(db, who, ['horses'], now);
    await setAccess(db, admin, now, who, 'horses', true, true);
  }
  return { db, times, now, id, other, order: (await getRace(db, DOGS)).result.order };
}

test('the turnover is the cash in the drawer, and a cash-out starts it again', async () => {
  const { db, times, now, id, other, order } = await setup();
  const balance = (await getUser(db, id))!.balance;
  const winner = await sellTicket(db, id, DOGS, [win(order[0], 2000)], now);
  const loser = await sellTicket(db, id, DOGS, [win(order[5], 1000)], now);
  const kept = await sellTicket(db, id, DOGS, [win(order[0], 500)], now); // won, but nobody comes for it
  const cancelled = await sellTicket(db, id, DOGS, [win(order[1], 700)], now);
  await cancelTicket(db, id, cancelled.code, now + 10);
  await sellTicket(db, other, DOGS, [win(order[0], 9000)], now); // another place's cash is not ours

  let till = await turnover(db, id, now + 20);
  assert.deepEqual(till.all, { tickets: 4, taken: 4200, paid: 700, net: 3500 });
  assert.equal(till.games.dogs.taken, 4200);
  assert.equal(till.games.horses.tickets, 0);

  const after = times.settlesAt;
  const won = payout(2000, (await getRace(db, DOGS)).runners[order[0] - 1].win);
  await payTicket(db, id, winner.code, after);
  till = await turnover(db, id, after + 1);
  assert.deepEqual(till.all, { tickets: 4, taken: 4200, paid: 700 + won, net: 3500 - won });
  assert.equal(till.owed, payout(500, (await getRace(db, DOGS)).runners[order[0] - 1].win));

  const states = Object.fromEntries((await ticketsToday(db, id, 'dogs', after + 1)).map((t) => [t.code, cashierState(t)]));
  assert.deepEqual(states, {
    [winner.code]: 'Cashed out', [loser.code]: 'Lost',
    [kept.code]: 'Win, not cashed out', [cancelled.code]: 'Cancelled',
  });
  assert.equal((await ticketsToday(db, id, 'horses', after + 1)).length, 0);

  // Handing the cash over writes it down and empties the drawer; credits don't move.
  const out = await cashOut(db, id, after + 2);
  assert.equal(out.net, 3500 - won);
  assert.equal(out.place, 'Corner_Shop');
  assert.deepEqual((await turnover(db, id, after + 3)).all, { tickets: 0, taken: 0, paid: 0, net: 0 });
  await assert.rejects(() => cashOut(db, id, after + 3), /no cash/);
  assert.equal((await getUser(db, id))!.balance, balance - 4200 + 700 + won + till.owed);

  // Cash after the cash-out is the next turnover.
  // The horse race open then, or the next one if betting on it has closed.
  let horses = (await raceIdAt(db, 'horses', after + 4))!;
  if ((await scheduleOf(db, horses)).closesAt <= after + 4) horses++;
  const later = Math.max(after + 4, (await scheduleOf(db, horses)).opensAt + 1);
  if (startOfDay(later) === startOfDay(after)) {
    await sellTicket(db, id, horses, [win(1, 300)], later);
    const next = await turnover(db, id, later + 1);
    assert.deepEqual(next.all, { tickets: 1, taken: 300, paid: 0, net: 300 });
    assert.equal(next.games.horses.taken, 300);
    assert.equal(next.done.length, 1);
  }

  // The report counts the whole day, cash-outs or not.
  const day = await report(db, id, 'day', after + 5);
  assert.equal(day.all.taken, 4200 + (startOfDay(later) === startOfDay(after) ? 300 : 0));
  assert.equal(day.all.paid, 700 + won);
  assert.equal(day.days.reduce((sum, d) => sum + d.taken, 0), day.all.taken);
});

test('weeks start on Monday and months on the first', () => {
  const wednesday = Date.UTC(2026, 11, 23, 12); // 23 Dec 2026
  const back = (period: 'day' | 'week' | 'month') => Math.round((startOfDay(wednesday) - periodStart(period, wednesday)) / 86_400_000);
  assert.equal(back('day'), 0);
  assert.equal(back('week'), 2);
  assert.equal(back('month'), 22);
});

test('the report counts confirmed stakes, winnings, winning and cancelled tickets', async () => {
  const { db, times, now, id, other, order } = await setup();
  const winner = await sellTicket(db, id, DOGS, [win(order[0], 2000), win(order[5], 300)], now);
  await sellTicket(db, id, DOGS, [win(order[5], 1000)], now);
  const cancelled = await sellTicket(db, id, DOGS, [win(order[1], 700)], now);
  await cancelTicket(db, id, cancelled.code, now + 10);
  await sellTicket(db, other, DOGS, [win(order[0], 9000)], now);
  const won = payout(2000, (await getRace(db, DOGS)).runners[order[0] - 1].win);

  let { tickets } = await report(db, id, 'day', times.settlesAt);
  assert.deepEqual(tickets.all, { sold: 3, confirmed: 2, staked: 3300, won: 1, winnings: won, unpaid: won, cancelled: 1, returned: 700 });
  assert.deepEqual(tickets.games.dogs, tickets.all);
  assert.equal(tickets.games.horses.sold, 0);
  await payTicket(db, id, winner.code, times.settlesAt + 1);
  ({ tickets } = await report(db, id, 'day', times.settlesAt + 2));
  assert.equal(tickets.all.unpaid, 0);
});

test('the credit log has every change to the credits, with the balance after each', async () => {
  const { db, times, now, id, order } = await setup();
  const start = (await getUser(db, id))!.balance;
  await sellTicket(db, id, DOGS, [win(order[0], 2000)], now);
  await sellTicket(db, id, DOGS, [win(order[5], 1000)], now);
  const cancelled = await sellTicket(db, id, DOGS, [win(order[1], 700)], now);
  await cancelTicket(db, id, cancelled.code, now + 10);
  await adjustBalance(db, { id: 0, name: 'boss' }, now + 20, id, 5000, 'Bonus for the weekend');
  const won = payout(2000, (await getRace(db, DOGS)).runners[order[0] - 1].win);

  const log = await creditLog(db, id, 'day', times.settlesAt);
  const lines = [...log.lines].reverse();
  assert.deepEqual(lines.map((line) => [line.kind, line.change]), [
    ['START', start], ['SALE', -2000], ['SALE', -1000], ['SALE', -700], ['REFUND', 700], ['ADMIN', 5000], ['WIN', won],
  ]);
  lines.reduce((before, line) => (assert.equal(line.balance, before + line.change), line.balance), 0);
  assert.equal(log.balance, (await getUser(db, id))!.balance);
  assert.equal(log.balance, lines.at(-1)!.balance);
  assert.deepEqual([log.added, log.taken], [700 + 5000 + won, 3700]);
  assert.equal(lines[4].note, 'Ticket cancelled');
  assert.equal(lines[5].note, 'Bonus for the weekend');
  assert.equal(lines[1].event, 'Dog race ' + lines[1].event!.split(' ').at(-1));
  assert.equal(lines[1].game, 'dogs');
});

test('the cashier shows dog racing and only the games the admin has approved', async () => {
  const { db, now, id } = await setup();
  assert.deepEqual(await gamesOf(db, id), ['dogs', 'horses']);
  const fresh = (await createUser(db, 'New_Shop', 'correct horse', now))!;
  assert.deepEqual(await gamesOf(db, fresh), ['dogs']);
  await askFor(db, fresh, ['keno', 'spin'], now);
  await setAccess(db, { id: 0, name: 'boss' }, now, fresh, 'keno', true, true);
  await setAccess(db, { id: 0, name: 'boss' }, now, fresh, 'spin', false, true);
  assert.deepEqual(await gamesOf(db, fresh), ['dogs', 'keno']);
});
