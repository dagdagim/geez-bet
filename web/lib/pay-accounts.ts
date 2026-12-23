// The accounts players send money to: Telebirr, banks and so on, with the name of the account holder.
// The admin adds and changes them in Settings; the changes are in lib/admin.ts, with everything else that goes in the log.
import type { Queries } from './db.ts';

export type PayAccount = { id: number; bank: string; number: string; holder: string };
type Typed = { bank: string; number: string; holder: string };

export const MAX_PAY_ACCOUNTS = 10;

export async function listPayAccounts(db: Queries): Promise<PayAccount[]> {
  const rows = await db.all('SELECT id, bank, number, holder FROM pay_accounts ORDER BY id');
  return rows.map((row) => ({ id: Number(row.id), bank: String(row.bank), number: String(row.number), holder: String(row.holder) }));
}

/** The account tidied up, or what is wrong with it. */
export function readPayAccount(typed: Typed): Typed | string {
  const bank = typed.bank.trim().replace(/\s+/g, ' ');
  const number = typed.number.replace(/[\s-]/g, '');
  const holder = typed.holder.trim().replace(/\s+/g, ' ');
  if (bank.length < 2 || bank.length > 40) return 'Name the bank or wallet, such as Telebirr or CBE.';
  if (!/^\+?\d{6,30}$/.test(number)) return 'Enter the account number with digits only.';
  if (holder.length < 2 || holder.length > 60) return 'Enter the name of the account holder, as the bank shows it.';
  return { bank, number, holder };
}

export const describeAccount = (a: Typed) => `${a.bank} ${a.number}${a.holder ? ` (${a.holder})` : ''}`;
