import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createUser, getUser } from '../lib/accounts.ts';
import { acceptDeposit, addPayAccount, readLog, setBlocked, setAccess, setRole } from '../lib/admin.ts';
import { listDeposits, sendDeposit } from '../lib/deposits.ts';
import { listPayAccounts } from '../lib/pay-accounts.ts';
import { accessTo, askFor } from '../lib/game-access.ts';
import {
  closeDeposit, closeRequest, closeWithdrawal, connectBot, connectLink, getBot, handleUpdate, removeBot, showDeposit, showRequest, showWithdrawal,
} from '../lib/telegram.ts';
import { cancelWithdrawal, listWithdrawals, markWithdrawalPaid, requestWithdrawal } from '../lib/withdrawals.ts';
import { emptyDatabase } from './helpers.ts';

const NOW = 1_800_000_000_000;
const TOKEN = '123456789:AAHaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5]);
const GROUP = { id: -100500, type: 'supergroup', title: 'Payments' };
const BOSS = 777;

/** A site with a bot and a group. `calls` is everything the bot told Telegram. */
async function setup(t: TestContext) {
  const db = await emptyDatabase();
  const id = (await createUser(db, 'Corner_Shop', 'correct horse', NOW))!;
  const makeAdmin = async (name: string) => {
    const admin = { id: (await createUser(db, name, 'correct horse', NOW))!, name };
    await db.run("UPDATE users SET role = 'admin' WHERE id = $1", admin.id);
    return admin;
  };
  const admin = await makeAdmin('Boss');
  await addPayAccount(db, admin, NOW, { bank: 'Telebirr', number: '0911000000', holder: 'Abebe Kebede' });
  const [telebirr] = await listPayAccounts(db);
  const calls: { method: string; body: any }[] = [];
  let message_id = 100;
  t.mock.method(globalThis, 'fetch', async (url: string, { body }: { body: string | FormData }) => {
    const method = url.split('/').at(-1)!;
    calls.push({ method, body: typeof body === 'string' ? JSON.parse(body) : Object.fromEntries(body) });
    return Response.json({ ok: true, result: method === 'getMe' ? { username: 'grey_bot' } : { message_id: ++message_id } });
  });
  await connectBot(db, admin, NOW, TOKEN, 'https://example.com');
  const bot = (await getBot(db))!;
  const last = () => calls.at(-1)!;
  const start = (link: string, from: number, chat: object) =>
    handleUpdate(db, { message: { message_id: 1, from: { id: from }, chat, text: `/start@grey_bot ${link.split('=')[1]}` } }, NOW);
  const tap = async (data: string, from = BOSS, chat = GROUP) => {
    await handleUpdate(db, { callback_query: { id: '1', from: { id: from }, data, message: { message_id: 101, chat } } }, NOW);
    return calls.filter((c) => c.method === 'answerCallbackQuery').at(-1)!.body.text;
  };
  const reply = (question: string, text: string, from = BOSS, asker = 123456789) =>
    handleUpdate(db, { message: { message_id: 2, from: { id: from }, chat: GROUP, text, reply_to_message: { from: { id: asker }, text: question } } }, NOW);
  const send = (change = {}) =>
    sendDeposit(db, id, { account: telebirr.id, amount: 50_000, reference: 'CJK5ABC123', screenshot: null, ...change }, NOW);
  const show = async (change = {}) => {
    const payment = await send(change);
    await showDeposit(db, payment);
    return payment;
  };
  const read = async (payment: number) => (await listDeposits(db, { id: payment }, 1))[0];
  return { db, id, admin, makeAdmin, calls, last, bot, start, tap, reply, send, show, read, balance: async () => (await getUser(db, id))!.balance };
}

async function connected(t: TestContext) {
  const site = await setup(t);
  await site.start(connectLink(site.bot, site.admin.id, true, NOW), BOSS, GROUP);
  return site;
}

