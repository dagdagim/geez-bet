import type { Metadata } from 'next';
import { CashierTabs } from '@/components/CashierTabs';
import { CashOut } from '@/components/CashOut';
import { CashTable } from '@/components/CashTable';
import { turnover } from '@/lib/cashier';
import { getDb } from '@/lib/db';
import { credits, signed } from '@/lib/format';
import { requirePlayer } from '@/lib/session';

export const metadata: Metadata = { title: 'Turnover' };

export default async function TurnoverPage() {
  const { id } = await requirePlayer();
  const till = await turnover(await getDb(), id, Date.now());
  return (
    <section className="panel page">
      <CashierTabs here="turnover" />
      <h1>Turnover</h1>
      <p className="cash-big"><span>In the drawer since {till.from}</span><strong>{signed(till.all.net)} birr</strong></p>
      <CashTable all={till.all} games={till.games} />
      {till.owed > 0 && (
        <p className="notice bad">
          Winnings of {credits(till.owed)} birr from today’s tickets have not been collected yet. They will be paid out of the drawer when the customers come.
        </p>
      )}
      <CashOut net={till.all.net} empty={till.all.tickets === 0 && till.all.taken === 0 && till.all.paid === 0} />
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
