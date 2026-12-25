import type { Queries } from './db.ts';

export type TestEventKind = 'race' | 'draw';

/** Whether the switch is on. Off until an admin turns it on. */
export async function testModeOn(db: Queries) {
  return (await db.get("SELECT value FROM settings WHERE key = 'test_mode'"))?.value === 'on';
}

/**
 * Marks only events whose first ticket is sold while test mode is on. A marked event stays a test event until it closes,
 * even if the switch is turned off; no ordinary ticket may be added to it while the switch is off.
 */
export async function registerTestEvent(
  db: Queries, kind: TestEventKind, id: number,
): Promise<{ test: boolean; locked: boolean }> {
  const marked = Boolean(await db.get('SELECT 1 FROM test_events WHERE kind = $1 AND id = $2', kind, id));
  const on = await testModeOn(db);
  if (!on) return { test: false, locked: marked };
  if (marked) return { test: true, locked: false };

  const hasTickets = await db.get(`SELECT 1 FROM tickets WHERE ${kind}_id = $1 LIMIT 1`, id);
  if (hasTickets) return { test: false, locked: false };

  await db.run('INSERT INTO test_events (kind, id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', kind, id, Date.now());
  return { test: true, locked: false };
}