test('a link connects one group and one admin, once, and only while it is new', async (t) => {
  const { db, admin, bot, calls, last, start, send } = await setup(t);
  const hook = calls.find((c) => c.method === 'setWebhook')!.body;
  assert.deepEqual([hook.url, hook.secret_token], ['https://example.com/telegram', bot.secret]);
  const waiting = await send();
  await showDeposit(db, waiting); // there is no group yet
  assert.equal(last().method, 'setWebhook');

  const link = connectLink(bot, admin.id, true, NOW);
  assert.ok(link.split('=')[1].length <= 64);
  await start(link.replace(`g-${admin.id}`, 'g-1'), 666, GROUP);
  assert.match(last().body.text, /too old/);
  await start(connectLink(bot, admin.id, true, NOW - 16 * 60_000), 666, GROUP);
  assert.match(last().body.text, /too old/);
  assert.equal((await getBot(db))!.group, null);

  await start(link, BOSS, GROUP);
  assert.equal((await getBot(db))!.group, GROUP.id);
  assert.equal(last().method, 'sendMessage'); // the payment that was waiting
  assert.match(last().body.text, new RegExp(`^Payment ${waiting} from Corner_Shop\nTelebirr: 500.00 birr, for 1,000.00 credits\nTransaction ID: CJK5ABC123`));
  // Someone in the group reads the link and tries it too.
  await start(link, 666, GROUP);
  assert.match(last().body.text, /has been used/);
  await start(link, 666, { id: -666, type: 'group', title: 'Mine' });
  assert.equal((await getBot(db))!.group, GROUP.id);
});

test('two taps turn a payment into credits, once', async (t) => {
  const { db, show, tap, last, balance, read, calls } = await connected(t);
  const payment = await show();
  assert.equal(last().body.reply_markup.inline_keyboard[0][0].callback_data, `sure:${payment}`);
  assert.equal(await tap(`sure:${payment}`), undefined);
  assert.equal(await balance(), 0);
  await tap(`back:${payment}`);
  assert.equal(await balance(), 0);
  assert.equal(await tap(`yes:${payment}`), undefined);
  assert.equal(await balance(), 100_000);
  const edit = calls.filter((c) => c.method === 'editMessageText').at(-1)!.body;
  assert.match(edit.text, /ACCEPTED by Boss\. Added 1,000\.00 credits\./);
  assert.equal(edit.reply_markup, undefined); // which takes the buttons away
  for (const data of [`yes:${payment}`, `for:${payment}:0`]) assert.match(await tap(data), /already been accepted/);
  assert.equal(await balance(), 100_000);
  assert.equal((await read(payment)).status, 'ACCEPTED');

  // The admin picks the promotion's button: 5 credits for each birr.
  const promoted = await show({ reference: 'CJK5XYZ789' });
  await tap(`sure:${promoted}`);
  const buttons = calls.filter((c) => c.method === 'editMessageReplyMarkup').at(-1)!.body.reply_markup.inline_keyboard;
  assert.deepEqual(buttons.slice(0, 2).map((row: any) => row[0].text), ['Yes: add 1,000.00 credits', 'Yes, promotion 5×: add 2,500.00 credits']);
  assert.equal(await tap(buttons[1][0].callback_data), undefined);
  assert.equal(await balance(), 350_000);
  assert.match((await readLog(db, 1))[0].action, /Accepted Telebirr payment/);
});

test('only connected admins in the connected group can decide', async (t) => {
  const { db, admin, makeAdmin, bot, start, show, tap, reply, balance, read, last } = await connected(t);
  const payment = await show();
  assert.match(await tap(`yes:${payment}`, 666), /Only admins/);
  assert.match(await tap(`yes:${payment}`, BOSS, { ...GROUP, id: -666 }), /not connected/);
  await reply(`Payment ${payment}. Reply to this message with the birr that arrived, such as 450.`, '9000', 666);
  assert.match(last().body.text, /Only admins/);
  await reply(`Payment ${payment}. Reply to this message with the birr that arrived, such as 450.`, '9000', BOSS, 666); // not the bot's question
  assert.equal(await balance(), 0);

  const second = await makeAdmin('Helper');
  await start(connectLink(bot, second.id, false, NOW), 888, { id: 888, type: 'private' });
  assert.match(last().body.text, /Connected to the GreyHouse admin Helper/);
  await setRole(db, admin, NOW, second.id, 'player');
  assert.match(await tap(`yes:${payment}`, 888), /Only admins/);
  await setRole(db, admin, NOW, second.id, 'admin');
  await setBlocked(db, admin, NOW, second.id, true);
  assert.match(await tap(`yes:${payment}`, 888), /Only admins/);
  await setBlocked(db, admin, NOW, second.id, false);
  await tap(`for:${payment}:0`, 888);
  const refused = await read(payment);
  assert.deepEqual([refused.status, refused.note], ['REFUSED', 'The money has not arrived']);
  assert.equal(await balance(), 0);
});

