import { PGlite } from '@electric-sql/pglite';
import { openDatabase, type Connection, type Db, type Source } from '../lib/db.ts';
import { saveHouse } from '../lib/house.ts';
import type { Selection } from '../lib/sports.ts';
import { sellTicket } from '../lib/tickets.ts';

export const START_BALANCE = 100_000;

/** An empty PostgreSQL inside this process. It has one connection, so transactions wait for each other. */
export const emptyDatabase = async () => openDatabase(await liteSource());

/** The same, before it is opened. Open it again to run steps that were taken off. */
export async function liteSource(): Promise<Source> {
  const lite = await PGlite.create({ parsers: { 20: Number, 1700: Number } });
  const asks: Connection = {
    async query(sql, values) {
      const result = values?.length ? await lite.query(sql, values) : (await lite.exec(sql)).at(-1)!;
      return { rows: result.rows as Record<string, unknown>[], count: result.affectedRows ?? 0 };
    },
  };
  let queue: Promise<unknown> = Promise.resolve();
  return {
    ...asks,
    use(work) {
      const done = queue.then(() => work(asks));
      queue = done.catch(() => {});
      return done;
    },
    close: () => lite.close(),
  };
}

/** One where new accounts get credits to play with. */
export async function testDatabase() {
  const db = await emptyDatabase();
  await saveHouse(db, { startBalance: START_BALANCE });
  return db;
}

/** Sells a ticket with one bet on it. */
export const placeBet = (db: Db, userId: number, raceId: number, selection: Selection, stake: number, now: number) =>
  sellTicket(db, userId, raceId, [{ ...selection, stake }], now);
