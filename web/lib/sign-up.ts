// Joining with a phone number: the account is made only once the code in the text message has been typed in.
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { hashPassword, hashToken, insertUser } from './accounts.ts';
import type { Db, Queries } from './db.ts';
import type { Send } from './sms.ts';

export class SignUpError extends Error {}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** How long a code works. */
export const CODE_LASTS = 10 * MINUTE;
/** How long until another one can be asked for. */
export const RESEND_AFTER = MINUTE;
/** How long someone has to finish joining. */
export const SIGN_UP_LASTS = HOUR;
const MAX_TRIES = 5;
const MAX_PER_PHONE = 5; // an hour
const MAX_PER_PLACE = 20; // an hour from one internet address, which many phones may share
const MAX_PER_DAY = 300; // in all, so that nobody can use up the credit for messages

const hashCode = (token: string, code: string) => hashToken(`${token}:${code}`);
const message = (code: string) =>
  `Your GreyHouse verification code is ${code}, to open your account. It expires in 10 minutes. Do not share it.`;

/** Notes that a message is about to go out, or says why it can't. */
async function countText(db: Queries, phone: string, ip: string, now: number) {
  await db.run('DELETE FROM texts WHERE at < $1', now - 24 * HOUR);
  const sent = (await db.get(
    `SELECT count(*) AS day, count(*) FILTER (WHERE phone = $1 AND at > $3) AS phone,
       count(*) FILTER (WHERE ip = $2 AND at > $3) AS place, max(at) FILTER (WHERE phone = $1) AS last FROM texts`,
    phone, ip, now - HOUR,
  ))!;
  const wait = sent.last === null ? 0 : Number(sent.last) + RESEND_AFTER - now;
  if (wait > 0) throw new SignUpError(`A code was just sent to that number. Wait ${Math.ceil(wait / 1000)} seconds for another.`);
  if (Number(sent.phone) >= MAX_PER_PHONE || Number(sent.place) >= MAX_PER_PLACE) {
    throw new SignUpError('Too many codes were sent. Wait an hour and try again.');
  }
  if (Number(sent.day) >= MAX_PER_DAY) throw new SignUpError('New accounts are closed for today. Try again tomorrow.');
  await db.run('INSERT INTO texts VALUES ($1, $2, $3)', phone, ip, now);
}

async function checkFree(db: Queries, name: string, phone: string) {
  const taken = await db.all('SELECT phone FROM users WHERE lower(name) = lower($1) OR phone = $2', name, phone);
  if (taken.some((user) => user.phone === phone)) throw new SignUpError('That phone number already has an account. Sign in instead.');
  if (taken.length > 0) throw new SignUpError('That username is taken. Try another.');
}

const newCode = () => String(randomInt(1_000_000)).padStart(6, '0');

type Details = { name: string; password: string; phone: string };

/** Sends the first code. Returns a token that stands for this sign-up, to keep in the visitor's browser. */
export async function startSignUp(db: Db, details: Details, ip: string, now: number, send: Send) {
  const { name, phone } = details;
  const token = randomBytes(32).toString('base64url');
  const code = newCode();
  const password = await hashPassword(details.password);
  await db.transaction(async (db) => {
    await checkFree(db, name, phone);
    await countText(db, phone, ip, now);
    await db.run('DELETE FROM sign_ups WHERE sent_at < $1', now - SIGN_UP_LASTS);
    await db.run(
      'INSERT INTO sign_ups (token_hash, name, password, phone, code_hash, sent_at) VALUES ($1, $2, $3, $4, $5, $6)',
      hashToken(token), name, password, phone, hashCode(token, code), now,
    );
  });
  await send(phone, message(code));
  return token;
}

/** The sign-up that a token stands for, if there is still time to finish it. */
export async function readSignUp(db: Queries, token: string, now: number) {
  const row = await db.get(
    'SELECT phone, sent_at FROM sign_ups WHERE token_hash = $1 AND sent_at > $2', hashToken(token), now - SIGN_UP_LASTS,
  );
  return row ? { phone: String(row.phone), sentAt: Number(row.sent_at) } : null;
}

const GONE = 'This took too long. Start again.';

/** Sends another code. The one before stops working. */
export async function resendCode(db: Db, token: string, ip: string, now: number, send: Send) {
  const code = newCode();
  const phone = await db.transaction(async (db) => {
    const signUp = await readSignUp(db, token, now);
    if (!signUp) throw new SignUpError(GONE);
    await countText(db, signUp.phone, ip, now);
    await db.run(
      'UPDATE sign_ups SET code_hash = $1, tries = 0, sent_at = $2 WHERE token_hash = $3',
      hashCode(token, code), now, hashToken(token),
    );
    return signUp.phone;
  });
  await send(phone, message(code));
}

/** Makes the account if the code is right. Returns the new user's id. */
export async function finishSignUp(db: Db, token: string, typed: string, now: number) {
  // A wrong code is returned and not thrown, as throwing would also undo the count of tries.
  const result = await db.transaction(async (db) => {
    const row = await db.get('SELECT * FROM sign_ups WHERE token_hash = $1', hashToken(token));
    if (!row || Number(row.sent_at) < now - SIGN_UP_LASTS) return GONE;
    if (Number(row.sent_at) < now - CODE_LASTS) return 'That code is too old. Ask for a new one.';
    if (Number(row.tries) >= MAX_TRIES) return 'Too many wrong codes. Ask for a new one.';
    const right = timingSafeEqual(Buffer.from(hashCode(token, typed.replace(/\s/g, ''))), Buffer.from(String(row.code_hash)));
    if (!right) {
      await db.run('UPDATE sign_ups SET tries = tries + 1 WHERE token_hash = $1', hashToken(token));
      return 'That code is not right. Check the message and try again.';
    }
    const [name, phone] = [String(row.name), String(row.phone)];
    await checkFree(db, name, phone); // someone may have taken them since
    await db.run('DELETE FROM sign_ups WHERE token_hash = $1', hashToken(token));
    return (await insertUser(db, name, String(row.password), phone, now))!;
  });
  if (typeof result === 'string') throw new SignUpError(result);
  return result;
}
