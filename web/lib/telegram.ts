// Payments and requests to sell horse races or Keno, in a Telegram group. A bot shows each one there, and admins decide with buttons.
// Only people who have connected their Telegram to an admin account can decide, whoever else is in the group.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { acceptDeposit, act, AdminError, refuseDeposit, setAccess } from './admin.ts';
import type { Db, Queries } from './db.ts';
import { CREDITS_PER_BIRR, imageType, PROMOTION_CREDITS_PER_BIRR, listDeposits, readScreenshot, type Deposit } from './deposits.ts';
import { credits, parseStake } from './format.ts';
import { requestOf, waitingRequests, type GameRequest } from './game-access.ts';
import { GAMES, isGame, type Game } from './games.ts';
import { listWithdrawals, markWithdrawalPaid, METHODS, refuseWithdrawal, type Withdrawal } from './withdrawals.ts';

type Admin = { id: number; name: string };
export type Bot = {
  token: string;
  /** Its username, without the @. */
  name: string;
  /** Telegram sends this along, so that nobody else can pretend to be Telegram. It also signs the links. */
  secret: string;
  group: number | null;
  groupName: string;
};

// ------------------------------------------------------------------ talking to Telegram

class TelegramError extends Error {}

async function call(token: string, method: string, body: Record<string, unknown> | FormData = {}) {
  const form = body instanceof FormData;
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: form ? undefined : { 'Content-Type': 'application/json' },
    body: form ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const answer = (await response.json()) as { ok: boolean; result: any; description?: string };
  if (!answer.ok) throw new TelegramError(answer.description ?? 'no reason given');
  return answer.result;
}

/** For messages that the work doesn't depend on. */
async function attempt(work: Promise<unknown>) {
  try {
    await work;
  } catch (error) {
    console.error('Telegram:', error instanceof Error ? error.message : error);
  }
}

// ------------------------------------------------------------------ setting up

export async function getBot(db: Queries): Promise<Bot | null> {
  const row = await db.get("SELECT value FROM settings WHERE key = 'telegram'");
  return row ? JSON.parse(String(row.value)) : null;
}

async function saveBot(db: Queries, bot: Bot) {
  await db.run(
    "INSERT INTO settings VALUES ('telegram', $1) ON CONFLICT (key) DO UPDATE SET value = $1", JSON.stringify(bot),
  );
}

/** `site` is the address of this site, where Telegram sends every button press. */
export async function connectBot(db: Db, admin: Admin, now: number, token: string, site: string) {
  if (!/^\d{5,15}:[\w-]{30,60}$/.test(token)) {
    throw new AdminError('That is not a bot token. BotFather gives you one such as 123456789:AAH… when you make a bot.');
  }
  const secret = randomBytes(32).toString('base64url');
  let name: string;
  try {
    name = (await call(token, 'getMe')).username;
    await call(token, 'setWebhook', {
      url: `${site}/telegram`, secret_token: secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true,
    });
  } catch (error) {
    if (error instanceof TelegramError) throw new AdminError(`Telegram said no: ${error.message}.`);
    console.error(error);
    throw new AdminError('Could not reach Telegram. Try again in a minute.');
  }
  return act(db, admin, now, async (db) => {
    await saveBot(db, { token, name, secret, group: null, groupName: '' });
    return `Connected the Telegram bot @${name}.`;
  });
}

export async function removeBot(db: Db, admin: Admin, now: number) {
  const bot = await getBot(db);
  if (!bot) throw new AdminError('No bot is connected.');
  await attempt(call(bot.token, 'deleteWebhook'));
  return act(db, admin, now, async (db) => {
    await db.run("DELETE FROM settings WHERE key = 'telegram'");
    return `Removed the Telegram bot @${bot.name}.`;
  });
}

export async function sendTest(db: Queries) {
  const bot = await getBot(db);
  if (!bot?.group) throw new AdminError('Connect a group first.');
  try {
    await call(bot.token, 'sendMessage', { chat_id: bot.group, text: 'This is a test. New payments and requests to sell games will show up here.' });
  } catch (error) {
    throw new AdminError(`The message did not arrive: ${error instanceof Error ? error.message : 'no answer'}.`);
  }
  return 'Sent. Look in the group.';
}

const LINK_LASTS = 15 * 60_000;
const sign = (bot: Bot, text: string) => createHmac('sha256', bot.secret).update(text).digest('hex').slice(0, 32);

