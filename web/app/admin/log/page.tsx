import type { Metadata } from 'next';
import { Pager, readSearch, type Search } from '@/components/Pager';
import { PAGE, readLog } from '@/lib/admin';
import { getDb } from '@/lib/db';
import { localTime } from '@/lib/format';
import { requireAdmin } from '@/lib/session';

export const metadata: Metadata = { title: 'Log' };

export default async function LogPage({ searchParams }: { searchParams: Search }) {
  await requireAdmin();
  const { page } = await readSearch(searchParams);
  const entries = await readLog(await getDb(), page);
  return (
    <>
      <h1>Log</h1>
      <p className="muted">Everything admins have changed on these pages.</p>
      <section className="panel">
        {entries.length === 0 ? (
          <p className="muted">Nothing has been changed yet.</p>
        ) : (
          <div className="scroll">
            <table className="log">
              <thead><tr><th>When</th><th>Admin</th><th>What</th></tr></thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id}><td>{localTime(entry.at)}</td><td>{entry.admin}</td><td>{entry.action}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager path="/admin/log" page={page} more={entries.length === PAGE} />
      </section>
    </>
  );
}
