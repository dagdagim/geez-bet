// The cashier's view of a place: the cash that came over the counter and went back over it. Credits are not part of
// it. A stake comes in when a ticket is sold; winnings and refunds go out when they are handed over.
import { BetError, settleBets } from './betting.ts';
import type { CreditKind } from './credit-log.ts';
import type { Db, Queries } from './db.ts';
import { localTime, startOfDay, zoneOffset } from './format.ts';
import { rightsOf } from './game-access.ts';
import { FIRST_BINGO } from './bingo-rules.ts';
import { FIRST_SPIN } from './spin-rules.ts';
import { SPORTS } from './sports.ts';
import { eventName, readTickets, TICKETS, type Ticket } from './tickets.ts';

/** What a ticket was for. */
export type Kind = 'dogs' | 'horses' | 'motorbikes' | 'cars' | 'keno' | 'spin' | 'bingo';
export const KINDS: Kind[] = ['dogs', 'horses', 'motorbikes', 'cars', 'keno', 'spin', 'bingo'];
export const KIND_NAME: Record<Kind, string> = {
  dogs: 'Dog racing', horses: 'Horse racing', motorbikes: 'Motorbike racing', cars: 'Car racing', keno: 'Keno', spin: 'Spin', bingo: 'Bingo',
};
const KIND = `CASE WHEN tickets.draw_id >= ${FIRST_BINGO} THEN 'bingo' WHEN tickets.draw_id >= ${FIRST_SPIN} THEN 'spin' WHEN tickets.draw_id IS NOT NULL THEN 'keno'
  WHEN tickets.race_id >= ${SPORTS.cars.firstId} THEN 'cars' WHEN tickets.race_id >= ${SPORTS.motorbikes.firstId} THEN 'motorbikes'
  WHEN tickets.race_id >= ${SPORTS.horses.firstId} THEN 'horses' ELSE 'dogs' END`;
export const isKind = (kind: unknown): kind is Kind => KINDS.includes(kind as Kind);

/** The games a place sells: dog racing, which needs nobody's leave, and each game the admin has approved for it. */
export async function gamesOf(db: Queries, userId: number): Promise<Kind[]> {
  const rights = await rightsOf(db, userId);
  return KINDS.filter((kind) => kind === 'dogs' || rights[kind] === 'ALLOWED');
}

/** Cash in and out. `net` is what should be in the drawer: what came in, less what went out. */
export type Cash = { tickets: number; taken: number; paid: number; net: number };
const cash = (tickets: number, taken: number, paid: number): Cash => ({ tickets, taken, paid, net: taken - paid });
const NONE = cash(0, 0, 0);

/** Each ticket of a place once, with its stake and what it pays. */
const MINE = `WITH mine AS (
  SELECT tickets.id, sold_at, paid_at, ${KIND} AS kind, sum(stake) AS staked, sum(paid) AS due
  FROM tickets JOIN bets ON ticket_id = tickets.id WHERE tickets.user_id = $1 GROUP BY tickets.id
)`;

/** Cash between two moments, in all and for each game. */
async function cashBetween(db: Queries, userId: number, from: number, to: number) {
  const rows = await db.all(
    `${MINE}
     SELECT kind, count(*) FILTER (WHERE sold_at >= $2 AND sold_at < $3) AS tickets,
       coalesce(sum(staked) FILTER (WHERE sold_at >= $2 AND sold_at < $3), 0) AS taken,
       coalesce(sum(due) FILTER (WHERE paid_at >= $2 AND paid_at < $3), 0) AS paid
     FROM mine WHERE (sold_at >= $2 AND sold_at < $3) OR (paid_at >= $2 AND paid_at < $3) GROUP BY kind`,
    userId, from, to,
  );
  const games = Object.fromEntries(KINDS.map((kind) => [kind, NONE])) as Record<Kind, Cash>;
  for (const row of rows) games[row.kind as Kind] = cash(Number(row.tickets), Number(row.taken), Number(row.paid));
  const all = KINDS.reduce((sum, kind) => cash(sum.tickets + games[kind].tickets, sum.taken + games[kind].taken, sum.paid + games[kind].paid), NONE);
  return { all, games };
}

export type Period = 'day' | 'week' | 'month';
export const PERIODS: Period[] = ['day', 'week', 'month'];
export const isPeriod = (period: unknown): period is Period => PERIODS.includes(period as Period);

/** When today, this week (from Monday) or this month began, in the server's time zone. */
export function periodStart(period: Period, now: number) {
  const today = startOfDay(now);
  if (period === 'day') return today;
  const local = new Date(today + zoneOffset(today));
  const back = period === 'week' ? (local.getUTCDay() + 6) % 7 : local.getUTCDate() - 1;
  return startOfDay(today - back * 86_400_000 + 43_200_000); // noon of that day, so a changed clock can't move it
}

