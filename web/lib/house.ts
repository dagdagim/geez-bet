// Settings an admin can change at any moment. Money is in whole cents.
import type { Queries } from './db.ts';

export type House = {
  /** Players can place bets. Races run either way. */
  betting: boolean;
  /** New players can create accounts. */
  registration: boolean;
  minStake: number;
  maxStake: number;
  /** Credits that every new account gets for nothing. */
  startBalance: number;
  /** Where players send money to buy credits. Empty for a way of paying that is not in use. */
  telebirr: string;
  cbe: string;
  /** Shown at the top of every page for players. Empty for none. */
  announcement: string;
  /** Payments sent while this is on buy PROMOTION_CREDITS_PER_BIRR credits for each birr. */
  promotion: boolean;
};

export const DEFAULT_HOUSE: House = {
  betting: true,
  registration: true,
  minStake: 100,
  maxStake: 50_000,
  startBalance: 0,
  telebirr: '',
  cbe: '',
  announcement: '',
  promotion: false,
};

export async function getHouse(db: Queries): Promise<House> {
  const row = await db.get("SELECT value FROM settings WHERE key = 'house'");
  return { ...DEFAULT_HOUSE, ...(row ? JSON.parse(String(row.value)) : {}) };
}

export async function saveHouse(db: Queries, change: Partial<House>) {
  const house = JSON.stringify({ ...(await getHouse(db)), ...change });
  await db.run("INSERT INTO settings VALUES ('house', $1) ON CONFLICT (key) DO UPDATE SET value = $1", house);
}
