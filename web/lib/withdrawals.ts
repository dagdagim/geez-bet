// Credits a player turns back into birr. There is no Telebirr or bank connection, so an admin sends the birr by hand
// and then marks the request paid. The credits come off the account as soon as it is asked for, so they can't be
// sold as tickets while the birr is on its way. A refused or cancelled request gives them back.
import { AdminError, act } from './admin.ts';
import { logCredits } from './credit-log.ts';
import type { Db, Queries } from './db.ts';
import { credits } from './format.ts';

export type Method = 'telebirr' | 'cbe';
export const METHODS: Record<Method, string> = { telebirr: 'Telebirr', cbe: 'Commercial Bank of Ethiopia' };
export const isMethod = (text: string): text is Method => Object.hasOwn(METHODS, text);

/** Credits for each birr paid out: 10,000 credits are 2,000 birr. */
export const WITHDRAW_CREDITS_PER_BIRR = 5;
/** 100 credits, which is 20 birr. In cents, like all money. */
export const MIN_WITHDRAWAL = 100_00;
export const MAX_WAITING_WITHDRAWALS = 3;

export type Withdrawal = {
  id: number;
  userId: number;
  player: string;
  method: Method;
  /** The Telebirr phone number or the CBE account number to pay. */
  account: string;
  /** Credits taken off the account, in cents. */
  credits: number;
  /** Birr to send, in cents. */
  birr: number;
  status: 'PENDING' | 'PAID' | 'REFUSED' | 'CANCELLED';
  /** The transaction ID of the transfer, if the admin gave it. */
  reference: string | null;
  note: string;
  sentAt: number;
  decidedAt: number | null;
  decidedBy: string | null;
};

export class WithdrawalError extends Error {}

/** Birr for these credits, both in cents. */
export const birrFor = (cents: number) => Math.round(cents / WITHDRAW_CREDITS_PER_BIRR);

/** One spelling for a Telebirr number (09… or 07…) or a CBE account (13 digits). Null if it can't be one. */
export function readAccount(method: Method, text: string) {
  const digits = text.replace(/[\s-]/g, '');
  if (!/^\+?\d+$/.test(digits)) return null;
  if (method === 'cbe') return /^\d{13}$/.test(digits) ? digits : null;
  const phone = digits.replace(/^\+?251/, '0').replace(/^([79])/, '0$1');
  return /^0[79]\d{8}$/.test(phone) ? phone : null;
}

type Request = { method: string; account: string; credits: number };