/**
 * The tickets sold in a time, whatever became of them. Confirmed is what was not cancelled or refunded. Winnings are
 * what the winning tickets pay, and `unpaid` the part of it that customers have not come for yet.
 */
export type Count = {
  sold: number; confirmed: number; staked: number; won: number; winnings: number; unpaid: number; cancelled: number; returned: number;
};
const NO_TICKETS: Count = { sold: 0, confirmed: 0, staked: 0, won: 0, winnings: 0, unpaid: 0, cancelled: 0, returned: 0 };

async function countBetween(db: Queries, userId: number, from: number, to: number) {
  const rows = await db.all(
    `WITH sold AS (
       SELECT tickets.id, tickets.cancelled, tickets.paid_at, ${KIND} AS kind,
         sum(stake) FILTER (WHERE status <> 'VOID') AS staked, sum(stake) FILTER (WHERE status = 'VOID') AS returned,
         bool_or(status = 'WON') AS won, sum(paid) FILTER (WHERE status = 'WON') AS winnings
       FROM tickets JOIN bets ON ticket_id = tickets.id WHERE tickets.user_id = $1 AND sold_at >= $2 AND sold_at < $3
       GROUP BY tickets.id
     )
     SELECT kind, count(*) AS sold, count(*) FILTER (WHERE staked > 0) AS confirmed, coalesce(sum(staked), 0) AS staked,
       count(*) FILTER (WHERE won) AS won, coalesce(sum(winnings), 0) AS winnings,
       coalesce(sum(winnings) FILTER (WHERE won AND paid_at IS NULL), 0) AS unpaid,
       count(*) FILTER (WHERE cancelled) AS cancelled, coalesce(sum(returned), 0) AS returned
     FROM sold GROUP BY kind`,
    userId, from, to,
  );
  const games = Object.fromEntries(KINDS.map((kind) => [kind, NO_TICKETS])) as Record<Kind, Count>;
  for (const row of rows) {
    games[row.kind as Kind] = Object.fromEntries(Object.keys(NO_TICKETS).map((key) => [key, Number(row[key])])) as Count;
  }
  const all = KINDS.reduce((sum, kind) => Object.fromEntries(
    Object.keys(NO_TICKETS).map((key) => [key, sum[key as keyof Count] + games[kind][key as keyof Count]]),
  ) as Count, NO_TICKETS);
  return { all, games };
}

export type Report = {
  from: string; to: string; all: Cash; games: Record<Kind, Cash>; days: ({ day: string } & Cash)[];
  tickets: { all: Count; games: Record<Kind, Count> };
};

