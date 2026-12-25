// Bets sold by a player at their own place. The stake comes out of the player's account when a ticket is sold, and
// winnings go into it when the race or draw ends. The customer is paid in cash at that place, once per ticket.
import { randomInt } from 'node:crypto';
import {
  BetError, checkBets, checkBingo, checkKeno, checkSpin, keepRace, openBets, readBets, recordBets, recordBingo, recordKeno, recordSpin,
  refund, settleBets, type Bet, type BingoLine, type KenoBet, type KenoLine, type RaceBet, type SpinBet, type SpinLine,
} from './betting.ts';
import { keepBingo } from './bingo.ts';
import { bingoNumber, bingoSchedule, isBingo, mostBingo } from './bingo-rules.ts';
import { logCredits } from './credit-log.ts';
import type { Db, Queries } from './db.ts';
import { localTime } from './format.ts';
import { keepDraw } from './keno.ts';
import { mustBeAllowed } from './game-access.ts';
import { drawNumber, drawSchedule, mostKeno } from './keno-rules.ts';
import { mostPaid, payout } from './payout.ts';
import type { Schedule } from './racing.ts';
import { scheduleOf, schedulesOf } from './schedule.ts';
import { keepSpin } from './spin.ts';
import { isSpin, mostSpin, spinNumber, spinSchedule } from './spin-rules.ts';
import { raceName, sportOf, type Selection } from './sports.ts';
import { testIds } from './test-picks.ts';
import { registerTestEvent } from './test-mode-state.ts';
import { isTicketCode } from './ticket-code.ts';

/** The race, draw or spin a ticket is for, by name. */
export function eventName(row: Record<string, unknown>) {
  const drawId = row.draw_id === null ? null : Number(row.draw_id);
  if (drawId === null) return raceName(Number(row.race_id));
  return isBingo(drawId) ? `Bingo ${bingoNumber(drawId)}` : isSpin(drawId) ? `Spin ${spinNumber(drawId)}` : `Keno ${drawNumber(drawId)}`;
}

export const MAX_LINES = 8;

export type TicketState =
  | 'RUNNING' // the race or draw is not over
  | 'WON'
  | 'REFUND' // the race, the draw or the bets were made void
  | 'LOST'
  | 'PAID'
  | 'CANCELLED';

export type Ticket = {
  code: string;
  /** What it is for, such as “Dog race 12” or “Keno 45”. */
  event: string;
  closesAt: number;
  /** Times as text, in the server's time zone. */
  starts: string;
  sold: string;
  /** Who sold it. */
  place: string;
  bets: Bet[];
  staked: number;
  /** The most the customer could win when it was sold. Null for Keno bets that can't all win together. */
  most: number | null;
  state: TicketState;
  /** Cash for the customer: still to be handed over, or handed over already. */
  due: number;
  paidOn: string | null;
  /** On a race or draw marked as a test event. Never on the live site. */
  test: boolean;
};

async function markTestEvent(db: Queries, kind: 'race' | 'draw', id: number, sandbox = false) {
  const state = await registerTestEvent(db, kind, id, process.env, sandbox);
  if (state.locked) throw new BetError('Test mode is off. This test event cannot take more tickets.');
  if (sandbox && !state.test) throw new BetError('This event already has a ticket from before test mode was turned on. Use the next event.');
}

function countLines(lines: unknown[]) {
  if (lines.length === 0) throw new BetError('Add a bet first.');
  if (lines.length > MAX_LINES) throw new BetError(`A ticket holds up to ${MAX_LINES} bets.`);
}

/** Takes the stakes and makes the ticket. Call inside a transaction, after checking every line. */
async function makeTicket(
  db: Queries, userId: number, on: 'race_id' | 'draw_id', event: number, lines: { stake: number }[], now: number,
) {
  const total = lines.reduce((sum, line) => sum + line.stake, 0);
  const taken = await db.run('UPDATE users SET balance = balance - $1 WHERE id = $2 AND balance >= $1', total, userId);
  if (taken !== 1) throw new BetError('Your account doesn’t have enough credits for this ticket.');
  // Random, so that nobody can make up the code of somebody else's ticket.
  const code = String(randomInt(1e12)).padStart(12, '0');
  const ticket = await db.get(
    `INSERT INTO tickets (code, ${on}, user_id, sold_at) VALUES ($1, $2, $3, $4) RETURNING id`, code, event, userId, now,
  );
  await logCredits(db, userId, now, -total, 'SALE', Number(ticket!.id));
  return { code, id: Number(ticket!.id) };
}

