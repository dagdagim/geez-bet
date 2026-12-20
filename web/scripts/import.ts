// Moves everything from a database file of the older versions, which used SQLite, into the one at DATABASE_URL:
// npm run import -- data/greyhouse.db
// Stop the site first. The new database must have no accounts yet. The file is only read.
import { DatabaseSync } from 'node:sqlite';
import { getDb } from '../lib/db.ts';

// In an order where rows come after the ones they point to, each with its key.
const TABLES = {
  settings: 'key', users: 'id', races: 'id', programmes: 'first_id', tickets: 'id', bets: 'id', deposits: 'id', admin_log: 'id',
};
const NUMBERED = ['users', 'tickets', 'bets', 'deposits', 'admin_log'];
const FLAGS = ['blocked', 'void', 'cancelled', 'paused'];

const file = process.argv[2];
if (!file) {
  console.error('Usage: npm run import -- <file>');
  process.exit(1);
}
const old = new DatabaseSync(file, { readOnly: true });
if (Number(old.prepare('PRAGMA user_version').get()!.user_version) !== 5) {
  throw new Error('That file is from another version. Open it once with the last version that used SQLite.');
}
const db = await getDb();
await db.transaction(async (db) => {
  if (await db.get('SELECT 1 FROM users')) throw new Error('The new database already has accounts. Nothing was changed.');
  for (const [table, key] of Object.entries(TABLES)) {
    const rows = old.prepare(`SELECT * FROM ${table}`).all();
    for (const row of rows) {
      const columns = Object.keys(row);
      // The new database starts with the standard rules. Where the file has its own, those win.
      await db.run(
        `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')})
         ON CONFLICT (${key}) DO UPDATE SET ${columns.map((column) => `${column} = excluded.${column}`).join(', ')}`,
        ...columns.map((column) => (FLAGS.includes(column) ? row[column] === 1 : row[column])),
      );
    }
    if (rows.length > 0 && NUMBERED.includes(table)) {
      await db.get(`SELECT setval(pg_get_serial_sequence('${table}', 'id'), (SELECT max(id) FROM ${table}))`); // the next new row
    }
    console.log(`${table}: ${rows.length}`);
  }
  const held = 'SELECT coalesce(sum(balance), 0) AS held FROM users';
  if (Number(old.prepare(held).get()!.held) !== (await db.get(held))!.held) {
    throw new Error('The balances don’t match. Nothing was changed.');
  }
});
console.log('Everything was moved. Everyone has to sign in again.');
await db.close();