/** Today, this week or this month, with a line for each day that had any. */
export async function report(db: Db, userId: number, period: Period, now: number): Promise<Report> {
  await settleBets(db, now);
  const from = periodStart(period, now);
  const { all, games } = await cashBetween(db, userId, from, now + 1);
  const offset = zoneOffset(now);
  const day = (column: string) => `to_char(to_timestamp((${column} + ${offset}) / 1000) AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
  const rows = await db.all(
    `${MINE}, moves AS (
       SELECT ${day('sold_at')} AS day, 1 AS tickets, staked AS taken, 0 AS paid FROM mine WHERE sold_at >= $2
       UNION ALL SELECT ${day('paid_at')}, 0, 0, due FROM mine WHERE paid_at >= $2
     )
     SELECT day, sum(tickets) AS tickets, sum(taken) AS taken, sum(paid) AS paid FROM moves GROUP BY day ORDER BY day DESC`,
    userId, from,
  );
  const days = rows.map((row) => ({ day: String(row.day), ...cash(Number(row.tickets), Number(row.taken), Number(row.paid)) }));
  const tickets = await countBetween(db, userId, from, now + 1);
  return { from: localTime(from), to: localTime(now), all, games, days, tickets };
}

export type Cashout = { id: number; from: string; at: string; tickets: number; taken: number; paid: number; net: number; place: string };
const readCashout = (row: Record<string, unknown>): Cashout => ({
  id: Number(row.id), from: localTime(Number(row.from_at)), at: localTime(Number(row.at)), place: String(row.place),
  ...cash(Number(row.tickets), Number(row.taken), Number(row.paid)),
});

/** Today's cash that has not been handed over yet: since the last cash-out, or since midnight if that was earlier. */
async function turnoverOf(db: Queries, userId: number, now: number) {
  const last = await db.get('SELECT max(at) AS at FROM cashouts WHERE user_id = $1', userId);
  const from = Math.max(startOfDay(now), Number(last?.at ?? 0));
  return { from, ...(await cashBetween(db, userId, from, now + 1)) };
}

export type Turnover = {
  from: string;
  all: Cash;
  games: Record<Kind, Cash>;
  /** Winnings of tickets sold today that customers have not come for yet. They are paid out of the drawer later. */
  owed: number;
  /** Today's earlier cash-outs, newest first. */
  done: Cashout[];
};

export async function turnover(db: Db, userId: number, now: number): Promise<Turnover> {
  await settleBets(db, now);
  const { from, all, games } = await turnoverOf(db, userId, now);
  const owed = await db.get(
    `${MINE} SELECT coalesce(sum(due), 0) AS owed FROM mine WHERE paid_at IS NULL AND sold_at >= $2`, userId, startOfDay(now),
  );
  const done = await db.all(
    `SELECT cashouts.*, users.name AS place FROM cashouts JOIN users ON users.id = user_id
     WHERE user_id = $1 AND at >= $2 ORDER BY at DESC`,
    userId, startOfDay(now),
  );
  return { from: localTime(from), all, games, owed: Number(owed!.owed), done: done.map(readCashout) };
}

/** Hands today's cash over to the owner: writes it down, and the turnover starts again from now. */
export async function cashOut(db: Db, userId: number, now: number): Promise<Cashout> {
  await settleBets(db, now);
  return db.transaction(async (db) => {
    const { from, all } = await turnoverOf(db, userId, now);
    if (all.tickets === 0 && all.taken === 0 && all.paid === 0) throw new BetError('There is no cash to hand over yet.');
    const row = await db.get(
      `INSERT INTO cashouts (user_id, from_at, at, tickets, taken, paid) VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *, (SELECT name FROM users WHERE id = $1) AS place`,
      userId, from, now + 1, all.tickets, all.taken, all.paid,
    );
    return readCashout(row!);
  });
}

/** Today's tickets for one game, newest first. */
export async function ticketsToday(db: Db, userId: number, kind: Kind, now: number): Promise<Ticket[]> {
  await settleBets(db, now);
  return readTickets(db, await db.all(
    `${TICKETS} WHERE user_id = $1 AND sold_at >= $2 AND ${KIND} = $3 ORDER BY tickets.id DESC`,
    userId, startOfDay(now), kind,
  ));
}

/** What a cashier needs to know about a ticket. */
export function cashierState(ticket: Ticket) {
  switch (ticket.state) {
    case 'RUNNING': return 'Not run yet';
    case 'LOST': return 'Lost';
    case 'WON': return 'Win, not cashed out';
    case 'REFUND': return 'Refund, not given';
    case 'CANCELLED': return 'Cancelled';
    case 'PAID': return ticket.bets.some((bet) => bet.status === 'WON') ? 'Cashed out' : 'Refunded';
  }
}

export type CreditLine = {
  id: number; at: string; change: number; balance: number; kind: CreditKind; note: string;
  code: string | null; event: string | null; game: Kind | null;
};
export type CreditLog = { from: string; to: string; lines: CreditLine[]; balance: number; added: number; taken: number; more: boolean };
const CREDIT_LINES = 500;

/** Every change to a place's credits in a time, newest first, with what came in and went out. */
export async function creditLog(db: Db, userId: number, period: Period, now: number): Promise<CreditLog> {
  await settleBets(db, now);
  const from = periodStart(period, now);
  const rows = await db.all(
    `SELECT credit_log.*, tickets.code, tickets.race_id, tickets.draw_id, CASE WHEN tickets.id IS NULL THEN NULL ELSE ${KIND} END AS game
     FROM credit_log LEFT JOIN tickets ON tickets.id = ticket_id
     WHERE credit_log.user_id = $1 AND at >= $2 ORDER BY credit_log.id DESC LIMIT ${CREDIT_LINES + 1}`,
    userId, from,
  );
  const sums = await db.get(
    `SELECT coalesce(sum(change) FILTER (WHERE change > 0 AND kind <> 'START'), 0) AS added,
       coalesce(-sum(change) FILTER (WHERE change < 0), 0) AS taken
     FROM credit_log WHERE user_id = $1 AND at >= $2`,
    userId, from,
  );
  const user = await db.get('SELECT balance FROM users WHERE id = $1', userId);
  const lines = rows.slice(0, CREDIT_LINES).map((row): CreditLine => ({
    id: Number(row.id), at: localTime(Number(row.at)), change: Number(row.change), balance: Number(row.balance),
    kind: row.kind as CreditKind, note: String(row.note), code: row.code === null ? null : String(row.code),
    event: row.code === null ? null : eventName(row), game: (row.game as Kind | null) ?? null,
  }));
  return {
    from: localTime(from), to: localTime(now), lines, balance: Number(user?.balance ?? 0),
    added: Number(sums!.added), taken: Number(sums!.taken), more: rows.length > CREDIT_LINES,
  };
}
