import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUser, getUser } from '../lib/accounts.ts';
import { acceptDeposit, AdminError, readLog, refuseDeposit, setHouse } from '../lib/admin.ts';
import {
  countWaiting, DepositError, imageType, listDeposits, MAX_SCREENSHOT, readReference, readScreenshot, sendDeposit,
} from '../lib/deposits.ts';
import { saveHouse } from '../lib/house.ts';
import { emptyDatabase } from './helpers.ts';

const NOW = 1_800_000_000_000;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5]);

async function setup() {
  const db = await emptyDatabase();
  await saveHouse(db, { telebirr: '0911000000', cbe: '1000200030004' });
  const id = (await createUser(db, 'Corner_Shop', 'correct horse', NOW))!;
  const other = (await createUser(db, 'Other_Shop', 'correct horse', NOW))!;
  const admin = { id: (await createUser(db, 'Boss', 'correct horse', NOW))!, name: 'Boss' };
  const send = async (change = {}, who = id) => {
    await sendDeposit(db, who, { method: 'telebirr', amount: 50_000, reference: 'CJK5ABC123', screenshot: null, ...change }, NOW);
    return (await listDeposits(db, {}, 1))[0].id;
  };
  return { db, id, other, admin, send, balance: async (who = id) => (await getUser(db, who))!.balance };
}

test('a payment becomes credits only when an admin accepts it, and only once', async () => {
  const { db, admin, send, balance } = await setup();
  assert.equal(await balance(), 0);
  const payment = await send({ reference: ' cjk5 abc123 ' });
  assert.equal(await balance(), 0);
  assert.equal(await countWaiting(db), 1);
  await acceptDeposit(db, admin, NOW, payment, 50_000, 'CJK5ABC123');
  assert.equal(await balance(), 100_000);
  assert.equal(await countWaiting(db), 0);
  await assert.rejects(() => acceptDeposit(db, admin, NOW, payment, 50_000, 'CJK5ABC123'), /already been accepted/);
  await assert.rejects(() => refuseDeposit(db, admin, NOW, payment, 'late'), AdminError);
  assert.equal(await balance(), 100_000);
  assert.match((await readLog(db, 1))[0].action, /Accepted Telebirr payment CJK5ABC123 from Corner_Shop\. 500\.00 birr arrived, added 1,000\.00 credits/);
});

test('the same payment can not be used twice, by anyone', async () => {
  const { db, id, other, admin, send, balance } = await setup();
  const first = await send();
  await assert.rejects(() => send(), /already sent/);
  // Two players claim one payment. The admin is told, and can accept only one of them.
  const second = await send({}, other);
  assert.deepEqual((await listDeposits(db, { waiting: true }, 9)).map((d) => d.sameAs), ['Other_Shop', 'Corner_Shop']);
  const pictureOnly = await send({ reference: '', screenshot: PNG }, other);
  await acceptDeposit(db, admin, NOW, first, 50_000, 'CJK5ABC123');
  for (const [payment, typed] of [[second, 'CJK5ABC123'], [pictureOnly, 'cjk5abc123']] as const) {
    await assert.rejects(() => acceptDeposit(db, admin, NOW, payment, 50_000, typed), /already given/);
  }
  await refuseDeposit(db, admin, NOW, second, 'Not yours');
  await assert.rejects(() => send({}, other), /already been used/);
  assert.equal(await balance(other), 0);
  assert.equal(await balance(id), 100_000);
  // Even past the checks, the database says no.
  await assert.rejects(() => db.run("UPDATE deposits SET status = 'ACCEPTED' WHERE id = $1", second), /unique/);
});

test('a refused payment gives nothing, says why, and can be sent again', async () => {
  const { db, id, admin, send, balance } = await setup();
  const payment = await send();
  await assert.rejects(() => refuseDeposit(db, admin, NOW, payment, ''), AdminError);
  await refuseDeposit(db, admin, NOW, payment, 'The money has not arrived');
  assert.equal(await balance(), 0);
  const [seen] = await listDeposits(db, { userId: id }, 9);
  assert.deepEqual([seen.status, seen.note], ['REFUSED', 'The money has not arrived']);
  await acceptDeposit(db, admin, NOW, await send(), 50_000, 'CJK5ABC123');
  assert.equal(await balance(), 100_000);
});

