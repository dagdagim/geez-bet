import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUser, getUser } from '../lib/accounts.ts';
import { overview, voidBet, voidRace } from '../lib/admin.ts';
import { barcode } from '../lib/barcode.ts';
import { BetError, getRace } from '../lib/betting.ts';
import { payout } from '../lib/payout.ts';
import { scheduleOf } from '../lib/schedule.ts';
import { cancelTicket, findTicket, listTickets, payTicket, sellTicket, tillOf } from '../lib/tickets.ts';
import { isTicketCode } from '../lib/ticket-code.ts';
import { START_BALANCE, testDatabase } from './helpers.ts';

const RACE = 20_000_000;
const line = (first: number, stake = 1000) => ({ type: 'WIN', first, second: null, stake }) as const;

async function setup() {
  const db = testDatabase();
  const times = scheduleOf(db, RACE);
  const now = times.opensAt + 1000;
  const id = (await createUser(db, 'Corner_Shop', 'correct horse', now))!;
  const other = (await createUser(db, 'Other_Shop', 'correct horse', now))!;
  const race = getRace(db, RACE);
  return { db, times, now, id, other, race, order: race.result.order, balance: (who = id) => getUser(db, who)!.balance };
}

test('stakes leave the account, winnings enter it once, and each winner gets cash once', async () => {
  const { db, times, now, id, race, order, balance } = await setup();
  const start = balance();
  const tickets = Array.from({ length: 60 }, (_, i) => sellTicket(db, id, RACE, [line((i % 6) + 1)], now));
  assert.equal(balance(), start - 60_000);
  assert.equal(new Set(tickets.map((t) => t.code)).size, 60);
  for (const { code, state } of tickets) {
    assert.ok(isTicketCode(code));
    assert.equal(state, 'RUNNING');
    assert.throws(() => payTicket(db, id, code, times.settlesAt - 1), BetError);
  }
  const each = payout(1000, race.runners[order[0] - 1].win);
  const after = times.settlesAt;
  for (const { code, bets } of tickets) {
    const won = bets[0].first === order[0];
    const found = findTicket(db, id, code, after);
    assert.equal(found.state, won ? 'WON' : 'LOST');
    assert.equal(found.due, won ? each : 0);
  }
  assert.equal(balance(), start - 60_000 + each * 10);
  assert.deepEqual(tillOf(db, id, 0), { tickets: 60, taken: 60_000, paid: 0, waiting: each * 10 });
  for (const { code, bets } of tickets) {
    if (bets[0].first === order[0]) assert.equal(payTicket(db, id, code, after).state, 'PAID');
    assert.throws(() => payTicket(db, id, code, after), BetError);
  }
  // Handing over cash moves no credits.
  assert.equal(balance(), start - 60_000 + each * 10);
  assert.deepEqual(tillOf(db, id, 0), { tickets: 60, taken: 60_000, paid: each * 10, waiting: 0 });
  assert.throws(() => findTicket(db, id, '000000000000', now), /No ticket/);
  assert.throws(() => findTicket(db, id, 'abc', now), /No ticket/);
  assert.equal(overview(db, after).all.staked, 60_000);
});

test('a ticket can only be read, paid and cancelled at the place that sold it', async () => {
  const { db, times, now, id, other, order, balance } = await setup();
  const { code } = sellTicket(db, id, RACE, [line(order[0])], now);
  assert.throws(() => cancelTicket(db, other, code, now), BetError);
  assert.throws(() => findTicket(db, other, code, times.settlesAt), /another place/);
  assert.throws(() => payTicket(db, other, code, times.settlesAt), /another place/);
  assert.equal(findTicket(db, id, code, times.settlesAt).state, 'WON');
  assert.equal(balance(other), START_BALANCE);
  assert.equal(listTickets(db, now, other, 50).length, 0);
  assert.deepEqual(tillOf(db, other, 0), { tickets: 0, taken: 0, paid: 0, waiting: 0 });
});

test('a ticket with several bets pays the winning ones together', async () => {
  const { db, times, now, id, race, order } = await setup();
  const { code, staked } = sellTicket(db, id, RACE, [
    line(order[0]), line(order[5], 5000), { type: 'EXACTA', first: order[0], second: order[1], stake: 200 },
    { type: 'QUINELLA', first: Math.min(order[0], order[1]), second: Math.max(order[0], order[1]), stake: 300 },
    { type: 'EXACTA', first: order[1], second: order[0], stake: 100 },
  ], now);
  assert.equal(staked, 6600);
  const exacta = race.exacta.find((e) => e.first === order[0] && e.second === order[1])!.odds;
  const due = payout(1000, race.runners[order[0] - 1].win) + payout(200, exacta)
    + payout(300, race.quinella.find((q) => [q.first, q.second].every((trap) => order.indexOf(trap) < 2))!.odds);
  assert.equal(findTicket(db, id, code, times.settlesAt).due, due);
});

test('a bad line or too little credit sells nothing', async () => {
  const { db, times, now, id, balance } = await setup();
  const bad = [
    () => sellTicket(db, id, RACE, [], now),
    () => sellTicket(db, id, RACE, [line(1), line(7)], now),
    () => sellTicket(db, id, RACE, [line(1), line(2, 0)], now),
    () => sellTicket(db, id, RACE, Array(9).fill(line(1)), now),
    () => sellTicket(db, id, RACE, [line(1)], times.closesAt),
    () => sellTicket(db, id, NaN, [line(1)], now),
    () => sellTicket(db, id, RACE, [line(1, 50_000), line(2, 50_000), line(3, 100)], now),
  ];
  for (const attempt of bad) assert.throws(attempt, BetError);
  assert.equal(balance(), START_BALANCE);
  assert.equal(listTickets(db, now, id, 50).length, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM bets').get()!.n, 0);
});

test('a ticket can be cancelled until betting closes, and void races give the stake back', async () => {
  const { db, times, now, id, balance } = await setup();
  const admin = { id: 99, name: 'Boss' };
  const [a, b, c] = [1, 2, 3].map((trap) => sellTicket(db, id, RACE, [line(trap)], now).code);
  assert.equal(cancelTicket(db, id, a, now).state, 'CANCELLED');
  assert.equal(balance(), START_BALANCE - 2000);
  assert.throws(() => cancelTicket(db, id, a, now), BetError);
  assert.throws(() => payTicket(db, id, a, now), BetError);
  assert.throws(() => cancelTicket(db, id, b, times.closesAt), BetError);
  voidBet(db, admin, now, findTicket(db, id, c, now).bets[0].id);
  assert.equal(findTicket(db, id, c, now).state, 'REFUND');
  voidRace(db, admin, now, RACE);
  assert.equal(findTicket(db, id, b, now).state, 'REFUND');
  assert.equal(payTicket(db, id, b, now).due, 1000);
  assert.equal(balance(), START_BALANCE);
  assert.deepEqual(tillOf(db, id, 0), { tickets: 3, taken: 3000, paid: 2000, waiting: 1000 });
});

test('barcodes have the right shape', () => {
  const { bars, width } = barcode('123456789012');
  assert.equal(width, 11 * 8 + 13);
  assert.equal(bars.length, 3 * 8 + 4);
  // Two codes never look alike.
  const all = Array.from({ length: 100 }, (_, i) => JSON.stringify(barcode(String(i).padStart(2, '0')).bars));
  assert.equal(new Set(all).size, 100);
});
