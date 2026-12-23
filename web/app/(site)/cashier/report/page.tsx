import type { Metadata } from 'next';
import Link from 'next/link';
import { CashierTabs } from '@/components/CashierTabs';
import { CashSummary } from '@/components/CashSummary';
import { CashTable } from '@/components/CashTable';
import { TicketTable, TicketTiles } from '@/components/TicketCount';
import { gamesOf, isPeriod, report, type Period } from '@/lib/cashier';
import { getDb } from '@/lib/db';
import { credits, signed } from '@/lib/format';
import { requirePlayer } from '@/lib/session';

export const metadata: Metadata = { title: 'Quick report' };

const NAME: Record<Period, string> = { day: 'Today', week: 'This week', month: 'This month' };

export default async function ReportPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const { id } = await requirePlayer();
  const asked = (await searchParams).period;
  const period: Period = isPeriod(asked) ? asked : 'day';
  const db = await getDb();
  const { from, to, all, games, days, tickets } = await report(db, id, period, Date.now());
  const kinds = await gamesOf(db, id);
  return (
    <section className="panel page">
      <CashierTabs here="report" />
      <div className="cash-head">
        <h1>Quick report</h1>
        <p className="muted">From {from} to {to}.</p>
      </div>
      <div className="switch" role="group" aria-label="Period">
        {(Object.keys(NAME) as Period[]).map((key) => (
          <Link key={key} href={`/cashier/report?period=${key}`} className="switch-link" aria-current={key === period ? 'page' : undefined}>
            {NAME[key]}
          </Link>
        ))}
      </div>
      <CashSummary label={`In the drawer, ${NAME[period].toLowerCase()}`} cash={all} />
      <TicketTiles count={tickets.all} />
      <h2>Cash by game</h2>
      <CashTable all={all} games={games} kinds={kinds} />
      <h2>Tickets by game</h2>
      <TicketTable all={tickets.all} games={tickets.games} kinds={kinds} />
      {period !== 'day' && (
        <>
          <h2>Day by day</h2>
          {days.length === 0 ? <p className="muted">No tickets yet.</p> : (
            <div className="scroll">
              <table className="results">
                <thead>
                  <tr><th>Day</th><th className="num">Tickets</th><th className="num">Cash in</th><th className="num">Paid out</th><th className="num">In the drawer</th></tr>
                </thead>
                <tbody>
                  {days.map((d) => (
                    <tr key={d.day}>
                      <td>{d.day}</td><td className="num">{d.tickets}</td><td className="num">{credits(d.taken)}</td>
                      <td className="num">{credits(d.paid)}</td><td className="num">{signed(d.net)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