/**
 * A link that connects the Telegram account of whoever opens it to this admin. With `group` it also asks for a group
 * to show payments in. It works once, as anyone in the group can read it afterwards.
 */
export function connectLink(bot: Bot, userId: number, group: boolean, now: number) {
  const text = `${group ? 'g' : 'a'}-${userId}-${now}`;
  return `https://t.me/${bot.name}?${group ? 'startgroup' : 'start'}=${text}-${sign(bot, text)}`;
}

/** The admin whose Telegram account this is. */
async function adminOf(db: Queries, telegram: number): Promise<Admin | null> {
  const row = await db.get("SELECT id, name FROM users WHERE telegram = $1 AND role = 'admin' AND NOT blocked", telegram);
  return row ? { id: Number(row.id), name: String(row.name) } : null;
}

export const isConnected = async (db: Queries, userId: number) =>
  (await db.get('SELECT 1 FROM users WHERE id = $1 AND telegram IS NOT NULL', userId)) !== undefined;

/** Uses a link from connectLink. Returns what to answer. */
async function connect(db: Db, code: string, message: any, now: number) {
  const bot = (await getBot(db))!;
  const [kind, userId, at, signature] = code.split('-');
  const right = sign(bot, `${kind}-${userId}-${at}`);
  const valid = signature?.length === right.length && timingSafeEqual(Buffer.from(signature), Buffer.from(right));
  if (!valid || now - Number(at) > LINK_LASTS) return 'That link is too old. Open Settings on the admin site for a new one.';
  if (!message.from || message.from.is_bot) return 'Turn off “Remain anonymous” for yourself in this group, then use a new link.';
  const group = kind === 'g';
  if (group !== (message.chat.type !== 'private')) return 'That link is for another kind of chat. Open Settings on the admin site for a new one.';
  return db.transaction(async (db) => {
    const row = await db.get("SELECT name FROM users WHERE id = $1 AND role = 'admin' AND NOT blocked AND telegram_at < $2", userId, at);
    if (!row) return 'That link has been used. Open Settings on the admin site for a new one.';
    await db.run('UPDATE users SET telegram = NULL WHERE telegram = $1', message.from.id);
    await db.run('UPDATE users SET telegram = $1, telegram_at = $2 WHERE id = $3', message.from.id, at, userId);
    let action = 'Connected their Telegram account.';
    if (group) {
      const groupName = String(message.chat.title ?? 'group').slice(0, 100);
      await saveBot(db, { ...bot, group: message.chat.id, groupName });
      action = `Connected their Telegram account and the group “${groupName}”.`;
    }
    await db.run('INSERT INTO admin_log (at, admin, action) VALUES ($1, $2, $3)', now, row.name, action);
    return `Connected to the GreyHouse admin ${row.name}. ${group ? 'New payments and requests to sell games will show up here.' : 'You can now decide in the group.'}`;
  });
}

// ------------------------------------------------------------------ showing payments

type Button = [label: string, data: string];
const keyboard = (...rows: Button[][]) => ({
  inline_keyboard: rows.map((row) => row.map(([text, callback_data]) => ({ text, callback_data }))),
});

const REASONS = ['The money has not arrived', 'The transaction ID is wrong', 'This payment was already used'];

const firstButtons = (d: Deposit) =>
  keyboard(
    [[`Accept ${credits(d.amount)} birr`, `${d.reference ? 'sure' : 'id'}:${d.id}`]],
    [['Other amount', `sum:${d.id}`], ['Refuse', `no:${d.id}`]],
  );

const getDeposit = async (db: Queries, id: number) => (await listDeposits(db, { id }, 1)).at(0);

function describe(d: Deposit, by?: string) {
  const lines = [
    `Payment ${d.id} from ${d.player}`,
    `${d.method}: ${credits(d.amount)} birr, for ${credits(d.amount * d.rate)} credits${d.rate === CREDITS_PER_BIRR ? '' : ' (promotion)'}`,
    `Transaction ID: ${d.reference ?? 'not given, see the screenshot'}`,
  ];
  if (d.paidTo) lines.push(`Paid into: ${d.paidTo}`);
  if (d.status === 'PENDING') {
    if (d.sameAs) lines.push('', `WARNING: ${d.sameAs} sent the same transaction ID.`);
    lines.push('', `Find the money in your ${d.method} account before you accept.`);
  } else {
    const who = by ? ` by ${by}` : '';
    lines.push('', d.status === 'ACCEPTED' ? `ACCEPTED${who}. Added ${credits(d.credited)} credits.` : `REFUSED${who}. ${d.note}`);
  }
  return lines.join('\n');
}

