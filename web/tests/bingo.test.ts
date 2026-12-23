import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setAccess, setBingo, voidBingo } from '../lib/admin.ts';
import { createUser, getUser } from '../lib/accounts.ts';
import { BetError, listBets, settleBets } from '../lib/betting.ts';
import { createBingo, getBingo } from '../lib/bingo.ts';
import {
  BALLS, bingoIdAt, bingoNumber, bingoPays, bingoSchedule, cardOf, CARDS, DRAWN, isBingo, isCard, letterOf, lineChances, LINES,
  linesDone, paysFor, returnedBingo, tierChance,
} from '../lib/bingo-rules.ts';
import { turnover } from '../lib/cashier.ts';
import { askFor } from '../lib/game-access.ts';
import { isSpin, spinIdAt } from '../lib/spin-rules.ts';
import { buildBingo } from '../lib/room.ts';
import { cancelTicket, payTicket, sellBingo, sellKeno } from '../lib/tickets.ts';
import { START_BALANCE, testDatabase } from './helpers.ts';

test('every card has its letters’ numbers, a free middle, and is always the same', () => {
  const seen = new Set<string>();
  for (let n = 1; n <= CARDS; n++) {
    const grid = cardOf(n);
    assert.equal(grid.length, 25);
    assert.equal(grid[12], 0);
    assert.equal(new Set(grid).size, 25);
    grid.forEach((ball, i) => i !== 12 && assert.equal(letterOf(ball), 'BINGO'[i % 5], `card ${n} square ${i}`));
    seen.add(grid.join());
  }
  assert.equal(seen.size, CARDS, 'no two cards alike');
  assert.deepEqual(cardOf(57), cardOf(57));
  for (const bad of [0, CARDS + 1, 1.5, -3, NaN, '7', null]) assert.ok(!isCard(bad), String(bad));
  assert.deepEqual([letterOf(1), letterOf(15), letterOf(16), letterOf(45), letterOf(46), letterOf(75)], ['B', 'B', 'I', 'N', 'G', 'O']);
});

test('lines are rows, columns and diagonals, and the middle counts as drawn', () => {
  assert.equal(LINES.length, 12);
  const grid = cardOf(1);
  assert.equal(linesDone(grid, []).length, 0);
  // The middle row needs only its four numbers.
  assert.deepEqual(linesDone(grid, [grid[10], grid[11], grid[13], grid[14]]), [[10, 11, 12, 13, 14]]);
  // A whole card: every line.
  assert.equal(linesDone(grid, grid.filter(Boolean)).length, 12);
  // A row and a column that cross: two lines.
  const both = [...new Set([0, 1, 2, 3, 4, 0, 5, 10, 15, 20].map((i) => grid[i]))];
  assert.equal(linesDone(grid, both).length, 2);
});

