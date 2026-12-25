import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUser, getUser } from '../lib/accounts.ts';
import { creditLog } from '../lib/cashier.ts';
import {
  acceptDeposit, addPayAccount, addPhonePayment, AdminError, editPayAccount, idOfName, overview, playerNames, readLog,
  refuseDeposit, removePayAccount, setHouse,
} from '../lib/admin.ts';
import {
  countWaiting, DepositError, imageType, listDeposits, MAX_SCREENSHOT, readReference, readScreenshot, sendDeposit,
} from '../lib/deposits.ts';
import { listPayAccounts } from '../lib/pay-accounts.ts';
import { openDatabase } from '../lib/db.ts';
import { emptyDatabase, liteSource } from './helpers.ts';

const NOW = 1_800_000_000_000;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5]);

async function setup() {
  const db = await emptyDatabase();
  const id = (await createUser(db, 'Corner_Shop', 'correct horse', NOW))!;
  const other = (await createUser(db, 'Other_Shop', 'correct horse', NOW))!;
  const admin = { id: (await createUser(db, 'Boss', 'correct horse', NOW))!, name: 'Boss' };
  await addPayAccount(db, admin, NOW, { bank: 'Telebirr', number: '0911000000', holder: 'Abebe Kebede' });
  await addPayAccount(db, admin, NOW, { bank: 'CBE', number: '1000200030004', holder: 'Abebe Kebede' });
  const [telebirr, cbe] = (await listPayAccounts(db)).map((account) => account.id);
  const send = async (change = {}, who = id) => {
    await sendDeposit(db, who, { account: telebirr, amount: 50_000, reference: 'CJK5ABC123', screenshot: null, ...change }, NOW);
    return (await listDeposits(db, {}, 1))[0].id;
  };
  return { db, id, other, admin, send, telebirr, cbe, balance: async (who = id) => (await getUser(db, who))!.balance };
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
  const { db, admin, send, balance, cbe } = await setup();
  const payment = await send({ account: cbe, amount: 100_000, reference: '', screenshot: PNG });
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

test('the admin lists the accounts to pay into, with their holders, and can change and remove them', async () => {
  const { db, id, admin, send, telebirr, cbe } = await setup();
  await addPayAccount(db, admin, NOW, { bank: ' Awash  Bank ', number: '0131 2345 6789', holder: 'Dagim Bekele' });
  assert.match((await readLog(db, 1))[0].action, /Added the account Awash Bank 013123456789 \(Dagim Bekele\)/);
  const bad = [
    { bank: 'A', number: '0911000000', holder: 'Dagim Bekele' }, { bank: 'Telebirr', number: '09-pay-me', holder: 'Dagim Bekele' },
    { bank: 'Telebirr', number: '0911000000', holder: '' }, { bank: 'Telebirr', number: '0911000000', holder: 'Abebe Kebede' },
  ];
  for (const account of bad) await assert.rejects(() => addPayAccount(db, admin, NOW, account), AdminError);
  const payment = await send();
  await editPayAccount(db, admin, NOW, telebirr, { bank: 'Telebirr', number: '0916466694', holder: 'Dagim Bekele' });
  assert.match((await readLog(db, 1))[0].action, /Changed the account Telebirr 0911000000 \(Abebe Kebede\) to Telebirr 0916466694 \(Dagim Bekele\)/);
  await assert.rejects(() => editPayAccount(db, admin, NOW, telebirr, { bank: 'Telebirr', number: '0916466694', holder: 'Dagim Bekele' }), /Nothing/);
  let [seen] = await listDeposits(db, { userId: id }, 1);
  assert.deepEqual([seen.method, seen.paidTo], ['Telebirr', '0916466694 (Dagim Bekele)']);
  // A removed account goes from the list; payments into it keep their bank, and can still be accepted.
  await removePayAccount(db, admin, NOW, telebirr);
  await assert.rejects(() => removePayAccount(db, admin, NOW, telebirr), /already been removed/);
  assert.deepEqual((await listPayAccounts(db)).map((a) => a.bank), ['CBE', 'Awash Bank']);
  [seen] = await listDeposits(db, { userId: id }, 1);
  assert.deepEqual([seen.method, seen.paidTo], ['Telebirr', null]);
  await acceptDeposit(db, admin, NOW, payment, 50_000, 'CJK5ABC123');
  assert.ok(cbe);
});

test('a site that had one Telebirr and one CBE number keeps them as accounts, and its payments with them', async () => {
  const source = await liteSource();
  const db = await openDatabase(source);
  const id = (await createUser(db, 'Corner_Shop', 'correct horse', NOW))!;
  // As the site was before: the numbers in the settings, and payments named by their way of paying.
  await db.run('ALTER TABLE deposits DROP COLUMN account_id, DROP COLUMN added_by');
  await db.run('DROP TABLE pay_accounts');
  await db.run("INSERT INTO settings VALUES ('house', $1) ON CONFLICT (key) DO UPDATE SET value = $1", JSON.stringify({ telebirr: '0916466694', cbe: '1000281513536', minStake: 1000 }));
  await db.run("INSERT INTO deposits (user_id, method, amount, sent_at, reference) VALUES ($1, 'cbe', 5000, 1, 'FT25001OLDOLD')", id);
  await db.run('DELETE FROM steps WHERE id >= (SELECT max(id) - 6 FROM steps)'); // the accounts, phone payments, Bingo, the pools of bikes and cars, the pace, and test picks

  const upgraded = await openDatabase(source);
  assert.deepEqual((await listPayAccounts(upgraded)).map((a) => [a.bank, a.number, a.holder]), [['Telebirr', '0916466694', ''], ['CBE', '1000281513536', '']]);
  const [old] = await listDeposits(upgraded, { userId: id }, 1);
  assert.deepEqual([old.method, old.paidTo], ['CBE', '1000281513536']);
  const house = JSON.parse(String((await upgraded.get("SELECT value FROM settings WHERE key = 'house'"))!.value));
  assert.deepEqual(house, { minStake: 1000 });
  await upgraded.close(); // the same database as db
});

test('a player who phones gets credits from the admin at once, with no transaction ID or screenshot', async () => {
  const { db, id, admin, telebirr, balance } = await setup();
  const phone = (change: object) =>
    addPhonePayment(db, admin, NOW, id, { amount: 50_000, account: telebirr, promotion: false, note: '', ...change });
  for (const bad of [{ amount: 0 }, { amount: -100 }, { amount: NaN }, { amount: 1.5 }, { amount: 10_000_001 }, { account: 999 }, { account: NaN }]) {
    await assert.rejects(() => phone(bad), AdminError);
  }
  assert.equal(await balance(), 0);

  await phone({ note: 'Called at 9' });
  assert.equal(await balance(), 100_000);
  assert.match((await readLog(db, 1))[0].action, /^Added 1,000\.00 credits to Corner_Shop for 500\.00 birr \(Telebirr\), asked for by phone\. Note: Called at 9$/);
  await phone({ amount: 200_000, account: null, promotion: true });
  assert.equal(await balance(), 1_100_000); // 2000 birr in cash with the promotion: 10,000 credits
  assert.match((await readLog(db, 1))[0].action, /\(Cash or other\), asked for by phone with the promotion, 5 credits a birr\.$/);

  // They are listed with the other payments, as accepted, and never wait for the admin.
  const listed = await listDeposits(db, { userId: id }, 9);
  assert.deepEqual(listed.map((d) => [d.method, d.status, d.credited, d.addedBy, d.reference, d.note]), [
    ['Cash or other', 'ACCEPTED', 1_000_000, 'Boss', null, ''],
    ['Telebirr', 'ACCEPTED', 100_000, 'Boss', null, 'Called at 9'],
  ]);
  assert.equal(await countWaiting(db), 0);
  const log = await creditLog(db, id, 'day', NOW);
  assert.ok(log.lines.some((line) => /by phone, added by Boss/.test(line.note)));

  // The Payments page finds the player by name.
  assert.equal(await idOfName(db, ' corner_shop '), id);
  await assert.rejects(() => idOfName(db, 'Nobody'), /no account called/);
  await db.run("UPDATE users SET role = 'admin' WHERE id = $1", admin.id);
  assert.deepEqual(await playerNames(db), ['Corner_Shop', 'Other_Shop']);
  // Without an admin, a payment still needs its proof.
  await assert.rejects(() => db.run("INSERT INTO deposits (user_id, method, amount, sent_at) VALUES ($1, 'CBE', 100, 1)", id), /deposits_proof/);
});

test('the admin’s profit is the birr of accepted payments, and the overview lists who bought credits', async () => {
  const { db, id, other, admin, send, telebirr } = await setup();
  const DAY = 86_400_000;
  // Sent as 500 birr, but 450 arrived: the profit is what arrived.
  await acceptDeposit(db, admin, NOW, await send(), 45_000, 'CJK5ABC123');
  // A phone top-up yesterday, with the promotion: 300 birr for 1,500 credits.
  await addPhonePayment(db, admin, NOW - DAY, other, { amount: 30_000, account: telebirr, promotion: true, note: '' });
  // Last month: 200 birr.
  await acceptDeposit(db, admin, NOW - 40 * DAY, await send({ reference: 'CJK5ABC124', amount: 20_000 }), 20_000, 'CJK5ABC124');
  // Refused and waiting payments are not profit.
  await refuseDeposit(db, admin, NOW, await send({ reference: 'CJK5ABC125' }), 'Nothing arrived');
  await send({ reference: 'CJK5ABC126' }, other);

  const { profit, buyers, days } = await overview(db, NOW + 1000);
  assert.deepEqual(profit, {
    today: { payments: 1, birr: 45_000 }, month: { payments: 2, birr: 75_000 }, all: { payments: 3, birr: 95_000 },
  });
  assert.deepEqual(buyers.map(({ id, name, balance, payments, birr, bought }) => ({ id, name, balance, payments, birr, bought })), [
    { id: other, name: 'Other_Shop', balance: 150_000, payments: 1, birr: 30_000, bought: 150_000 },
    { id, name: 'Corner_Shop', balance: 130_000, payments: 2, birr: 65_000, bought: 130_000 },
  ]);
  assert.deepEqual(days.map((day) => day.profit), [45_000, 30_000]);
  assert.ok(days.every((day) => day.bets === 0));
});

test('bad reports are refused and nothing is kept', async () => {
  const { db, admin, send, telebirr, cbe } = await setup();
  const bad = [
    { account: 999 }, { account: NaN }, { account: 1.5 }, { amount: 0 }, { amount: -100 }, { amount: NaN }, { reference: '' },
    { reference: '123' }, { reference: "x' OR 1=1 --" }, { screenshot: new TextEncoder().encode('<svg onload="alert(1)"/>') },
    { screenshot: new Uint8Array(MAX_SCREENSHOT + 1) },
  ];
  for (const change of bad) await assert.rejects(() => send(change), DepositError);
  assert.equal(await countWaiting(db), 0);
  await removePayAccount(db, admin, NOW, telebirr);
  await assert.rejects(() => send(), /account you paid to/);
  for (const reference of ['FT25001AAAAA', 'FT25001BBBBB', 'FT25001CCCCC']) await send({ account: cbe, reference });
  await assert.rejects(() => send({ account: cbe, reference: 'FT25001DDDDD' }), /3 payments waiting/);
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