/** Shows a new payment in the group, if there is one. */
export async function showDeposit(db: Db, id: number) {
  const bot = await getBot(db);
  const deposit = bot?.group ? await getDeposit(db, id) : undefined;
  if (!bot?.group || deposit?.status !== 'PENDING') return;
  const group = bot.group;
  const [text, buttons] = [describe(deposit), firstButtons(deposit)];
  const picture = await readScreenshot(db, id, { id: 0, role: 'admin' });
  const sendFile = (method: 'sendPhoto' | 'sendDocument', field: string) => {
    const type = imageType(picture!) ?? 'image/jpeg';
    const form = new FormData();
    form.set('chat_id', String(group));
    form.set('caption', text);
    form.set('reply_markup', JSON.stringify(buttons));
    form.set(field, new Blob([picture!], { type }), `payment-${id}.${type.slice(6)}`);
    return call(bot.token, method, form);
  };
  await attempt((async () => {
    const sent = picture
      ? await sendFile('sendPhoto', 'photo').catch(() => sendFile('sendDocument', 'document')) // very long pictures are no photo
      : await call(bot.token, 'sendMessage', { chat_id: group, text, reply_markup: buttons });
    await db.run('UPDATE deposits SET telegram_chat = $1, telegram_message = $2 WHERE id = $3', group, sent.message_id, id);
    // An admin may have decided on the site while this was on its way.
    if ((await getDeposit(db, id))?.status !== 'PENDING') await closeDeposit(db, id);
  })());
}

/** Takes the buttons away once someone has decided, and says what was decided. */
export async function closeDeposit(db: Queries, id: number, by?: string) {
  const bot = await getBot(db);
  const place = await db.get('SELECT telegram_chat, telegram_message FROM deposits WHERE id = $1 AND telegram_message IS NOT NULL', id);
  if (!bot || !place) return;
  const deposit = (await getDeposit(db, id))!;
  const text = describe(deposit, by);
  await attempt(call(bot.token, deposit.screenshot ? 'editMessageCaption' : 'editMessageText', {
    chat_id: place.telegram_chat, message_id: place.telegram_message, [deposit.screenshot ? 'caption' : 'text']: text,
  }));
}

// ------------------------------------------------------------------ showing withdrawals

const WITHDRAWAL_REASONS = ['The account number is wrong', 'The name on the account does not match', 'Asked for by mistake'];

const getWithdrawal = async (db: Queries, id: number) => (await listWithdrawals(db, { id }, 1)).at(0);

const withdrawalButtons = (w: Withdrawal) =>
  keyboard([[`Paid: I sent ${credits(w.birr)} birr`, `wpaid:${w.id}`]], [['Refuse', `wno:${w.id}`]]);

function describeWithdrawal(w: Withdrawal, by?: string) {
  const lines = [
    `Withdrawal ${w.id} from ${w.player}`,
    `Send ${credits(w.birr)} birr by ${METHODS[w.method]} to ${w.account}`,
    `${credits(w.credits)} credits were taken from the account.`,
    '',
  ];
  const who = by ? ` by ${by}` : '';
  if (w.status === 'PENDING') lines.push('Send the money from your own account first, then tap Paid.');
  else if (w.status === 'PAID') lines.push(`PAID${who}.${w.reference ? ` Transaction ${w.reference}.` : ''}`);
  else if (w.status === 'REFUSED') lines.push(`REFUSED${who}. ${w.note} The credits were given back.`);
  else lines.push('CANCELLED by the player. The credits were given back.');
  return lines.join('\n');
}

/** Shows a new withdrawal in the group, if there is one, with buttons to mark it paid or refuse it. */
export async function showWithdrawal(db: Db, id: number) {
  const bot = await getBot(db);
  const w = bot?.group ? await getWithdrawal(db, id) : undefined;
  if (!bot?.group || w?.status !== 'PENDING') return;
  const group = bot.group;
  await attempt((async () => {
    const sent = await call(bot.token, 'sendMessage', { chat_id: group, text: describeWithdrawal(w), reply_markup: withdrawalButtons(w) });
    await db.run('UPDATE withdrawals SET telegram_chat = $1, telegram_message = $2 WHERE id = $3', group, sent.message_id, id);
    // It may have been decided or cancelled while this was on its way.
    if ((await getWithdrawal(db, id))?.status !== 'PENDING') await closeWithdrawal(db, id);
  })());
}

