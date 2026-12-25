// The draws of Bingo. Worked out from a secret and the number of the draw, and kept as they were once a bet is on them.
// They share the draws table with Keno and Spin; their numbers start at FIRST_BINGO.
import { createHmac } from 'node:crypto';
import { BALLS, bingoPays, DRAWN } from './bingo-rules.ts';
import { raceSecret, type Queries } from './db.ts';
import { randomFrom, sha256 } from './racing.ts';

export type BingoDraw = {
  id: number;
  /** The balls in the order they come out. */
  numbers: number[];
  /** What a card pays by lines completed. See bingoPays. */
  pays: number[];
  seed: string;
  /** Set when the system picked the result in test mode, on a copy of the site that is not the live one. */
  test?: boolean;
  /** SHA-256 of the seed. Shown before the draw; the seed is shown once it is over. */
  hash: string;
};

/** What an admin can change about Bingo. Money is in whole cents. */
export type BingoRules = {
  open: boolean;
  /** What the house keeps, in percent. */
  share: number;
  maxStake: number;
};
export const DEFAULT_BINGO: BingoRules = { open: true, share: 15, maxStake: 10_000 };

export async function getBingoRules(db: Queries): Promise<BingoRules> {
  const row = await db.get("SELECT value FROM settings WHERE key = 'bingo'");
  return { ...DEFAULT_BINGO, ...(row ? JSON.parse(String(row.value)) : {}) };
}

export async function saveBingoRules(db: Queries, rules: BingoRules) {
  await db.run("INSERT INTO settings VALUES ('bingo', $1) ON CONFLICT (key) DO UPDATE SET value = $1", JSON.stringify(rules));
}

export function createBingo(id: number, secret: string, share: number): BingoDraw {
  const seed = createHmac('sha256', secret).update(`bingo:${id}`).digest('hex');
  const random = randomFrom(seed);
  const left = Array.from({ length: BALLS }, (_, i) => i + 1);
  const numbers = Array.from({ length: DRAWN }, () => left.splice(Math.floor(random() * left.length), 1)[0]);
  return { id, numbers, pays: bingoPays(share), seed, hash: sha256(seed) };
}

/** Draws by their ids, as they were offered. */
export async function getBingos(db: Queries, ids: number[]): Promise<Map<number, BingoDraw>> {
  if (ids.length === 0) return new Map();
  const kept = new Map(
    (await db.all('SELECT id, data FROM draws WHERE id = ANY($1)', ids)).map((row) => [Number(row.id), String(row.data)]),
  );
  const secret = await raceSecret(db);
  const { share } = await getBingoRules(db);
  return new Map(ids.map((id) => {
    const data = kept.get(id);
    return [id, data ? JSON.parse(data) : createBingo(id, secret, share)];
  }));
}

export const getBingo = async (db: Queries, id: number) => (await getBingos(db, [id])).get(id)!;

/** Saves the draw as it was offered, the first time that matters. */
export async function keepBingo(db: Queries, draw: BingoDraw) {
  await db.run('INSERT INTO draws (id, data) VALUES ($1, $2) ON CONFLICT DO NOTHING', draw.id, JSON.stringify(draw));
}
