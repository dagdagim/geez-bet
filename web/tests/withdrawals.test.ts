import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUser, getUser } from '../lib/accounts.ts';
import { adjustBalance, AdminError, readLog } from '../lib/admin.ts';
import { creditLog } from '../lib/cashier.ts';
import {
  birrFor, cancelWithdrawal, countWaitingWithdrawals, listWithdrawals, markWithdrawalPaid, MAX_WAITING_WITHDRAWALS,
  readAccount, refuseWithdrawal, requestWithdrawal, WithdrawalError,
} from '../lib/withdrawals.ts';
import { emptyDatabase } from './helpers.ts';

const NOW = 1_800_000_000_000;

async function setup(start = 20_000_00) {
  const db = await emptyDatabase();
  const id = (await createUser(db, 'Corner_Shop', 'correct horse', NOW))!;
  const other = (await createUser(db, 'Other_Shop', 'correct horse', NOW))!;
  const admin = { id: (await createUser(db, 'Boss', 'correct horse', NOW))!, name: 'Boss' };
  if (start) await adjustBalance(db, admin, NOW, id, start, 'to start');
  const ask = (change = {}, who = id) =>
    requestWithdrawal(db, who, { method: 'telebirr', account: '0911223344', credits: 10_000_00, ...change }, NOW);
  return { db, id, other, admin, ask, balance: async (who = id) => (await getUser(db, who))!.balance };
}

test('10,000 credits are 2,000 birr, and they come off the account when asked for', async () => {
  const { db, ask, balance } = await setup();
  assert.equal(birrFor(10_000_00), 2_000_00);
  const id = await ask();
  assert.equal(await balance(), 10_000_00);
  assert.equal(await countWaitingWithdrawals(db), 1);
  const [w] = await listWithdrawals(db, { waiting: true }, 9);
  assert.deepEqual(
    { id: w.id, player: w.player, method: w.method, account: w.account, credits: w.credits, birr: w.birr, status: w.status },
    { id, player: 'Corner_Shop', method: 'telebirr', account: '0911223344', credits: 10_000_00, birr: 2_000_00, status: 'PENDING' },
  );
});

test('marking it paid keeps the credits taken, and can be done once', async () => {
  const { db, admin, ask, balance } = await setup();
  const id = await ask({ method: 'cbe', account: '1000 1234 56789' });
  const done = await markWithdrawalPaid(db, admin, NOW + 1, id, ' ft12 345 ');
  assert.match(done, /Paid withdrawal \d+ to Corner_Shop: 2,000\.00 birr by Commercial Bank of Ethiopia to 1000123456789, transaction FT12345/);
  assert.equal(await balance(), 10_000_00);
  assert.equal(await countWaitingWithdrawals(db), 0);
  const [w] = await listWithdrawals(db, { waiting: false }, 9);
  assert.equal(w.status, 'PAID');
  assert.equal(w.reference, 'FT12345');
  assert.equal(w.decidedBy, 'Boss');
  await assert.rejects(() => markWithdrawalPaid(db, admin, NOW, id, ''), AdminError);
  await assert.rejects(() => refuseWithdrawal(db, admin, NOW, id, 'late'), AdminError);
  assert.equal(await balance(), 10_000_00);
  assert.match((await readLog(db, 1))[0].action, /^Paid withdrawal/);
});

test('refusing or cancelling gives the credits back, once', async () => {
  const { db, id: player, admin, ask, balance } = await setup();
  const refused = await ask();
  await assert.rejects(() => refuseWithdrawal(db, admin, NOW, refused, ''), /Say why/);
  await refuseWithdrawal(db, admin, NOW, refused, 'Wrong number');
  assert.equal(await balance(), 20_000_00);
  assert.equal((await listWithdrawals(db, { id: refused }, 1))[0].note, 'Wrong number');

  const cancelled = await ask();
  assert.equal(await balance(), 10_000_00);
  await cancelWithdrawal(db, player, cancelled, NOW);
  assert.equal(await balance(), 20_000_00);
  await assert.rejects(() => cancelWithdrawal(db, player, cancelled, NOW), WithdrawalError);
  await assert.rejects(() => markWithdrawalPaid(db, admin, NOW, cancelled, ''), AdminError);
  assert.equal(await balance(), 20_000_00);

  // A paid one can't be cancelled by the player.
  const paid = await ask();
  await markWithdrawalPaid(db, admin, NOW, paid, '');
  await assert.rejects(() => cancelWithdrawal(db, player, paid, NOW), /already been paid/);
  assert.equal(await balance(), 10_000_00);
});