export async function sellTicket(
  db: Db, userId: number, raceId: number, lines: (Selection & { stake: number; seen?: number })[], now: number, sandbox = false,
) {
  countLines(lines);
  const code = await db.transaction(async (db) => {
    const sport = sportOf(raceId);
    if (sport !== 'dogs') await mustBeAllowed(db, userId, sport);
    const { race, bets } = await checkBets(db, raceId, lines, now, userId);
    await markTestEvent(db, 'race', raceId, sandbox);
    await keepRace(db, race);
    const ticket = await makeTicket(db, userId, 'race_id', raceId, bets, now);
    await recordBets(db, userId, raceId, ticket.id, now, bets);
    return ticket.code;
  });
  return findTicket(db, userId, code, now);
}

export async function sellKeno(db: Db, userId: number, drawId: number, lines: KenoLine[], now: number, sandbox = false) {
  countLines(lines);
  const code = await db.transaction(async (db) => {
    await mustBeAllowed(db, userId, 'keno');
    const { draw, lines: bets } = await checkKeno(db, drawId, lines, now);
    await markTestEvent(db, 'draw', drawId, sandbox);
    await keepDraw(db, draw);
    const ticket = await makeTicket(db, userId, 'draw_id', drawId, bets, now);
    await recordKeno(db, userId, drawId, ticket.id, now, bets);
    return ticket.code;
  });
  return findTicket(db, userId, code, now);
}

export async function sellSpin(
  db: Db, userId: number, spinId: number, lines: (SpinLine & { seen?: number })[], now: number, sandbox = false,
) {
  countLines(lines);
  const code = await db.transaction(async (db) => {
    await mustBeAllowed(db, userId, 'spin');
    const { spin, lines: bets } = await checkSpin(db, spinId, lines, now, userId);
    await markTestEvent(db, 'draw', spinId, sandbox);
    await keepSpin(db, spin);
    const ticket = await makeTicket(db, userId, 'draw_id', spinId, bets, now);
    await recordSpin(db, userId, spinId, ticket.id, now, bets);
    return ticket.code;
  });
  return findTicket(db, userId, code, now);
}

export async function sellBingo(db: Db, userId: number, drawId: number, lines: BingoLine[], now: number, sandbox = false) {
  countLines(lines);
  const code = await db.transaction(async (db) => {
    await mustBeAllowed(db, userId, 'bingo');
    const { draw, lines: bets } = await checkBingo(db, drawId, lines, now);
    await markTestEvent(db, 'draw', drawId, sandbox);
    await keepBingo(db, draw);
    const ticket = await makeTicket(db, userId, 'draw_id', drawId, bets, now);
    await recordBingo(db, userId, drawId, ticket.id, now, bets);
    return ticket.code;
  });
  return findTicket(db, userId, code, now);
}

/** When a ticket's race, draw or spin happens. */
export const drawTimes = (drawId: number) =>
  isBingo(drawId) ? bingoSchedule(drawId) : isSpin(drawId) ? spinSchedule(drawId) : drawSchedule(drawId);

/** One of this player's own tickets. Another place's ticket is refused, as the winnings went to their account. */
export async function findTicket(db: Db, userId: number, code: string, now: number): Promise<Ticket> {
  await settleBets(db, now);
  const row = isTicketCode(code) && (await db.get(`${TICKETS} WHERE code = $1`, code));
  if (!row) throw new BetError('No ticket has that number.');
  if (row.user_id !== userId) throw new BetError('This ticket was sold at another place. It can only be paid there.');
  return (await readTickets(db, [row]))[0];
}

export const TICKETS = 'SELECT tickets.*, users.name AS place FROM tickets JOIN users ON users.id = user_id';

/** Turns rows of the tickets table into tickets with their bets. */
export async function readTickets(db: Queries, rows: Record<string, unknown>[]): Promise<Ticket[]> {
  if (rows.length === 0) return [];
  const schedule = await schedulesOf(db);
  const found = await db.all('SELECT * FROM bets WHERE ticket_id = ANY($1) ORDER BY id', rows.map((row) => row.id));
  const bets = await readBets(db, found);
  const tests = {
    race: await testIds(db, 'race', rows.filter((row) => row.draw_id === null).map((row) => Number(row.race_id))),
    draw: await testIds(db, 'draw', rows.filter((row) => row.draw_id !== null).map((row) => Number(row.draw_id))),
  };
  return rows.map((row) => ({
    ...readTicket(
      row, bets.filter((_, i) => found[i].ticket_id === row.id),
      row.draw_id === null ? schedule(Number(row.race_id)) : drawTimes(Number(row.draw_id)),
    ),
    test: row.draw_id === null ? tests.race.has(Number(row.race_id)) : tests.draw.has(Number(row.draw_id)),
  }));
}

