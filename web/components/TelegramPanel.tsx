import { connectTelegram, disconnectTelegram, testTelegram } from '@/app/admin/actions';
import { ActionForm } from '@/components/ActionForm';
import { Waiting } from '@/components/Waiting';
import { getDb } from '@/lib/db';
import { connectLink, getBot, isConnected, type Bot } from '@/lib/telegram';

/** Setting up the Telegram group where payments are decided. Only use it on the server. */
export async function TelegramPanel({ admin }: { admin: number }) {
  const db = await getDb();
  const bot = await getBot(db);
  const ready = bot !== null && bot.group !== null && (await isConnected(db, admin));
  return (
    <section className="panel">
      <h2>Payments and Keno requests in Telegram</h2>
      {!bot && <AddBot />}
      {bot && !ready && <Waiting><Connect bot={bot} admin={admin} /></Waiting>}
      {bot && ready && (
        <>
          <p>New payments and Keno requests go to the group “{bot.groupName}” through @{bot.name}. You can decide on them there.</p>
          <p className="muted">
            Anyone in the group can read them. Only admins who have connected their own Telegram on this page can decide.
          </p>
        </>
      )}
      {bot && (
        <div className="switches">
          {ready && <ActionForm action={testTelegram} button="Send a test message" look="secondary" />}
          <ActionForm
            action={disconnectTelegram} button="Remove the bot" look="danger"
            confirm="Remove the bot? Payments and Keno requests then only show up on this site."
          />
        </div>
      )}
    </section>
  );
}

function AddBot() {
  return (
    <>
      <p>New payments and Keno requests can show up in a Telegram group, with buttons to decide on them.</p>
      <ol className="guide">
        <li>
          In Telegram, open <a href="https://t.me/BotFather" target="_blank" rel="noreferrer">@BotFather</a> and send{' '}
          <strong>/newbot</strong>.
        </li>
        <li>Give the bot a name, then a username that ends in “bot”.</li>
        <li>BotFather answers with a token. Copy it and paste it here. Don’t show it to anyone.</li>
      </ol>
      <ActionForm action={connectTelegram} button="Connect the bot" clears className="fields">
        <div className="whole">
          <label htmlFor="token">Bot token</label>
          <input id="token" name="token" autoComplete="off" spellCheck={false} maxLength={100} required />
        </div>
      </ActionForm>
    </>
  );
}

/** Without a group, the link asks for one. After that it connects one more admin. */
function Connect({ bot, admin }: { bot: Bot; admin: number }) {
  const first = bot.group === null;
  return (
    <>
      {first ? (
        <p>The bot @{bot.name} is connected. In Telegram, make a group for payments, then open this link and pick it.</p>
      ) : (
        <p>
          New payments go to the group “{bot.groupName}”. To accept or refuse them there, connect your own Telegram: open
          this link and press Start.
        </p>
      )}
      <p className="muted">The link works once, for 15 minutes. Don’t send it to anyone.</p>
      <p>
        <a className="button" href={connectLink(bot, admin, first, Date.now())} target="_blank" rel="noreferrer">
          {first ? 'Pick the group in Telegram' : 'Connect my Telegram'}
        </a>
      </p>
    </>
  );
}