test('a player can only cancel their own', async () => {
  const { db, other, ask, balance } = await setup();
  const id = await ask();
  await assert.rejects(() => cancelWithdrawal(db, other, id, NOW), WithdrawalError);
  assert.equal(await balance(), 10_000_00);
  assert.equal(await balance(other), 0);
});

test('no more credits than the account has, whole credits, and not too little', async () => {
  const { ask, balance } = await setup(500_00);
  await assert.rejects(() => ask({ credits: 600_00 }), /only 500\.00 credits/);
  await assert.rejects(() => ask({ credits: 99_00 }), /smallest withdrawal is 100\.00 credits \(20\.00 birr\)/);
  await assert.rejects(() => ask({ credits: 150_50 }), /whole number/);
  await assert.rejects(() => ask({ credits: NaN }), /whole number/);
  await assert.rejects(() => ask({ credits: -100_00 }), /whole number/);
  assert.equal(await balance(), 500_00);
  await ask({ credits: 500_00 });
  assert.equal(await balance(), 0);
  await assert.rejects(() => ask({ credits: 100_00 }), /only 0\.00 credits/);
});

test('the way to pay must be Telebirr or CBE, with a number that fits', async () => {
  const { ask, balance } = await setup();
  await assert.rejects(() => ask({ method: 'paypal' }), /Pick Telebirr/);
  await assert.rejects(() => ask({ account: '12345' }), /Telebirr phone number/);
  await assert.rejects(() => ask({ method: 'cbe', account: '0911223344' }), /13-digit CBE account/);
  assert.equal(await balance(), 20_000_00);
  assert.equal(readAccount('telebirr', '+251 911 22 33 44'), '0911223344');
  assert.equal(readAccount('telebirr', '251911223344'), '0911223344');
  assert.equal(readAccount('telebirr', '911-223-344'), '0911223344');
  assert.equal(readAccount('telebirr', '0711223344'), '0711223344');
  assert.equal(readAccount('telebirr', '0811223344'), null);
  assert.equal(readAccount('telebirr', '09112233445'), null);
  assert.equal(readAccount('telebirr', '09ab223344'), null);
  assert.equal(readAccount('cbe', '1000123456789'), '1000123456789');
  assert.equal(readAccount('cbe', '100012345678'), null);
});

test('at most three waiting at a time', async () => {
  const { db, admin, ask } = await setup();
  const ids = [];
  for (let i = 0; i < MAX_WAITING_WITHDRAWALS; i++) ids.push(await ask({ credits: 1_000_00 }));
  await assert.rejects(() => ask({ credits: 1_000_00 }), /3 withdrawals waiting/);
  await markWithdrawalPaid(db, admin, NOW, ids[0], '');
  await ask({ credits: 1_000_00 });
});

test('every change shows in the credit log, so the balance adds up', async () => {
  const { db, id: player, admin, ask, balance } = await setup();
  const first = await ask({ credits: 2_000_00 });
  const second = await ask({ credits: 3_000_00 });
  await refuseWithdrawal(db, admin, NOW, first, 'No such number');
  await markWithdrawalPaid(db, admin, NOW, second, '');
  const log = await creditLog(db, player, 'day', NOW + 60_000);
  const moves = log.lines.filter((line) => line.kind === 'WITHDRAWAL').map((line) => [line.change, line.note]);
  assert.deepEqual(moves, [
    [2_000_00, `Withdrawal ${first} refused: No such number`],
    [-3_000_00, `Withdrawal ${second}: 600.00 birr to Telebirr 0911223344`],
    [-2_000_00, `Withdrawal ${first}: 400.00 birr to Telebirr 0911223344`],
  ]);
  assert.equal(log.lines[0].balance, await balance());
  assert.equal(await balance(), 17_000_00);
});