test('the chances are exact, and the house keeps about its share', () => {
  const p = lineChances();
  assert.ok(Math.abs(p.reduce((sum, x) => sum + x, 0) - 1) < 1e-9);
  assert.ok(Math.abs(p[1] - 0.22742) < 1e-5 && Math.abs(p[2] - 0.03887) < 1e-5);
  // Against a simulation: 200,000 cards and draws.
  let random = 12345;
  const next = () => ((random = (random * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const counts = [0, 0, 0, 0, 0];
  for (let i = 0; i < 200_000; i++) {
    const left = Array.from({ length: BALLS }, (_, n) => n + 1);
    const drawn = Array.from({ length: DRAWN }, () => left.splice(Math.floor(next() * left.length), 1)[0]);
    counts[Math.min(4, linesDone(cardOf(1 + (i % CARDS)), drawn).length)]++;
  }
  for (let tier = 0; tier <= 3; tier++) {
    const expected = tierChance(tier) * 200_000;
    assert.ok(Math.abs(counts[tier] - expected) < 5 * Math.sqrt(expected) + 5, `tier ${tier}: ${counts[tier]} against ${expected}`);
  }
  for (const share of [5, 15, 30, 50]) {
    const pays = bingoPays(share);
    const back = returnedBingo(pays);
    assert.ok(back <= 1 - share / 100 + 1e-9 && back > 1 - share / 100 - 0.06, `share ${share}: returns ${back}`);
    assert.ok(pays.slice(1).every((odds, i) => odds >= 100 && (i === 0 || odds > pays[i])), 'more lines pay more');
  }
  assert.deepEqual(bingoPays(15), [0, 200, 540, 2000, 10500]);
  assert.equal(paysFor([0, 200, 540, 2000, 10500], 7), 10500);
});

test('draws follow each other every 4 minutes, apart from Keno’s and Spin’s numbers', () => {
  const now = Date.UTC(2026, 11, 23, 10, 1, 30);
  const id = bingoIdAt(now);
  const times = bingoSchedule(id);
  assert.ok(times.opensAt <= now && now < times.endsAt);
  assert.equal(bingoSchedule(id + 1).opensAt, times.endsAt);
  assert.ok(times.closesAt < times.startsAt && times.startsAt < times.settlesAt && times.settlesAt <= times.endsAt);
  assert.equal(bingoNumber(id + 1), (bingoNumber(id) % 360) + 1);
  assert.ok(isBingo(id) && !isSpin(id));
  assert.ok(isSpin(spinIdAt(now)) && !isBingo(spinIdAt(now)));
  const draw = createBingo(id, 'secret', 15);
  assert.equal(new Set(draw.numbers).size, DRAWN);
  assert.ok(draw.numbers.every((n) => n >= 1 && n <= BALLS));
  assert.deepEqual(createBingo(id, 'secret', 15), draw);
});

async function setup() {
  const db = await testDatabase();
  const id = bingoIdAt(Date.now());
  const times = bingoSchedule(id);
  const now = times.opensAt + 1000;
  const shop = (await createUser(db, 'Bingo_Shop', 'correct horse', now))!;
  const admin = { id: (await createUser(db, 'Boss', 'correct horse', now))!, name: 'Boss' };
  return { db, id, times, now, shop, admin, draw: await getBingo(db, id) };
}

/** Cards that complete no line, one line, and two or more on this draw. */
function cardsFor(drawn: number[]) {
  const found: Record<string, number> = {};
  for (let card = 1; card <= CARDS && Object.keys(found).length < 3; card++) {
    const lines = linesDone(cardOf(card), drawn).length;
    const kind = lines === 0 ? 'none' : lines === 1 ? 'one' : 'more';
    found[kind] ??= card;
  }
  return found;
}

test('a place sells Bingo cards only once approved, and winning cards are paid once', async () => {
  const { db, id, times, now, shop, admin, draw } = await setup();
  const sell = (cards: number[], at = now) => sellBingo(db, shop, id, cards.map((card) => ({ card, stake: 1000 })), at);
  await assert.rejects(() => sell([1]), /not approved your place for Bingo/);
  await askFor(db, shop, ['bingo'], now);
  await setAccess(db, admin, now, shop, 'bingo', true, true);

  const { none, one, more } = cardsFor(draw.numbers);
  assert.ok(none && one && more, 'the draw gives each kind of card');
  const ticket = await sell([none, one, more]);
  assert.match(ticket.event, /^Bingo \d+$/);
  assert.equal(ticket.state, 'RUNNING');
  assert.equal(ticket.most, 3 * 10 * draw.pays.at(-1)!);
  assert.equal((await getUser(db, shop))!.balance, START_BALANCE - 3000);
  const [first] = ticket.bets;
  assert.ok(first.type === 'BINGO' && first.card === none && first.grid.join() === cardOf(none).join() && first.lines === null);

  // The same card twice, a card that does not exist, a late sale: all refused.
  await assert.rejects(() => sell([5, 5]), /only be on a ticket once/);
  await assert.rejects(() => sell([CARDS + 1]), BetError);
  await assert.rejects(() => sell([5], times.closesAt), /closed/);
  // Bingo is not Keno: a Keno sale for a Bingo draw is refused.
  await askFor(db, shop, ['keno'], now);
  await setAccess(db, admin, now, shop, 'keno', true, true);
  await assert.rejects(() => sellKeno(db, shop, id, [{ picks: [1], stake: 1000 }], now), /closed/);

  // The balls stay hidden until the draw starts.
  assert.equal((await buildBingo(db, { id: shop, balance: 0 }, times.startsAt - 1)).result, null);
  assert.deepEqual((await buildBingo(db, { id: shop, balance: 0 }, times.startsAt)).result, draw.numbers);

  await settleBets(db, times.settlesAt - 1);
  assert.ok((await listBets(db, shop)).every((bet) => bet.status === 'OPEN'));
  await settleBets(db, times.settlesAt);
  await settleBets(db, times.settlesAt + 1);
  const bets = await listBets(db, shop);
  const due = [none, one, more].reduce((sum, card) => sum + 10 * paysFor(draw.pays, linesDone(cardOf(card), draw.numbers).length), 0);
  assert.equal(bets.filter((bet) => bet.status === 'WON').length, 2);
  assert.equal(bets.reduce((sum, bet) => sum + bet.paid, 0), due);
  assert.equal((await getUser(db, shop))!.balance, START_BALANCE - 3000 + due);
  for (const bet of bets) if (bet.type === 'BINGO') assert.equal(bet.lines, linesDone(bet.grid, draw.numbers).length);

  const paid = await payTicket(db, shop, ticket.code, times.settlesAt + 2);
  assert.equal(paid.state, 'PAID');
  await assert.rejects(() => payTicket(db, shop, ticket.code, times.settlesAt + 3), BetError);
  const till = await turnover(db, shop, times.settlesAt + 4);
  assert.equal(till.games.bingo.taken, 3000);
  assert.equal(till.games.bingo.paid, due);
  assert.equal(till.games.keno.tickets, 0);
});

test('a ticket can be cancelled before the draw, and the admin can make a draw void or change the rules', async () => {
  const { db, id, times, now, shop, admin } = await setup();
  await askFor(db, shop, ['bingo'], now);
  await setAccess(db, admin, now, shop, 'bingo', true, true);
  const ticket = await sellBingo(db, shop, id, [{ card: 7, stake: 1000 }], now);
  assert.equal((await cancelTicket(db, shop, ticket.code, now + 1)).state, 'CANCELLED');
  assert.equal((await getUser(db, shop))!.balance, START_BALANCE);

  await sellBingo(db, shop, id, [{ card: 8, stake: 2000 }, { card: 9, stake: 1000 }], now);
  assert.match(await voidBingo(db, admin, now + 2, id), /Made Bingo draw \d+ void\. Refunded 2 bets, 30\.00 credits/);
  assert.equal((await getUser(db, shop))!.balance, START_BALANCE);
  await assert.rejects(() => sellBingo(db, shop, id, [{ card: 10, stake: 1000 }], now + 3), /void/);
  await assert.rejects(() => voidBingo(db, admin, times.settlesAt, id), /already finished/);

  // A new share only changes the next draw: what this one pays was fixed when betting opened.
  const before = (await getBingo(db, id)).pays;
  await setBingo(db, admin, now, { open: true, share: 30, maxStake: 20_000 });
  assert.deepEqual((await getBingo(db, id)).pays, before);
  assert.deepEqual((await getBingo(db, id + 1)).pays, bingoPays(30));
  await setBingo(db, admin, now, { open: false, share: 30, maxStake: 20_000 });
  await assert.rejects(() => sellBingo(db, shop, id + 1, [{ card: 1, stake: 1000 }], bingoSchedule(id + 1).opensAt + 1), /switched off/);
  for (const bad of [{ share: 4 }, { share: 51 }, { maxStake: NaN }]) {
    await assert.rejects(() => setBingo(db, admin, now, { open: true, share: 15, maxStake: 10_000, ...bad }), /share|stake/);
  }
});