/** Takes the credits off at once and returns the request's id. */
export async function requestWithdrawal(db: Db, userId: number, request: Request, now: number) {
  const { method } = request;
  if (!isMethod(method)) throw new WithdrawalError('Pick Telebirr or Commercial Bank of Ethiopia.');
  const account = readAccount(method, request.account);
  if (!account) {
    throw new WithdrawalError(method === 'telebirr'
      ? 'Enter the Telebirr phone number, such as 0911234567.'
      : 'Enter the 13-digit CBE account number, such as 1000123456789.');
  }
  const amount = request.credits;
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount % 100 !== 0) {
    throw new WithdrawalError('Enter the credits to withdraw as a whole number, such as 10000.');
  }
  if (amount < MIN_WITHDRAWAL) {
    throw new WithdrawalError(`The smallest withdrawal is ${credits(MIN_WITHDRAWAL)} credits (${credits(birrFor(MIN_WITHDRAWAL))} birr).`);
  }
  const birr = birrFor(amount);
  return db.transaction(async (db) => {
    const waiting = Number((await db.get(
      "SELECT count(*) AS n FROM withdrawals WHERE user_id = $1 AND status = 'PENDING'", userId,
    ))!.n);
    if (waiting >= MAX_WAITING_WITHDRAWALS) {
      throw new WithdrawalError(`You have ${MAX_WAITING_WITHDRAWALS} withdrawals waiting. Ask for more once the admin has paid them.`);
    }
    const taken = await db.run('UPDATE users SET balance = balance - $1 WHERE id = $2 AND balance >= $1', amount, userId);
    if (taken === 0) {
      const row = await db.get('SELECT balance FROM users WHERE id = $1', userId);
      throw new WithdrawalError(`You have only ${credits(Number(row?.balance ?? 0))} credits.`);
    }
    const row = await db.get(
      `INSERT INTO withdrawals (user_id, method, account, credits, birr, sent_at)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      userId, method, account, amount, birr, now,
    );
    const id = Number(row!.id);
    await logCredits(db, userId, now, -amount, 'WITHDRAWAL', null, `Withdrawal ${id}: ${credits(birr)} birr to ${METHODS[method]} ${account}`);
    return id;
  });
}

/** A player takes back a request the admin hasn't paid yet, and gets the credits back. */
export async function cancelWithdrawal(db: Db, userId: number, id: number, now: number) {
  return db.transaction(async (db) => {
    const row = await db.get(
      "UPDATE withdrawals SET status = 'CANCELLED', decided_at = $1 WHERE id = $2 AND user_id = $3 AND status = 'PENDING' RETURNING credits",
      now, id, userId,
    );
    if (!row) throw new WithdrawalError('That withdrawal has already been paid or closed.');
    await giveBack(db, userId, now, Number(row.credits), `Withdrawal ${id} cancelled`);
  });
}

async function giveBack(db: Queries, userId: number, now: number, amount: number, note: string) {
  await db.run('UPDATE users SET balance = balance + $1 WHERE id = $2', amount, userId);
  await logCredits(db, userId, now, amount, 'WITHDRAWAL', null, note);
}

/** Waiting requests come oldest first, so they are paid in turn; finished ones newest first. */
export async function listWithdrawals(
  db: Queries, filter: { waiting?: boolean; userId?: number; id?: number }, limit: number, offset = 0,
): Promise<Withdrawal[]> {
  const { waiting = null, userId = null, id = null } = filter;
  const rows = await db.all(
    `SELECT w.*, name FROM withdrawals w JOIN users ON users.id = w.user_id
     WHERE ($1::boolean IS NULL OR (status = 'PENDING') = $1) AND ($2::bigint IS NULL OR user_id = $2)
       AND ($3::bigint IS NULL OR w.id = $3)
     ORDER BY w.id ${waiting ? 'ASC' : 'DESC'} LIMIT $4 OFFSET $5`,
    waiting, userId, id, limit, offset,
  );
  return rows.map((row) => ({
    id: Number(row.id),
    userId: Number(row.user_id),
    player: String(row.name),
    method: row.method as Method,
    account: String(row.account),
    credits: Number(row.credits),
    birr: Number(row.birr),
    status: row.status as Withdrawal['status'],
    reference: row.reference === null ? null : String(row.reference),
    note: String(row.note),
    sentAt: Number(row.sent_at),
    decidedAt: row.decided_at === null ? null : Number(row.decided_at),
    decidedBy: row.decided_by === null ? null : String(row.decided_by),
  }));
}

export const countWaitingWithdrawals = async (db: Queries) =>
  Number((await db.get("SELECT count(*) AS n FROM withdrawals WHERE status = 'PENDING'"))!.n);

// ------------------------------------------------------------------ for admins

type Admin = { id: number; name: string };

async function waitingWithdrawal(db: Queries, id: number) {
  const [found] = await listWithdrawals(db, { id }, 1);
  if (!found || found.status !== 'PENDING') throw new AdminError('That withdrawal has already been paid, refused or cancelled.');
  return found;
}

/** Once the admin has sent the birr by hand. The credits were taken when it was asked for. */
export async function markWithdrawalPaid(db: Db, admin: Admin, now: number, id: number, typed: string) {
  const reference = typed.replace(/\s/g, '').toUpperCase().slice(0, 40) || null;
  return act(db, admin, now, async (db) => {
    const w = await waitingWithdrawal(db, id);
    await db.run(
      "UPDATE withdrawals SET status = 'PAID', reference = $1, decided_at = $2, decided_by = $3 WHERE id = $4",
      reference, now, admin.name, id,
    );
    return `Paid withdrawal ${id} to ${w.player}: ${credits(w.birr)} birr by ${METHODS[w.method]} to ${w.account}`
      + `${reference ? `, transaction ${reference}` : ''}. ${credits(w.credits)} credits had been taken.`;
  });
}

/** Gives the credits back. The reason is shown to the player. */
export async function refuseWithdrawal(db: Db, admin: Admin, now: number, id: number, reason: string) {
  if (!reason) throw new AdminError('Say why, so that the player knows what to do.');
  return act(db, admin, now, async (db) => {
    const w = await waitingWithdrawal(db, id);
    await db.run(
      "UPDATE withdrawals SET status = 'REFUSED', note = $1, decided_at = $2, decided_by = $3 WHERE id = $4",
      reason, now, admin.name, id,
    );
    await giveBack(db, w.userId, now, w.credits, `Withdrawal ${id} refused: ${reason}`);
    return `Refused withdrawal ${id} from ${w.player} and gave back ${credits(w.credits)} credits. Reason: ${reason}`;
  });
}
