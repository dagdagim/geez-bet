// The spins of the wheel. Worked out from a secret and the number of the spin, and kept as they were once a bet is on them.
// They share the draws table with Keno; their numbers start at FIRST_SPIN.
import { createHmac } from 'node:crypto';
import { raceSecret, type Queries } from './db.ts';
import { randomFrom, sha256 } from './racing.ts';
import { POCKETS, WHEEL } from './spin-rules.ts';

export type Spin = {
  id: number;
  /** Where the ball stopped: 0 to 36. */
  number: number;
  seed: string;
  /** Set when the system picked the result in test mode, on a copy of the site that is not the live one. */
  test?: boolean;
  /** SHA-256 of the seed. Shown before the spin; the seed is shown once it is over. */
  hash: string;
};

/** What an admin can change about Spin. Money is in whole cents. */
export type SpinRules = { open: boolean; maxStake: number };
export const DEFAULT_SPIN: SpinRules = { open: true, maxStake: 10_000 };

export async function getSpinRules(db: Queries): Promise<SpinRules> {
  const row = await db.get("SELECT value FROM settings WHERE key = 'spin'");
  return { ...DEFAULT_SPIN, ...(row ? JSON.parse(String(row.value)) : {}) };
}

export async function saveSpinRules(db: Queries, rules: SpinRules) {
  await db.run("INSERT INTO settings VALUES ('spin', $1) ON CONFLICT (key) DO UPDATE SET value = $1", JSON.stringify(rules));
}

export function createSpin(id: number, secret: string): Spin {
  const seed = createHmac('sha256', secret).update(`spin:${id}`).digest('hex');
  const random = randomFrom(seed);
  return { id, number: WHEEL[Math.floor(random() * POCKETS)], seed, hash: sha256(seed) };
}

/** Spins by their ids. */
export async function getSpins(db: Queries, ids: number[]): Promise<Map<number, Spin>> {
  if (ids.length === 0) return new Map();
  const kept = new Map(
    (await db.all('SELECT id, data FROM draws WHERE id = ANY($1)', ids)).map((row) => [Number(row.id), String(row.data)]),
  );
  const secret = await raceSecret(db);
  return new Map(ids.map((id) => {
    const data = kept.get(id);
    return [id, data ? JSON.parse(data) : createSpin(id, secret)];
  }));
}

export const getSpin = async (db: Queries, id: number) => (await getSpins(db, [id])).get(id)!;

/** Saves the spin, the first time a bet is on it. */
export async function keepSpin(db: Queries, spin: Spin) {
  await db.run('INSERT INTO draws (id, data) VALUES ($1, $2) ON CONFLICT DO NOTHING', spin.id, JSON.stringify(spin));
}