test('the admin gives what arrived, and has to write down the transaction ID', async () => {
  const { db, admin, send, balance } = await setup();
  const payment = await send({ method: 'cbe', amount: 100_000, reference: '', screenshot: PNG });
  await assert.rejects(() => acceptDeposit(db, admin, NOW, payment, 100_000, ''), /transaction ID/);
  for (const amount of [0, -5, NaN, 1.5]) {
    await assert.rejects(() => acceptDeposit(db, admin, NOW, payment, amount, 'FT25001ABCDE'), AdminError);
  }
  await acceptDeposit(db, admin, NOW, payment, 99_500, 'FT25001ABCDE12345678');
  assert.equal(await balance(), 199_000);
  const [done] = await listDeposits(db, { waiting: false }, 9);
  assert.deepEqual([done.amount, done.credited, done.reference], [100_000, 199_000, 'FT25001ABCDE']);
});

test('a payment sent during a promotion buys 5 credits a birr, even if accepted after it ends', async () => {
  const { db, id, admin, send, balance } = await setup();
  await setHouse(db, admin, NOW, { promotion: true });
  assert.match((await readLog(db, 1))[0].action, /Set the promotion \(5 credits a birr\) to on/);
  const during = await send({ amount: 200_000 });
  assert.equal((await listDeposits(db, { userId: id }, 1))[0].rate, 5);
  await setHouse(db, admin, NOW, { promotion: false });
  const after = await send({ amount: 50_000, reference: 'CJK5XYZ789' });
  await acceptDeposit(db, admin, NOW, during, 200_000, 'CJK5ABC123');
  assert.equal(await balance(), 1_000_000); // 2000 birr, 10,000 credits
  await acceptDeposit(db, admin, NOW, after, 50_000, 'CJK5XYZ789');
  assert.equal(await balance(), 1_100_000);
  assert.deepEqual((await listDeposits(db, { userId: id }, 9)).map((d) => [d.rate, d.credited]), [[2, 100_000], [5, 1_000_000]]);
});

test('the admin decides on the promotion when accepting a payment', async () => {
  const { db, admin, send, balance } = await setup();
  const payment = await send({ amount: 200_000 }); // sent with no promotion on
  await acceptDeposit(db, admin, NOW, payment, 200_000, 'CJK5ABC123', true);
  assert.equal(await balance(), 1_000_000);
  assert.match((await readLog(db, 1))[0].action, /added 10,000\.00 credits with the promotion, 5 credits a birr\./);
  await setHouse(db, admin, NOW, { promotion: true });
  const second = await send({ amount: 50_000, reference: 'CJK5XYZ789' }); // sent during one, but the admin says no
  await acceptDeposit(db, admin, NOW, second, 50_000, 'CJK5XYZ789', false);
  assert.equal(await balance(), 1_100_000);
  assert.deepEqual((await listDeposits(db, { waiting: false }, 9)).map((d) => d.rate), [2, 5]);
});

test('bad reports are refused and nothing is kept', async () => {
  const { db, send } = await setup();
  const bad = [
    { method: 'cash' }, { method: 'toString' }, { amount: 0 }, { amount: -100 }, { amount: NaN }, { reference: '' },
    { reference: '123' }, { reference: "x' OR 1=1 --" }, { screenshot: new TextEncoder().encode('<svg onload="alert(1)"/>') },
    { screenshot: new Uint8Array(MAX_SCREENSHOT + 1) },
  ];
  for (const change of bad) await assert.rejects(() => send(change), DepositError);
  assert.equal(await countWaiting(db), 0);
  await saveHouse(db, { telebirr: '' });
  await assert.rejects(() => send(), /how you paid/);
  for (const reference of ['FT25001AAAAA', 'FT25001BBBBB', 'FT25001CCCCC']) await send({ method: 'cbe', reference });
  await assert.rejects(() => send({ method: 'cbe', reference: 'FT25001DDDDD' }), /3 payments waiting/);
});

test('screenshots are pictures, seen only by the sender and admins', async () => {
  const { db, id, other, admin, send } = await setup();
  const payment = await send({ screenshot: PNG });
  assert.deepEqual(await readScreenshot(db, payment, { id, role: 'player' }), PNG);
  assert.deepEqual(await readScreenshot(db, payment, { id: admin.id, role: 'admin' }), PNG);
  assert.equal(await readScreenshot(db, payment, { id: other, role: 'player' }), null);
  assert.equal(await readScreenshot(db, 999, { id: admin.id, role: 'admin' }), null);
  assert.equal(imageType(PNG), 'image/png');
  assert.equal(imageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(imageType(Buffer.from('RIFF1234WEBPVP8 ')), 'image/webp');
  assert.equal(imageType(new Uint8Array()), null);
  assert.equal(readReference('ft25001abcde'), 'FT25001ABCDE');
});
