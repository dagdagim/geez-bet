// The credit log: every change to an account's credits, written in the same transaction as the change.
import type { Queries } from './db.ts';

export type CreditKind = 'START' | 'DEPOSIT' | 'ADMIN' | 'SALE' | 'WIN' | 'REFUND' | 'WITHDRAWAL';

/** Writes down a change just made to an account's credits, with the balance it left. */
export async function logCredits(
  db: Queries, userId: number, now: number, change: number, kind: CreditKind, ticketId: number | null = null, note = '',
) {
  if (change === 0 && kind !== 'START') return;
  await db.run(
    `INSERT INTO credit_log (user_id, at, change, balance, kind, ticket_id, note)
     SELECT id, $2, $3, balance, $4, $5, $6 FROM users WHERE id = $1`,
    userId, now, change, kind, ticketId, note,
  );
}

/** Adds up credits by account and ticket, so that a ticket's bets make one line in the log. */
export function byTicket(moves: { user_id: number; ticket_id: number | null; amount: number }[]) {
  const lines = new Map<string, { userId: number; ticketId: number | null; amount: number }>();
  for (const move of moves) {
    const key = `${move.user_id}:${move.ticket_id}`;
    const line = lines.get(key) ?? { userId: Number(move.user_id), ticketId: move.ticket_id === null ? null : Number(move.ticket_id), amount: 0 };
    line.amount += Number(move.amount);
    lines.set(key, line);
  }
  return [...lines.values()];
}