test('a screenshot without an ID, another amount and a written reason are typed as replies', async (t) => {
  const { show, tap, reply, last, calls, balance, read } = await connected(t);
  const question = () => calls.filter((c) => c.body.reply_markup?.force_reply).at(-1)!.body.text;
  const picture = await show({ reference: '', screenshot: PNG });
  assert.equal(last().method, 'sendPhoto');
  assert.match(last().body.caption, /not given, see the screenshot/);
  assert.match(await tap(`yes:${picture}`), /Enter the transaction ID/); // a made-up tap
  await tap(`id:${picture}`);
  await reply(question(), 'no idea');
  assert.match(last().body.text, /Enter the transaction ID/);
  await reply(question(), 'ft25001abcde 12345678');
  assert.equal((await read(picture)).reference, 'FT25001ABCDE');
  assert.equal(await balance(), 100_000);
  assert.ok(calls.some((c) => c.method === 'editMessageCaption' && /ACCEPTED by Boss/.test(c.body.caption)));

  const less = await show();
  await tap(`sum:${less}`);
  await reply(question(), 'half');
  assert.match(last().body.text, /Enter the birr/);
  await reply(question(), '1,250.50');
  assert.equal(await balance(), 100_000 + 250_100);

  const both = await show({ reference: '', screenshot: PNG });
  await tap(`sum:${both}`);
  await reply(question(), '450');
  assert.match(last().body.text, /Enter the transaction ID/);
  await reply(question(), 'CJK5ABC123 450');
  assert.match(last().body.text, /already given/);
  await tap(`why:${both}`);
  await reply(question(), 'Please call me');
  assert.deepEqual([(await read(both)).status, (await read(both)).note], ['REFUSED', 'Please call me']);
});

test('the site and the group agree, and Telegram’s troubles don’t stop a payment', async (t) => {
  const { db, admin, show, send, last, bot } = await connected(t);
  const payment = await show();
  await acceptDeposit(db, admin, NOW, payment, 50_000, 'CJK5ABC123');
  await closeDeposit(db, payment, 'Boss');
  assert.equal(last().method, 'editMessageText');
  assert.equal(last().body.message_id, (await db.get('SELECT telegram_message AS id FROM deposits WHERE id = $1', payment))!.id);

  await handleUpdate(db, { message: { message_id: 3, chat: GROUP, migrate_to_chat_id: -100900 } }, NOW);
  assert.equal((await getBot(db))!.group, -100900);

  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline'); });
  await showDeposit(db, await send({ reference: 'CJK5ABC999' }));
  await assert.rejects(() => connectBot(db, admin, NOW, bot.token, 'https://example.com'), /Could not reach Telegram/);
  await removeBot(db, admin, NOW);
  assert.equal(await getBot(db), null);
  await handleUpdate(db, {}, NOW);
});