/** Takes the buttons away once it is paid, refused or cancelled, and says which. */
export async function closeWithdrawal(db: Queries, id: number, by?: string) {
  const bot = await getBot(db);
  const place = await db.get('SELECT telegram_chat, telegram_message FROM withdrawals WHERE id = $1 AND telegram_message IS NOT NULL', id);
  const w = await getWithdrawal(db, id);
  if (!bot || !place || !w || w.status === 'PENDING') return;
  await attempt(call(bot.token, 'editMessageText', {
    chat_id: place.telegram_chat, message_id: place.telegram_message, text: describeWithdrawal(w, w.decidedBy ?? by),
  }));
}

// ------------------------------------------------------------------ showing requests to sell a game

function describeRequest({ name, phone, game, access }: GameRequest, by?: string) {
  const lines = [`${GAMES[game].name} request from ${name}`, `They want to sell ${GAMES[game].selling} at their place.`];
  if (phone) lines.push(`Phone: ${phone}`);
  if (access !== 'ASKED') lines.push('', `${access === 'ALLOWED' ? 'APPROVED' : 'REFUSED'}${by ? ` by ${by}` : ''}.`);
  return lines.join('\n');
}

/** Shows a place's request in the group, if there is one. */
export async function showRequest(db: Db, userId: number, game: Game) {
  const bot = await getBot(db);
  const place = bot?.group ? await requestOf(db, userId, game) : undefined;
  if (!bot?.group || place?.access !== 'ASKED') return;
  const group = bot.group;
  await attempt((async () => {
    // The game comes first, so that taps on Keno requests sent before there were horse races still work.
    const buttons = keyboard([['Approve', `${game}:${userId}:yes`], ['Refuse', `${game}:${userId}:no`]]);
    const sent = await call(bot.token, 'sendMessage', { chat_id: group, text: describeRequest(place), reply_markup: buttons });
    await db.run(
      'UPDATE game_access SET telegram_chat = $1, telegram_message = $2 WHERE user_id = $3 AND game = $4',
      group, sent.message_id, userId, game,
    );
    // An admin may have decided on the site while this was on its way.
    if ((await requestOf(db, userId, game))?.access !== 'ASKED') await closeRequest(db, userId, game);
  })());
}

/** Takes the buttons away once someone has decided, and says what was decided. Later changes leave it as it is. */
export async function closeRequest(db: Queries, userId: number, game: Game, by?: string) {
  const bot = await getBot(db);
  const place = await requestOf(db, userId, game);
  const at = await db.get(
    'SELECT telegram_chat, telegram_message FROM game_access WHERE user_id = $1 AND game = $2 AND telegram_message IS NOT NULL',
    userId, game,
  );
  if (!bot || !place || !at) return;
  await db.run('UPDATE game_access SET telegram_chat = NULL, telegram_message = NULL WHERE user_id = $1 AND game = $2', userId, game);
  await attempt(call(bot.token, 'editMessageText', {
    chat_id: at.telegram_chat, message_id: at.telegram_message, text: describeRequest(place, by),
  }));
}

// ------------------------------------------------------------------ what people do in Telegram

const NOT_ADMIN = 'Only admins can decide. To connect yourself, open Settings on the admin site.';

