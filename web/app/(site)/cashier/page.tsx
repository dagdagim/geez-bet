import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '@/components/Icon';
import { turnover } from '@/lib/cashier';
import { getDb } from '@/lib/db';
import { credits, signed } from '@/lib/format';
import { requirePlayer } from '@/lib/session';

export const metadata: Metadata = { title: 'Cashier' };

const ICON = {
  report: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  turnover: 'M3 7h18v12H3zM3 11h18M7 15h3',
  tickets: 'M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4zM14 6v12',
};

export default async function CashierPage() {
  const { id } = await requirePlayer();
  const till = await turnover(await getDb(), id, Date.now());
  const buttons = [
    ['report', 'Quick report', 'Cash in and out today, this week and this month.'],
    ['turnover', 'Turnover', `${signed(till.all.net)} birr in the drawer since ${till.from}. Cash it out to the owner.`],
    ['tickets', 'Tickets', 'Today’s tickets: lost, won, and cashed out or not.'],
  ] as const;
  return (
    <section className="panel page">
      <h1>Cashier</h1>
      <div className="cashier-buttons">
        {buttons.map(([key, title, text]) => (
          <Link key={key} href={`/cashier/${key}`} className="cashier-button">
            <Icon d={ICON[key]} />
            <strong>{title}</strong>
            <span>{text}</span>
          </Link>
        ))}
      </div>
      <p className="muted">
        Cash only: credits are not part of it. Cash in is the stakes of tickets sold; paid out is the winnings and refunds handed over.
        {till.owed > 0 && ` Winnings of ${credits(till.owed)} birr from today are still to be collected.`}
      </p>
    </section>
  );
}