test('a Keno request is approved or refused in the group, once, by an admin', async (t) => {
  const { db, id, admin, calls, last, tap } = await connected(t);
  const edits = () => calls.filter((call) => call.method === 'editMessageText');
  await askFor(db, id, ['keno'], NOW);
  await showRequest(db, id, 'keno');
  assert.match(last().body.text, /Keno request from Corner_Shop/);
  const [[yes], [no]] = [last().body.reply_markup.inline_keyboard[0], last().body.reply_markup.inline_keyboard[0].slice(1)];
  assert.match(await tap(yes.callback_data, 555), /Only admins/);
  assert.match(await tap(yes.callback_data, BOSS, { ...GROUP, id: -1 }), /not connected/);
  assert.equal(await accessTo(db, id, 'keno'), 'ASKED');
  assert.equal(await tap(no.callback_data), undefined);
  assert.equal(await accessTo(db, id, 'keno'), 'REFUSED');
  assert.match(edits()[0].body.text, /REFUSED by Boss/);
  assert.match(await tap(yes.callback_data), /already been approved or refused/);
  assert.equal(await accessTo(db, id, 'keno'), 'REFUSED');

  await askFor(db, id, ['keno'], NOW);
  await showRequest(db, id, 'keno');
  await tap(yes.callback_data);
  assert.equal(await accessTo(db, id, 'keno'), 'ALLOWED');
  assert.match(edits()[1].body.text, /APPROVED by Boss/);
  assert.match((await readLog(db, 1))[0].action, /Approved Corner_Shop for Keno/);

  // Decided on the site: the message in the group says so too.
  await setAccess(db, admin, NOW, id, 'keno', false);
  await askFor(db, id, ['keno'], NOW);
  await showRequest(db, id, 'keno');
  await setAccess(db, admin, NOW, id, 'keno', true, true);
  await closeRequest(db, id, 'keno', 'Boss');
  assert.equal(edits().length, 3);
  for (const data of ['keno:x:yes', 'keno::yes', 'keno:999:yes']) await tap(data);
});

test('a new group starts with the Keno requests that are already waiting', async (t) => {
  const { db, id, calls, bot, admin, start } = await setup(t);
  await askFor(db, id, ['keno'], NOW);
  await showRequest(db, id, 'keno'); // no group yet
  assert.ok(!calls.some((call) => /Keno request from/.test(call.body.text ?? '')));
  await start(connectLink(bot, admin.id, true, NOW), BOSS, GROUP);
  assert.equal(calls.filter((call) => /Keno request from/.test(call.body.text ?? '')).length, 1);
});

test('a horse racing request is shown and decided in the group the same way', async (t) => {
  const { db, id, last, tap } = await connected(t);
  await askFor(db, id, ['horses'], NOW);
  await showRequest(db, id, 'horses');
  assert.match(last().body.text, /^Horse racing request from Corner_Shop\nThey want to sell tickets for horse races/);
  const [yes] = last().body.reply_markup.inline_keyboard[0];
  assert.equal(yes.callback_data, `horses:${id}:yes`);
  assert.equal(await tap(yes.callback_data), undefined);
  assert.equal(await accessTo(db, id, 'horses'), 'ALLOWED');
  assert.equal(await accessTo(db, id, 'keno'), 'NONE');
});

test('a withdrawal shows in the group, and an admin marks it paid there after saying yes twice', async (t) => {
  const { db, id, calls, last, tap, balance } = await connected(t);
  await db.run('UPDATE users SET balance = 20000_00 WHERE id = $1', id);
  const buttons = () => calls.filter((c) => c.method === 'editMessageReplyMarkup').at(-1)!.body.reply_markup.inline_keyboard.flat().map((b: any) => b.text);
  const w = await requestWithdrawal(db, id, { method: 'telebirr', account: '0911223344', credits: 10_000_00 }, NOW);
  await showWithdrawal(db, w);
  const shown = last().body;
  assert.equal(last().method, 'sendMessage');
  assert.match(shown.text, /^Withdrawal \d+ from Corner_Shop\nSend 2,000\.00 birr by Telebirr to 0911223344\n10,000\.00 credits were taken/);
  assert.deepEqual(shown.reply_markup.inline_keyboard.flat().map((b: any) => b.text), ['Paid: I sent 2,000.00 birr', 'Refuse']);

  assert.equal(await tap(`wpaid:${w}`), undefined);
  assert.deepEqual(buttons(),
    ['Yes, I sent 2,000.00 birr to 0911223344', 'Yes, and give the transaction ID', 'Back']);
  assert.equal((await listWithdrawals(db, { id: w }, 1))[0].status, 'PENDING'); // one tap is not enough

  assert.match(await tap(`wsent:${w}`, 666), /Only admins/);
  await tap(`wsent:${w}`);
  const [paid] = await listWithdrawals(db, { id: w }, 1);
  assert.deepEqual([paid.status, paid.decidedBy], ['PAID', 'Boss']);
  assert.equal(await balance(), 10_000_00);
  const edit = calls.filter((c) => c.method === 'editMessageText').at(-1)!.body;
  assert.match(edit.text, /PAID by Boss\.$/);
  assert.equal(edit.reply_markup, undefined);
  assert.match(await tap(`wsent:${w}`), /already been paid/);
});

