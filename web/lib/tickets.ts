// Bets sold by a player at their own place. The stake comes out of the player's account when a ticket is sold, and
// winnings go into it when the race ends. The customer is paid in cash at that place, once per ticket.
import { randomInt } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  BetError, checkBet, keepRace, openBets, readBets, recordBet, refund, settleBets, type Bet,
} from './betting.ts';
import { transaction } from './db.ts';
import { localTime } from './format.ts';
import { mostPaid } from './payout.ts';
import { raceNumber, type Selection } from './racing.ts';
import { scheduleOf } from './schedule.ts';
import { isTicketCode } from './ticket-code.ts';

export const MAX_LINES = 8;

export type TicketState =
  | 'RUNNING' // the race is not over
  | 'WON'
  | 'REFUND' // the race or the bets were made void
  | 'LOST'
  | 'PAID'
  | 'CANCELLED';

export type Ticket = {
  code: string;
  raceId: number;
  raceNumber: number;
  closesAt: number;
  /** Times as text, in the server's time zone. */
  starts: string;
  sold: string;
  /** Who sold it. */
  place: string;
  bets: Bet[];
  staked: number;
  /** The most the customer could win when it was sold. */
  most: number;
  state: TicketState;
  /** Cash for the customer: still to be handed over, or handed over already. */
  due: number;
  paidOn: string | null;
};

export function sellTicket(
  db: DatabaseSync, userId: number, raceId: number, lines: (Selection & { stake: number })[], now: number,
) {
  if (lines.length === 0) throw new BetError('Add a bet first.');
  if (lines.length > MAX_LINES) throw new BetError(`A ticket holds up to ${MAX_LINES} bets.`);
  const code = transaction(db, () => {
    // Check every line before anything is saved.
    const [{ race }] = lines.map(({ stake, ...selection }) => checkBet(db, raceId, selection, stake, now));
    const total = lines.reduce((sum, line) => sum + line.stake, 0);
    const taken = db
      .prepare('UPDATE users SET balance = balance - ? WHERE id = ? AND balance >= ?')
      .run(total, userId, total);
    if (taken.changes !== 1) throw new BetError('Your account doesn’t have enough credits for this ticket.');
    keepRace(db, race);
    // Random, so that nobody can make up the code of somebody else's ticket.
    const code = String(randomInt(1e12)).padStart(12, '0');
    const { lastInsertRowid } = db
      .prepare('INSERT INTO tickets (code, race_id, user_id, sold_at) VALUES (?, ?, ?, ?)')
      .run(code, raceId, userId, now);
    for (const { stake, ...selection } of lines) {
      recordBet(db, userId, raceId, selection, stake, now, Number(lastInsertRowid));
    }
    return code;
  });
  return findTicket(db, userId, code, now);
}

/** One of this player's own tickets. Another place's ticket is refused, as the winnings went to their account. */
export function findTicket(db: DatabaseSync, userId: number, code: string, now: number): Ticket {
  settleBets(db, now);
  const row = isTicketCode(code) && db.prepare(`${TICKETS} WHERE code = ?`).get(code);
  if (!row) throw new BetError('No ticket has that number.');
  if (row.user_id !== userId) throw new BetError('This ticket was sold at another place. It can only be paid there.');
  return readTicket(db, row);
}

const TICKETS = 'SELECT tickets.*, users.name AS place FROM tickets JOIN users ON users.id = user_id';

function readTicket(db: DatabaseSync, row: Record<string, unknown>): Ticket {
  const raceId = Number(row.race_id);
  const bets = readBets(db, db.prepare('SELECT * FROM bets WHERE ticket_id = ? ORDER BY id').all(Number(row.id)));
  const due = bets.reduce((sum, bet) => sum + bet.paid, 0);
  const state = (): TicketState => {
    if (row.cancelled === 1) return 'CANCELLED';
    if (row.paid_at !== null) return 'PAID';
    if (bets.some((bet) => bet.status === 'OPEN')) return 'RUNNING';
    if (due === 0) return 'LOST';
    return bets.some((bet) => bet.status === 'WON') ? 'WON' : 'REFUND';
  };
  const { startsAt, closesAt } = scheduleOf(db, raceId);
  return {
    code: String(row.code),
    raceId,
    raceNumber: raceNumber(raceId),
    closesAt,
    starts: localTime(startsAt),
    sold: localTime(Number(row.sold_at)),
    place: String(row.place),
    bets,
    staked: bets.reduce((sum, bet) => sum + bet.stake, 0),
    most: mostPaid(bets),
    state: state(),
    due,
    paidOn: row.paid_at === null ? null : localTime(Number(row.paid_at)),
  };
}

/**
 * Writes down that the customer has been given the cash. The account was credited when the race ended, so this moves
 * no credits. Only the first call for a ticket works, so a copy is worth nothing.
 */
export function payTicket(db: DatabaseSync, userId: number, code: string, now: number) {
  const ticket = findTicket(db, userId, code, now);
  if (ticket.state !== 'WON' && ticket.state !== 'REFUND') throw new BetError('There is nothing to pay on this ticket.');
  const paid = db.prepare('UPDATE tickets SET paid_at = ? WHERE code = ? AND paid_at IS NULL').run(now, code);
  if (paid.changes !== 1) throw new BetError('This ticket has already been paid.');
  return findTicket(db, userId, code, now);
}

/** Takes a ticket back while betting is still open. The stake returns to the account, and the cash to the customer. */
export function cancelTicket(db: DatabaseSync, userId: number, code: string, now: number) {
  transaction(db, () => {
    const row = db
      .prepare('SELECT id, race_id FROM tickets WHERE code = ? AND user_id = ? AND paid_at IS NULL')
      .get(code, userId);
    if (!row || now >= scheduleOf(db, Number(row.race_id)).closesAt) {
      throw new BetError('A ticket can only be cancelled before betting closes.');
    }
    const bets = openBets(db, 'ticket_id', Number(row.id));
    if (bets.length === 0) throw new BetError('This ticket has no open bets.');
    db.prepare('UPDATE tickets SET paid_at = ?, cancelled = 1 WHERE id = ?').run(now, Number(row.id));
    refund(db, bets);
  });
  return findTicket(db, userId, code, now);
}

export function listTickets(db: DatabaseSync, now: number, userId: number, limit: number) {
  settleBets(db, now);
  return db
    .prepare(`${TICKETS} WHERE user_id = ? ORDER BY tickets.id DESC LIMIT ?`)
    .all(userId, limit)
    .map((row) => readTicket(db, row));
}

/** Cash over this player's counter since a moment, and winnings that customers have not come for yet. */
export type Till = { tickets: number; taken: number; paid: number; waiting: number };

export function tillOf(db: DatabaseSync, userId: number, since: number): Till {
  const row = db
    .prepare(
      `WITH mine AS (
         SELECT sold_at, paid_at, sum(stake) AS staked, sum(paid) AS due, sum(status = 'OPEN') AS open
         FROM tickets JOIN bets ON ticket_id = tickets.id WHERE tickets.user_id = ?1 GROUP BY tickets.id
       )
       SELECT sum(sold_at >= ?2) AS tickets, sum(iif(sold_at >= ?2, staked, 0)) AS taken,
         sum(iif(paid_at >= ?2, due, 0)) AS paid, sum(iif(paid_at IS NULL AND open = 0, due, 0)) AS waiting
       FROM mine`,
    )
    .get(userId, since)!;
  // Sums over no rows are null.
  return { tickets: Number(row.tickets), taken: Number(row.taken), paid: Number(row.paid), waiting: Number(row.waiting) };
}
