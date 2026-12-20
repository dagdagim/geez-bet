import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUser, getUser, verifyUser } from '../lib/accounts.ts';
import { getPlayer } from '../lib/admin.ts';
import { CODE_LASTS, finishSignUp, readSignUp, resendCode, RESEND_AFTER, SIGN_UP_LASTS, startSignUp } from '../lib/sign-up.ts';
import { readPhone, SmsError, sendSms } from '../lib/sms.ts';
import { testDatabase } from './helpers.ts';

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;

async function setup() {
  const db = await testDatabase();
  const texts: { phone: string; code: string }[] = [];
  const send = async (phone: string, text: string) => void texts.push({ phone, code: /\d{6}/.exec(text)![0] });
  const start = (change = {}, at = NOW, ip = '1.1.1.1') =>
    startSignUp(db, { name: 'Corner_Shop', password: 'correct horse', phone: '0911234567', ...change }, ip, at, send);
  const count = async () => Number((await db.get('SELECT count(*) AS n FROM users'))!.n);
  return { db, texts, send, start, count, code: () => texts.at(-1)!.code };
}
const wrong = (code: string) => (code === '000000' ? '000001' : '000000');

test('phone numbers have one spelling', () => {
  for (const text of ['0911234567', '+251911234567', '251 911 23 45 67', '0911-234-567']) assert.equal(readPhone(text), '0911234567');
  assert.equal(readPhone('0712345678'), '0712345678');
  for (const text of ['', '911234567', '0811234567', '09112345678', '091123456', '+1911234567', 'abc']) assert.equal(readPhone(text), null);
});

test('an account is made only once the right code is given, and the code works once', async () => {
  const { db, texts, start, count, code } = await setup();
  const token = await start();
  assert.deepEqual(texts.map((t) => t.phone), ['0911234567']);
  assert.equal(await count(), 0);
  await assert.rejects(() => finishSignUp(db, token, wrong(code()), NOW + 1), /not right/);
  assert.equal(await count(), 0);
  const id = await finishSignUp(db, token, ` ${code().slice(0, 3)} ${code().slice(3)}`, NOW + 2);
  assert.equal((await getUser(db, id))!.name, 'Corner_Shop');
  assert.equal((await getPlayer(db, NOW, id))!.phone, '0911234567');
  assert.deepEqual(await verifyUser(db, 'corner_shop', 'correct horse', NOW), { id });
  await assert.rejects(() => finishSignUp(db, token, code(), NOW + 3), /Start again/);
  await assert.rejects(() => start({ name: 'Second' }, NOW + HOUR * 2), /already has an account/);
  await assert.rejects(() => start({ phone: '0911000000' }, NOW + HOUR * 2), /username is taken/);
});

test('five wrong codes stop it, and only a new code starts it again', async () => {
  const { db, send, start, code } = await setup();
  const token = await start();
  const first = code();
  for (let i = 0; i < 5; i++) await assert.rejects(() => finishSignUp(db, token, wrong(first), NOW), /not right/);
  await assert.rejects(() => finishSignUp(db, token, first, NOW), /Too many wrong codes/);
  await assert.rejects(() => resendCode(db, token, '1.1.1.1', NOW + 1000, send), /Wait 59 seconds/);
  await resendCode(db, token, '1.1.1.1', NOW + RESEND_AFTER, send);
  if (code() !== first) await assert.rejects(() => finishSignUp(db, token, first, NOW + RESEND_AFTER), /not right/);
  assert.ok(await finishSignUp(db, token, code(), NOW + RESEND_AFTER));
});

test('codes and sign-ups run out', async () => {
  const { db, send, start, count, code } = await setup();
  const token = await start();
  await assert.rejects(() => finishSignUp(db, token, code(), NOW + CODE_LASTS + 1), /too old/);
  assert.equal((await readSignUp(db, token, NOW + 1))!.phone, '0911234567');
  assert.equal(await readSignUp(db, token, NOW + SIGN_UP_LASTS), null);
  assert.equal(await readSignUp(db, 'made-up', NOW), null);
  await assert.rejects(() => finishSignUp(db, 'made-up', code(), NOW), /Start again/);
  await assert.rejects(() => resendCode(db, token, '1.1.1.1', NOW + SIGN_UP_LASTS + 1, send), /Start again/);
  assert.equal(await count(), 0);
});

test('nobody can send messages without end', async () => {
  const { texts, start } = await setup();
  for (let i = 0; i < 5; i++) await start({}, NOW + i * RESEND_AFTER);
  await assert.rejects(() => start({}, NOW + 5 * RESEND_AFTER), /Wait an hour/);
  const phone = (i: number) => `09${String(20_000_000 + i)}`;
  for (let i = 0; i < 15; i++) await start({ phone: phone(i) }, NOW + 5 * RESEND_AFTER);
  await assert.rejects(() => start({ phone: phone(99) }, NOW + 5 * RESEND_AFTER), /Wait an hour/); // the same place
  for (let i = 100; texts.length < 300; i++) await start({ phone: phone(i) }, NOW + 5 * RESEND_AFTER, `2.2.2.${i}`);
  await assert.rejects(() => start({ phone: phone(999) }, NOW + 5 * RESEND_AFTER, '3.3.3.3'), /closed for today/);
  await start({}, NOW + 25 * HOUR);
});

test('two people who join with the same name or number get one account', async () => {
  const { db, start, texts } = await setup();
  const first = await start();
  const second = await start({ phone: '0922222222' });
  await finishSignUp(db, first, texts[0].code, NOW);
  await assert.rejects(() => finishSignUp(db, second, texts[1].code, NOW), /username is taken/);
  await createUser(db, 'Old_Shop', 'correct horse', NOW); // accounts without a number don't clash with each other
  assert.ok(await createUser(db, 'Older_Shop', 'correct horse', NOW));
});

test('the SMS company’s answers become words', async (t) => {
  const answers = [{ status: 'success' }, { status: 'error', error_type: 'fake_number' }, { status: 'error', error_type: 'insufficient_credits' }];
  t.mock.method(console, 'error', () => {});
  const asked = t.mock.method(globalThis, 'fetch', async () => Response.json(answers.shift()));
  await sendSms('0911234567', 'Hello');
  assert.equal(asked.mock.calls.length, 1);
  await assert.rejects(() => sendSms('0911234567', 'Hello'), /does not work/);
  await assert.rejects(() => sendSms('0911234567', 'Hello'), SmsError);
});
