// Settings an admin can change at any moment. Money is in whole cents.
import type { DatabaseSync } from 'node:sqlite';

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
};

export function getHouse(db: DatabaseSync): House {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'house'").get();
  return { ...DEFAULT_HOUSE, ...(row ? JSON.parse(String(row.value)) : {}) };
}

export function saveHouse(db: DatabaseSync, change: Partial<House>) {
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('house', ?)").run(JSON.stringify({ ...getHouse(db), ...change }));
}
