// Test events and their automatic results. Only reads, so tickets and results can use it.
import type { Queries } from './db.ts';

export type Kind = 'race' | 'draw';

export type TestPick = { kind: Kind; id: number; chosen: string; admin: string; at: number };

export async function listTestPicks(db: Queries, limit = 30): Promise<TestPick[]> {
  const rows = await db.all('SELECT * FROM test_picks ORDER BY at DESC, n DESC LIMIT $1', limit);
  return rows.map((row) => ({
    kind: row.kind as Kind, id: Number(row.id), chosen: String(row.chosen), admin: String(row.admin), at: Number(row.at),
  }));
}

/** Which of these races or draws are test events or have a test result. */
export async function testIds(db: Queries, kind: Kind, ids: number[]) {
  if (ids.length === 0) return new Set<number>();
  return new Set((await db.all(
    `SELECT id FROM test_events WHERE kind = $1 AND id = ANY($2)
     UNION SELECT id FROM test_picks WHERE kind = $1 AND id = ANY($2)`,
    kind, ids,
  )).map((r) => Number(r.id)));
}
