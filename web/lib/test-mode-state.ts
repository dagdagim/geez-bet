import type { Queries } from './db.ts';

export type TestModeEnv = Record<string, string | undefined>;
export type TestEventKind = 'race' | 'draw';

const HERE = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** Why test mode can't be used on this server, or null if it can. All three locks must be open. */
export function testModeLock(env: TestModeEnv = process.env): string | null {
  if (env.VERCEL) return 'Test mode never works on the live site.';
  if (env.GEEZ_TEST_MODE !== '1') return 'Test mode works only on a copy started with GEEZ_TEST_MODE=1.';
  let host = '';
  try {
    host = new URL(env.DATABASE_URL ?? '').hostname;
  } catch {}
  if (!HERE.has(host)) return 'Test mode works only with a database on this computer, never the live one.';
  return null;
}

/** The live site exposes only a separate-schema sandbox to admins; local copies use the existing lock. */
export function testSandboxAvailable(env: TestModeEnv = process.env) {
  return Boolean(env.VERCEL) || testModeLock(env) === null;
}

/** Whether the switch is on. Off until an admin turns it on, and always off where the locks are shut. */
export async function testModeOn(db: Queries, env: TestModeEnv = process.env) {
  if (testModeLock(env)) return false;
  return (await db.get("SELECT value FROM settings WHERE key = 'test_mode'"))?.value === 'on';
}

/** The isolated sandbox switch is independent from the production test-mode lock. */
export async function testSandboxOn(db: Queries) {
  return (await db.get("SELECT value FROM settings WHERE key = 'test_mode'"))?.value === 'on';
}

/**
 * Marks only events whose first ticket is sold while test mode is on. A marked event stays a test event until it closes,
 * even if the switch is turned off; no ordinary ticket may be added to it while the switch is off.
 */
export async function registerTestEvent(
  db: Queries, kind: TestEventKind, id: number, env: TestModeEnv = process.env, sandbox = false,
): Promise<{ test: boolean; locked: boolean }> {
  const marked = Boolean(await db.get('SELECT 1 FROM test_events WHERE kind = $1 AND id = $2', kind, id));
  const on = sandbox ? await testSandboxOn(db) : await testModeOn(db, env);
  if (!on) return { test: false, locked: marked };
  if (marked) return { test: true, locked: false };

  const hasTickets = await db.get(`SELECT 1 FROM tickets WHERE ${kind}_id = $1 LIMIT 1`, id);
  if (hasTickets) return { test: false, locked: false };

  await db.run('INSERT INTO test_events (kind, id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', kind, id, Date.now());
  return { test: true, locked: false };
}
