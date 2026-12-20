import { timingSafeEqual } from 'node:crypto';
import { getDb } from '@/lib/db';
import { getBot, handleUpdate } from '@/lib/telegram';

/** Telegram calls this for every button press and message that the bot gets. */
export async function POST(request: Request) {
  const db = await getDb();
  const bot = await getBot(db);
  const given = Buffer.from(request.headers.get('x-telegram-bot-api-secret-token') ?? '');
  const secret = Buffer.from(bot?.secret ?? '');
  if (!bot || given.length !== secret.length || !timingSafeEqual(given, secret)) return new Response(null, { status: 404 });
  try {
    await handleUpdate(db, await request.json(), Date.now());
  } catch (error) {
    console.error('Telegram:', error); // and still answer 200, or Telegram sends the same thing over and over
  }
  return new Response(null);
}
