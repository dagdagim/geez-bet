// The draws of Keno. Worked out from a secret and the number of the draw, and kept as they were once a bet is on them.
import { createHmac } from 'node:crypto';
import { raceSecret, type Queries } from './db.ts';
import { DRAWN, NUMBERS, payTable } from './keno-rules.ts';
import { randomFrom, sha256 } from './racing.ts';

export type Draw = {
  id: number;
  /** In the order they come out. */
  numbers: number[];
  /** What each bet pays. See payTable. */
  pays: number[][];
  seed: string;
  /** Set when the system picked the result in test mode, on a copy of the site that is not the live one. */
  test?: boolean;
  /** SHA-256 of the seed. Shown before the draw; the seed is shown once it is over. */
  hash: string;
};

/** What an admin can change about Keno. Money is in whole cents. */
export type KenoRules = {
  /** Whether it can be bet on. */
  open: boolean;
  /** What the house keeps, in percent. */
  share: number;
  maxStake: number;
};
export const DEFAULT_KENO: KenoRules = { open: true, share: 15, maxStake: 10_000 };

export async function getKenoRules(db: Queries): Promise<KenoRules> {
  const row = await db.get("SELECT value FROM settings WHERE key = 'keno'");
  return { ...DEFAULT_KENO, ...(row ? JSON.parse(String(row.value)) : {}) };
}

export async function saveKenoRules(db: Queries, rules: KenoRules) {
  await db.run(
    "INSERT INTO settings VALUES ('keno', $1) ON CONFLICT (key) DO UPDATE SET value = $1", JSON.stringify(rules),
  );
}

export function createDraw(id: number, secret: string, share: number): Draw {
  const seed = createHmac('sha256', secret).update(`keno:${id}`).digest('hex');
  const random = randomFrom(seed);
  const left = Array.from({ length: NUMBERS }, (_, i) => i + 1);
  const numbers = Array.from({ length: DRAWN }, () => left.splice(Math.floor(random() * left.length), 1)[0]);
  return { id, numbers, pays: payTable(share), seed, hash: sha256(seed) };
}

/** Draws by their ids, as they were offered. */
export async function getDraws(db: Queries, ids: number[]): Promise<Map<number, Draw>> {
  if (ids.length === 0) return new Map();
  const kept = new Map(
    (await db.all('SELECT id, data FROM draws WHERE id = ANY($1)', ids)).map((row) => [Number(row.id), String(row.data)]),
  );
  const secret = await raceSecret(db);
  const { share } = await getKenoRules(db);
  return new Map(ids.map((id) => {
    const data = kept.get(id);
    return [id, data ? JSON.parse(data) : createDraw(id, secret, share)];
  }));
}

export const getDraw = async (db: Queries, id: number) => (await getDraws(db, [id])).get(id)!;

/** Saves the draw as it was offered, the first time that matters. */
export async function keepDraw(db: Queries, draw: Draw) {
  await db.run('INSERT INTO draws (id, data) VALUES ($1, $2) ON CONFLICT DO NOTHING', draw.id, JSON.stringify(draw));
}

/** Which of these draws an admin cancelled, with every stake returned. */
export async function voidDraws(db: Queries, ids: number[]) {
  return new Set((await db.all('SELECT id FROM draws WHERE id = ANY($1) AND void', ids)).map((row) => Number(row.id)));
}
