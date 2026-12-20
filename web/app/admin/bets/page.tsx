import type { Metadata } from 'next';
import Link from 'next/link';
import { STATUS } from '@/components/BetList';
import { BetTable } from '@/components/BetTable';
import { Pager, readSearch, type Search } from '@/components/Pager';
import { listAllBets, PAGE, STATUSES } from '@/lib/admin';
import { getDb } from '@/lib/db';
import { requireAdmin } from '@/lib/session';

export const metadata: Metadata = { title: 'Bets' };

export default async function BetsPage({ searchParams }: { searchParams: Search }) {
  await requireAdmin();
  const { one, page } = await readSearch(searchParams);
  const status = STATUSES.find((s) => s === one('status'));
  const bets = await listAllBets(await getDb(), Date.now(), { status }, page);
  return (
    <>
      <h1>Bets</h1>
      <nav className="tabs" aria-label="Status">
        <Link href="/admin/bets" aria-current={status ? undefined : 'page'}>All</Link>
        {STATUSES.map((s) => (
          <Link key={s} href={`/admin/bets?status=${s}`} aria-current={s === status ? 'page' : undefined}>
            {STATUS[s]}
          </Link>
        ))}
      </nav>
      <section className="panel">
        <BetTable bets={bets} />
        <Pager path="/admin/bets" query={status ? { status } : {}} page={page} more={bets.length === PAGE} />
      </section>
    </>
  );
}