/** Everything Telegram tells the bot comes through here. */
export async function handleUpdate(db: Db, update: any, now: number) {
  const bot = await getBot(db);
  if (!bot) return;
  if (update.callback_query) return handleTap(db, bot, update.callback_query, now);
  const { message } = update;
  if (!message) return;
  // Telegram gives a group a new number when it grows.
  if (message.migrate_to_chat_id && message.chat.id === bot.group) return saveBot(db, { ...bot, group: message.migrate_to_chat_id });

  const say = (text: string) =>
    attempt(call(bot.token, 'sendMessage', { chat_id: message.chat.id, text, reply_parameters: { message_id: message.message_id, allow_sending_without_reply: true } }));
  const text = String(message.text ?? '').trim();
  const start = /^\/start(?:@\w+)? (\S+)$/.exec(text);
  if (start) {
    await say(await connect(db, start[1], message, now));
    const connected = (await getBot(db))?.group;
    if (connected === bot.group) return;
    // A new group starts with what is already waiting.
    for (const { id } of await listDeposits(db, { waiting: true }, 20)) await showDeposit(db, id);
    for (const { id } of await listWithdrawals(db, { waiting: true }, 20)) await showWithdrawal(db, id);
    for (const { id, game } of (await waitingRequests(db)).slice(0, 20)) await showRequest(db, id, game);
    return;
  }

  const question = message.reply_to_message;
  if (!text || message.chat.id !== bot.group || String(question?.from?.id) !== bot.token.split(':')[0]) return;
  const withdrawal = /^Withdrawal (\d+)\. Reply to this message with (.*)/.exec(question.text ?? '');
  const asked = /^Payment (\d+)\. Reply to this message with (.*)/.exec(question.text ?? '');
  if (!asked && !withdrawal) return;
  const admin = await adminOf(db, message.from?.id ?? 0);
  if (!admin) return say(NOT_ADMIN);
  if (withdrawal) {
    const id = Number(withdrawal[1]);
    try {
      if (withdrawal[2].includes('reason')) await refuseWithdrawal(db, admin, now, id, text.slice(0, 200));
      else await markWithdrawalPaid(db, admin, now, id, text);
    } catch (error) {
      if (!(error instanceof AdminError)) throw error;
      return say(error.message);
    }
    await closeWithdrawal(db, id, admin.name);
    return say('Done.');
  }
  if (!asked) return;
  const id = Number(asked[1]);
  try {
    if (asked[2].includes('reason')) await refuseDeposit(db, admin, now, id, text.slice(0, 200));
    else {
      const deposit = await getDeposit(db, id);
      if (!deposit) return;
      let [reference, amount] = [text, deposit.amount];
      if (asked[2].includes('birr')) {
        const words = text.replaceAll(',', '').split(/\s+/);
        amount = parseStake(words.pop()!) ?? NaN;
        reference = words.join('') || deposit.reference || '';
      }
      await acceptDeposit(db, admin, now, id, amount, reference);
    }
  } catch (error) {
    if (!(error instanceof AdminError)) throw error;
    return say(error.message);
  }
  await closeDeposit(db, id, admin.name);
  await say('Done.');
}

async function handleTap(db: Db, bot: Bot, tap: any, now: number) {
  const answer = (text?: string) =>
    attempt(call(bot.token, 'answerCallbackQuery', { callback_query_id: tap.id, text: text?.slice(0, 200), show_alert: Boolean(text) }));
  const chat = tap.message?.chat.id;
  if (chat === undefined || chat !== bot.group) return answer('This group is not connected any more.');
  const admin = await adminOf(db, tap.from.id);
  if (!admin) return answer(NOT_ADMIN);

  const [what, number, choice] = String(tap.data).split(':');
  const id = Number(number);
  if (isGame(what)) {
    if (!Number.isSafeInteger(id)) return answer();
    try {
      await setAccess(db, admin, now, id, what, choice === 'yes', true);
    } catch (error) {
      if (!(error instanceof AdminError)) throw error;
      await closeRequest(db, id, what);
      return answer(error.message);
    }
    await closeRequest(db, id, what, admin.name);
    return answer();
  }
  if (WITHDRAWAL_TAPS.has(what)) return tapWithdrawal(db, bot, tap, admin, what, id, choice, now, answer);
  const deposit = Number.isSafeInteger(id) ? await getDeposit(db, id) : undefined;
  if (!deposit) return answer('That payment no longer exists.');
  if (deposit.status !== 'PENDING') {
    await closeDeposit(db, id);
    return answer('That payment has already been accepted or refused.');
  }
  const show = (reply_markup: object) =>
    attempt(call(bot.token, 'editMessageReplyMarkup', { chat_id: chat, message_id: tap.message.message_id, reply_markup }));
  const ask = (wanted: string) =>
    attempt(call(bot.token, 'sendMessage', {
      chat_id: chat, text: `Payment ${id}. Reply to this message with ${wanted}`, reply_markup: { force_reply: true },
      reply_parameters: { message_id: tap.message.message_id, allow_sending_without_reply: true },
    }));
  const back: Button[] = [['Back', `back:${id}`]];

  try {
    if (what === 'sure') {
      // The promotion's button goes first while the payment was sent during one.
      const usual: Button = [`Yes: add ${credits(deposit.amount * CREDITS_PER_BIRR)} credits`, `yes:${id}:${CREDITS_PER_BIRR}`];
      const promo: Button = [
        `Yes, promotion ${PROMOTION_CREDITS_PER_BIRR}×: add ${credits(deposit.amount * PROMOTION_CREDITS_PER_BIRR)} credits`,
        `yes:${id}:${PROMOTION_CREDITS_PER_BIRR}`,
      ];
      await show(keyboard(...(deposit.rate === CREDITS_PER_BIRR ? [[usual], [promo]] : [[promo], [usual]]), back));
    } else if (what === 'no') {
      await show(keyboard(...REASONS.map((reason, i): Button[] => [[reason, `for:${id}:${i}`]]), [['Another reason', `why:${id}`]], back));
    } else if (what === 'back') await show(firstButtons(deposit));
    else if (what === 'id') await ask('the transaction ID from the screenshot.');
    else if (what === 'why') await ask('the reason for refusing. The player sees it.');
    else if (what === 'sum') {
      await ask(deposit.reference
        ? 'the birr that arrived, such as 450.'
        : 'the transaction ID and the birr that arrived, such as CJK5ABC123 450.');
    } else if (what === 'yes') {
      const promotion = choice ? Number(choice) === PROMOTION_CREDITS_PER_BIRR : undefined;
      await acceptDeposit(db, admin, now, id, deposit.amount, deposit.reference ?? '', promotion);
      await closeDeposit(db, id, admin.name);
    } else if (what === 'for' && REASONS[Number(choice)]) {
      await refuseDeposit(db, admin, now, id, REASONS[Number(choice)]);
      await closeDeposit(db, id, admin.name);
    }
  } catch (error) {
    if (!(error instanceof AdminError)) throw error;
    return answer(error.message);
  }
  return answer();
}