function readTicket(row: Record<string, unknown>, bets: Bet[], { startsAt, closesAt }: Schedule): Omit<Ticket, 'test'> {
  const drawId = row.draw_id === null ? null : Number(row.draw_id);
  const due = bets.reduce((sum, bet) => sum + bet.paid, 0);
  const state = (): TicketState => {
    if (row.cancelled) return 'CANCELLED';
    if (row.paid_at !== null) return 'PAID';
    if (bets.some((bet) => bet.status === 'OPEN')) return 'RUNNING';
    if (due === 0) return 'LOST';
    return bets.some((bet) => bet.status === 'WON') ? 'WON' : 'REFUND';
  };
  return {
    code: String(row.code),
    event: eventName(row),
    closesAt,
    starts: localTime(startsAt),
    sold: localTime(Number(row.sold_at)),
    place: String(row.place),
    bets,
    staked: bets.reduce((sum, bet) => sum + bet.stake, 0),
    most: drawId === null
      ? mostPaid(bets as RaceBet[])
      : isBingo(drawId) ? mostBingo(bets.map((bet) => ({ top: payout(bet.stake, bet.odds) })))
      : (isSpin(drawId) ? mostSpin : mostKeno)((bets as (KenoBet | SpinBet)[]).map((bet) => ({ picks: bet.picks, top: payout(bet.stake, bet.odds) }))),
    state: state(),
    due,
    paidOn: row.paid_at === null ? null : localTime(Number(row.paid_at)),
  };
}

/**
 * Writes down that the customer has been given the cash. The account was credited when the race or draw ended, so this moves
 * no credits. Only the first call for a ticket works, so a copy is worth nothing.
 */
export async function payTicket(db: Db, userId: number, code: string, now: number) {
  const ticket = await findTicket(db, userId, code, now);
  if (ticket.state !== 'WON' && ticket.state !== 'REFUND') throw new BetError('There is nothing to pay on this ticket.');
  const paid = await db.run('UPDATE tickets SET paid_at = $1 WHERE code = $2 AND paid_at IS NULL', now, code);
  if (paid !== 1) throw new BetError('This ticket has already been paid.');
  return findTicket(db, userId, code, now);
}

/** Takes a ticket back while betting is still open. The stake returns to the account, and the cash to the customer. */
export async function cancelTicket(db: Db, userId: number, code: string, now: number) {
  await db.transaction(async (db) => {
    const row = await db.get('SELECT * FROM tickets WHERE code = $1 AND user_id = $2 AND paid_at IS NULL', code, userId);
    const schedule = row && (row.draw_id === null ? await scheduleOf(db, Number(row.race_id)) : drawTimes(Number(row.draw_id)));
    if (!schedule || now >= schedule.closesAt) {
      throw new BetError('A ticket can only be cancelled before betting closes.');
    }
    const bets = await openBets(db, 'ticket_id', Number(row.id));
    if (bets.length === 0) throw new BetError('This ticket has no open bets.');
    await db.run('UPDATE tickets SET paid_at = $1, cancelled = true WHERE id = $2', now, row.id);
    await refund(db, bets, now, 'Ticket cancelled');
  });
  return findTicket(db, userId, code, now);
}

export async function listTickets(db: Db, now: number, userId: number, limit: number) {
  await settleBets(db, now);
  return readTickets(db, await db.all(`${TICKETS} WHERE user_id = $1 ORDER BY tickets.id DESC LIMIT $2`, userId, limit));
}

/** Cash over this player's counter since a moment, and winnings that customers have not come for yet. */
export type Till = { tickets: number; taken: number; paid: number; waiting: number };

export async function tillOf(db: Queries, userId: number, since: number): Promise<Till> {
  const row = (await db.get(
    `WITH mine AS (
       SELECT sold_at, paid_at, sum(stake) AS staked, sum(paid) AS due, bool_or(status = 'OPEN') AS running
       FROM tickets JOIN bets ON ticket_id = tickets.id WHERE tickets.user_id = $1 GROUP BY tickets.id
     )
     SELECT count(*) FILTER (WHERE sold_at >= $2) AS tickets, sum(staked) FILTER (WHERE sold_at >= $2) AS taken,
       sum(due) FILTER (WHERE paid_at >= $2) AS paid, sum(due) FILTER (WHERE paid_at IS NULL AND NOT running) AS waiting
     FROM mine`,
    userId, since,
  ))!;
  // Sums over no rows are null.
  return { tickets: Number(row.tickets), taken: Number(row.taken), paid: Number(row.paid), waiting: Number(row.waiting) };
}