test('a withdrawal refused in the group gives the credits back, with a reason from the list or typed', async (t) => {
  const { db, id, calls, last, tap, reply, balance } = await connected(t);
  await db.run('UPDATE users SET balance = 20000_00 WHERE id = $1', id);
  const buttons = () => calls.filter((c) => c.method === 'editMessageReplyMarkup').at(-1)!.body.reply_markup.inline_keyboard.flat().map((b: any) => b.text);
  const asked = () => calls.filter((c) => c.method === 'sendMessage' && c.body.reply_markup?.force_reply).at(-1)!.body.text;
  const ask = async () => {
    const w = await requestWithdrawal(db, id, { method: 'cbe', account: '1000123456789', credits: 5_000_00 }, NOW);
    await showWithdrawal(db, w);
    return w;
  };
  const first = await ask();
  await tap(`wno:${first}`);
  assert.deepEqual(buttons(),
    ['The account number is wrong', 'The name on the account does not match', 'Asked for by mistake', 'Another reason', 'Back']);
  await tap(`wfor:${first}:0`);
  assert.equal((await listWithdrawals(db, { id: first }, 1))[0].note, 'The account number is wrong');
  assert.equal(await balance(), 20_000_00);
  assert.match(calls.filter((c) => c.method === 'editMessageText').at(-1)!.body.text, /REFUSED by Boss\. The account number is wrong The credits were given back\.$/);

  const second = await ask();
  await tap(`wwhy:${second}`);
  assert.equal(asked(), `Withdrawal ${second}. Reply to this message with the reason for refusing. The player sees it, and gets the credits back.`);
  await reply(asked(), 'Call me first', 666);
  assert.match(last().body.text, /Only admins/);
  assert.equal((await listWithdrawals(db, { id: second }, 1))[0].status, 'PENDING');
  await reply(asked(), 'Call me first');
  assert.equal((await listWithdrawals(db, { id: second }, 1))[0].note, 'Call me first');
  assert.equal(await balance(), 20_000_00);

  // A transaction ID typed as a reply marks it paid with that ID.
  const third = await ask();
  await tap(`wref:${third}`);
  await reply(asked(), ' ft 123 abc ');
  const [paid] = await listWithdrawals(db, { id: third }, 1);
  assert.deepEqual([paid.status, paid.reference], ['PAID', 'FT123ABC']);
  assert.equal(last().body.text, 'Done.');
});

test('a withdrawal decided on the site or cancelled by the player loses its buttons in the group', async (t) => {
  const { db, id, admin, calls, tap } = await connected(t);
  await db.run('UPDATE users SET balance = 20000_00 WHERE id = $1', id);
  const edits = () => calls.filter((c) => c.method === 'editMessageText');
  const cancelled = await requestWithdrawal(db, id, { method: 'telebirr', account: '0911223344', credits: 1_000_00 }, NOW);
  await showWithdrawal(db, cancelled);
  await cancelWithdrawal(db, id, cancelled, NOW);
  await closeWithdrawal(db, cancelled);
  assert.match(edits().at(-1)!.body.text, /CANCELLED by the player/);
  assert.match(await tap(`wsent:${cancelled}`), /already been paid, refused or cancelled/);

  const paid = await requestWithdrawal(db, id, { method: 'telebirr', account: '0911223344', credits: 1_000_00 }, NOW);
  await showWithdrawal(db, paid);
  await markWithdrawalPaid(db, admin, NOW, paid, 'abc');
  await closeWithdrawal(db, paid, admin.name);
  assert.match(edits().at(-1)!.body.text, /PAID by Boss\. Transaction ABC\.$/);
  // Nothing is sent for one that is no longer waiting.
  const before = calls.length;
  await showWithdrawal(db, paid);
  assert.equal(calls.length, before);
});
