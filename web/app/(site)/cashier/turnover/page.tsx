import type { Metadata } from 'next';
import { CashierTabs } from '@/components/CashierTabs';
import { CashOut } from '@/components/CashOut';
import { CashSummary } from '@/components/CashSummary';
import { CashTable } from '@/components/CashTable';
import { gamesOf, turnover } from '@/lib/cashier';
import { getDb } from '@/lib/db';
import { credits, signed } from '@/lib/format';
import { requirePlayer } from '@/lib/session';

export const metadata: Metadata = { title: 'Turnover' };

export default async function TurnoverPage() {
  const { id } = await requirePlayer();
  const db = await getDb();
  const till = await turnover(db, id, Date.now());
  const kinds = await gamesOf(db, id);
  return (
    <section className="panel page">
      <CashierTabs here="turnover" />
      <div className="cash-head">
        <h1>Turnover</h1>
        <p className="muted">Since the last cash out, {till.from}.</p>
      </div>
      <CashSummary label={`In the drawer since ${till.from}`} cash={till.all} owed={till.owed} />
      <CashTable all={till.all} games={till.games} kinds={kinds} />
      {till.owed > 0 && (
        <p className="notice bad">
          Winnings of {credits(till.owed)} birr from today’s tickets have not been collected yet. They will be paid out of the drawer when the customers come.
        </p>
      )}
      <div className="cash-out">
        <p><strong>Hand the drawer over</strong><span className="muted">The owner takes {signed(till.all.net)} birr, a slip is printed, and the turnover starts again from zero.</span></p>
        <CashOut net={till.all.net} empty={till.all.tickets === 0 && till.all.taken === 0 && till.all.paid === 0} />
      </div>
      {till.done.length > 0 && (
        <>
          <h2>Cashed out today</h2>
          <div className="scroll">
            <table className="results">
              <thead><tr><th>From</th><th>To</th><th className="num">Tickets</th><th className="num">Cash in</th><th className="num">Paid out</th><th className="num">Handed over</th></tr></thead>
              <tbody>
                {till.done.map((c) => (
                  <tr key={c.id}>
                    <td>{c.from}</td><td>{c.at}</td><td className="num">{c.tickets}</td><td className="num">{credits(c.taken)}</td>
                    <td className="num">{credits(c.paid)}</td><td className="num">{signed(c.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
