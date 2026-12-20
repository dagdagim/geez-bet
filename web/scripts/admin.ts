// Makes an account an admin: npm run admin -- <username> [--new-password]
// If there is no such account, it is created. New passwords are random and shown once.
import { createUser, resetPassword } from '../lib/accounts.ts';
import { getDb } from '../lib/db.ts';

const [name, option] = process.argv.slice(2);
if (!name || !/^[A-Za-z0-9_]{3,20}$/.test(name) || (option && option !== '--new-password')) {
  console.error('Usage: npm run admin -- <username> [--new-password]\nUsernames have 3 to 20 letters, numbers or underscores.');
  process.exit(1);
}

const db = await getDb();
const find = () => db.get('SELECT id FROM users WHERE lower(name) = lower($1)', name);
const existed = (await find()) !== undefined;
if (!existed) await createUser(db, name, crypto.randomUUID(), Date.now());
const id = Number((await find())!.id);
await db.run("UPDATE users SET role = 'admin', blocked = false WHERE id = $1", id);
console.log(existed ? `${name} is now an admin.` : `Created the admin ${name}.`);
if (!existed || option) console.log(`Password: ${await resetPassword(db, id)}`);
await db.close();