const WITHDRAWAL_TAPS = new Set(['wpaid', 'wsent', 'wref', 'wno', 'wfor', 'wwhy', 'wback']);

async function tapWithdrawal(
  db: Db, bot: Bot, tap: any, admin: Admin, what: string, id: number, choice: string, now: number,
  answer: (text?: string) => Promise<void>,
) {
  const w = Number.isSafeInteger(id) ? await getWithdrawal(db, id) : undefined;
  if (!w) return answer('That withdrawal no longer exists.');
  if (w.status !== 'PENDING') {
    await closeWithdrawal(db, id);
    return answer('That withdrawal has already been paid, refused or cancelled.');
  }
  const chat = tap.message.chat.id;
  const show = (reply_markup: object) =>
    attempt(call(bot.token, 'editMessageReplyMarkup', { chat_id: chat, message_id: tap.message.message_id, reply_markup }));
  const ask = (wanted: string) =>
    attempt(call(bot.token, 'sendMessage', {
      chat_id: chat, text: `Withdrawal ${id}. Reply to this message with ${wanted}`, reply_markup: { force_reply: true },
      reply_parameters: { message_id: tap.message.message_id, allow_sending_without_reply: true },
    }));
  const back: Button[] = [['Back', `wback:${id}`]];
  try {
    // Paid asks again, so that a slip of the finger doesn't close one that hasn't been sent.
    if (what === 'wpaid') {
      await show(keyboard(
        [[`Yes, I sent ${credits(w.birr)} birr to ${w.account}`, `wsent:${id}`]], [['Yes, and give the transaction ID', `wref:${id}`]], back,
      ));
    } else if (what === 'wno') {
      await show(keyboard(
        ...WITHDRAWAL_REASONS.map((reason, i): Button[] => [[reason, `wfor:${id}:${i}`]]), [['Another reason', `wwhy:${id}`]], back,
      ));
    } else if (what === 'wback') await show(withdrawalButtons(w));
    else if (what === 'wref') await ask('the transaction ID of your transfer.');
    else if (what === 'wwhy') await ask('the reason for refusing. The player sees it, and gets the credits back.');
    else if (what === 'wsent') {
      await markWithdrawalPaid(db, admin, now, id, '');
      await closeWithdrawal(db, id, admin.name);
    } else if (what === 'wfor' && WITHDRAWAL_REASONS[Number(choice)]) {
      await refuseWithdrawal(db, admin, now, id, WITHDRAWAL_REASONS[Number(choice)]);
      await closeWithdrawal(db, id, admin.name);
    }
  } catch (error) {
    if (!(error instanceof AdminError)) throw error;
    return answer(error.message);
  }
  return answer();
}
