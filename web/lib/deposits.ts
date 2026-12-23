// Money that players send by Telebirr or CBE. They report it here, and an admin checks it before it becomes credits.
// Accepting and refusing are in lib/admin.ts, with everything else that goes in the admin log.
import type { Db, Queries } from './db.ts';
import { METHOD } from './format.ts';
import { getHouse } from './house.ts';

export type Method = keyof typeof METHOD;
export type Deposit = {
  id: number;
  userId: number;
  player: string;
  method: Method;
  /** What the player says they sent, in birr. */
  amount: number;
  /** The credits added to their account. */
  credited: number;
  /** Credits for each birr, fixed when the payment was sent. */
  rate: number;
  reference: string | null;
  screenshot: boolean;
  status: 'PENDING' | 'ACCEPTED' | 'REFUSED';
  note: string;
  sentAt: number;
  /** Other players who sent the same transaction ID. Someone is claiming a payment that isn't theirs. */
  sameAs: string | null;
};

export class DepositError extends Error {}

/** What a player gets for each birr they send. */
export const CREDITS_PER_BIRR = 2;
/** What each birr buys while the admin runs a promotion: 2000 birr for 10,000 credits. */
export const PROMOTION_CREDITS_PER_BIRR = 5;
export const creditsPerBirr = (house: { promotion: boolean }) => house.promotion ? PROMOTION_CREDITS_PER_BIRR : CREDITS_PER_BIRR;
/** Vercel takes no request over 4.5 MB. */
export const MAX_SCREENSHOT = 4 * 1024 * 1024;
export const MAX_WAITING = 3;

/** One spelling for each transaction ID, so that a payment can't be used twice. Null if it can't be one. */
export function readReference(text: string) {
  const id = text.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z0-9]{8,20}$/.test(id)) return null;
  // CBE receipts show the ID alone, or with the last 8 digits of the account after it.
  return /^FT[A-Z0-9]{10}\d{8}$/.test(id) ? id.slice(0, 12) : id;
}

/** The kind of picture, from its first bytes and not from what the browser says. Null for anything else. */
export function imageType(bytes: Uint8Array) {
  const head = Buffer.from(bytes.subarray(0, 12)).toString('latin1');
  if (head.startsWith('\x89PNG\r\n')) return 'image/png';
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (head.startsWith('RIFF') && head.endsWith('WEBP')) return 'image/webp';
  return null;
}

type Report = { method: string; amount: number; reference: string; screenshot: Uint8Array | null };

/** Returns the payment's id. */
export async function sendDeposit(db: Db, userId: number, report: Report, now: number) {
  const { amount, screenshot } = report;
  const method = report.method as Method;
  const house = await getHouse(db);
  if (!Object.hasOwn(METHOD, method) || !house[method]) throw new DepositError('Pick how you paid.');
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new DepositError('Enter the amount you sent as a number, such as 500 or 1250.50.');
  }
  const typed = report.reference.trim();
  if (!typed && !screenshot) throw new DepositError('Give the transaction ID or a screenshot of the payment.');
  const reference = typed ? readReference(typed) : null;
  if (typed && !reference) {
    throw new DepositError('That is not a transaction ID. It has 8 to 20 letters and numbers, and is on your receipt.');
  }
  if (screenshot && screenshot.length > MAX_SCREENSHOT) throw new DepositError('That picture is too big. The limit is 4 MB.');
  if (screenshot && !imageType(screenshot)) throw new DepositError('The screenshot must be a JPG, PNG or WebP picture.');

  return db.transaction(async (db) => {
    const waiting = await db.all("SELECT reference FROM deposits WHERE user_id = $1 AND status = 'PENDING'", userId);
    if (reference && waiting.some((row) => row.reference === reference)) {
      throw new DepositError('You have already sent this payment. It is waiting for the admin.');
    }
    if (waiting.length >= MAX_WAITING) {
      throw new DepositError(`You have ${MAX_WAITING} payments waiting. Send more once the admin has checked them.`);
    }
    if (reference && await isUsed(db, reference)) throw new DepositError('That transaction ID has already been used.');
    const row = await db.get(
      `INSERT INTO deposits (user_id, method, amount, reference, sent_at, screenshot, rate)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      userId, method, amount, reference, now, screenshot, creditsPerBirr(house),
    );
    return Number(row!.id);
  });
}

/** Whether credits have already been given for this payment. */
export const isUsed = async (db: Queries, reference: string) =>
  (await db.get("SELECT 1 FROM deposits WHERE reference = $1 AND status = 'ACCEPTED'", reference)) !== undefined;

/** Waiting payments come oldest first, finished ones newest first. */
export async function listDeposits(
  db: Queries, filter: { waiting?: boolean; userId?: number; id?: number }, limit: number, offset = 0,
): Promise<Deposit[]> {
  const { waiting = null, userId = null, id = null } = filter;
  const rows = await db.all(
    `SELECT d.id, user_id, name, method, amount, credited, rate, reference, screenshot IS NOT NULL AS pictured, status, note, sent_at,
       (SELECT string_agg(DISTINCT u.name, ', ') FROM deposits other JOIN users u ON u.id = other.user_id
        WHERE other.reference = d.reference AND other.user_id <> d.user_id AND other.status <> 'REFUSED') AS same_as
     FROM deposits d JOIN users ON users.id = d.user_id
     WHERE ($1::boolean IS NULL OR (status = 'PENDING') = $1) AND ($2::bigint IS NULL OR user_id = $2)
       AND ($3::bigint IS NULL OR d.id = $3)
     ORDER BY d.id ${waiting ? 'ASC' : 'DESC'} LIMIT $4 OFFSET $5`,
    waiting, userId, id, limit, offset,
  );
  return rows.map((row) => ({
    id: Number(row.id),
    userId: Number(row.user_id),
    player: String(row.name),
    method: row.method as Method,
    amount: Number(row.amount),
    credited: Number(row.credited),
    rate: Number(row.rate),
    reference: row.reference === null ? null : String(row.reference),
    screenshot: Boolean(row.pictured),
    status: row.status as Deposit['status'],
    note: String(row.note),
    sentAt: Number(row.sent_at),
    sameAs: row.same_as === null ? null : String(row.same_as),
  }));
}

export const countWaiting = async (db: Queries) =>
  Number((await db.get("SELECT count(*) AS n FROM deposits WHERE status = 'PENDING'"))!.n);

/** Only the player who sent it and admins can see a screenshot. */
export async function readScreenshot(db: Queries, id: number, viewer: { id: number; role: string }) {
  const row = await db.get('SELECT user_id, screenshot FROM deposits WHERE id = $1', id);
  if (!row?.screenshot || (viewer.role !== 'admin' && row.user_id !== viewer.id)) return null;
  return row.screenshot as Uint8Array<ArrayBuffer>;
}
