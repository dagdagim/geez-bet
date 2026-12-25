import { randomBytes } from 'node:crypto';
import { createUser } from './accounts.ts';
import type { Db } from './db.ts';
import { ALL_GAMES } from './games.ts';
import { saveHouse } from './house.ts';

const SHOP_NAME = 'Sandbox_Shop';
const START_BALANCE = 5_000_000;

/** A synthetic shop and its credits exist only in the isolated sandbox schema. */
export async function ensureSandboxShop(db: Db, now: number) {
  return db.transaction(async (tx) => {
    let row = await tx.get('SELECT id FROM users WHERE name = $1', SHOP_NAME);
    if (!row) {
      await saveHouse(tx, { startBalance: START_BALANCE });
      const id = await createUser(tx, SHOP_NAME, randomBytes(24).toString('base64url'), now);
      row = id ? { id } : await tx.get('SELECT id FROM users WHERE name = $1', SHOP_NAME);
    }
    if (!row) throw new Error('Could not create the sandbox shop.');
    const id = Number(row.id);
    await tx.run(
      `INSERT INTO game_access (user_id, game, access)
       SELECT $1, unnest($2::text[]), 'ALLOWED'
       ON CONFLICT (user_id, game) DO UPDATE SET access = 'ALLOWED'`,
      id, ALL_GAMES,
    );
    await tx.run(
      "INSERT INTO settings (key, value) VALUES ('sandbox_shop_id', $1) ON CONFLICT (key) DO UPDATE SET value = $1",
      String(id),
    );
    return id;
  });
}

export async function sandboxShopId(db: Db) {
  const row = await db.get("SELECT value FROM settings WHERE key = 'sandbox_shop_id'");
  return row ? Number(row.value) : null;
}
