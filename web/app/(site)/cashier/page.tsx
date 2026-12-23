import type { Metadata } from 'next';
import Link from 'next/link';
import { CashSummary } from '@/components/CashSummary';
import { Icon } from '@/components/Icon';
import { turnover } from '@/lib/cashier';
import { getDb } from '@/lib/db';
import { requirePlayer } from '@/lib/session';

export const metadata: Metadata = { title: 'Cashier' };

const ICON = {
  report: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  turnover: 'M3 7h18v12H3zM3 11h18M7 15h3',
  tickets: 'M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4zM14 6v12',
  credits: 'M4 5h16M4 10h16M4 15h10M4 20h7M18 14v7M15 18l3 3 3-3',
};

const BUTTONS = [
  ['report', 'Quick report', 'Cash in and out today, this week and this month, game by game.'],
  ['turnover', 'Turnover', 'What is in the drawer now. Cash it out to the owner and print the slip.'],
  ['tickets', 'Tickets', 'Today’s tickets: lost, won, and cashed out or not.'],
  ['credits', 'Credit log', 'Every change to your credits: tickets sold, winnings, refunds and payments.'],
] as const;

export default async function CashierPage() {
  const { id } = await requirePlayer();
  const till = await turnover(await getDb(), id, Date.now());
  return (
    <section className="panel page">
      <div className="cash-head">
        <h1>Cashier</h1>
        <p className="muted">Cash only: credits are not part of it.</p>
      </div>
      <CashSummary label={`In the drawer since ${till.from}`} cash={till.all} owed={till.owed} />
      <div className="cashier-buttons">
        {BUTTONS.map(([key, title, text]) => (
          <Link key={key} href={`/cashier/${key}`} className="cashier-button">
            <span className="cashier-icon"><Icon d={ICON[key]} /></span>
            <strong>{title}</strong>
            <span className="cashier-about">{text}</span>
            <span className="cashier-go">Open <Icon d="M5 12h14M13 6l6 6-6 6" /></span>
          </Link>
        ))}
      </div>
      <p className="muted">Cash in is the stakes of tickets sold; paid out is the winnings and refunds handed over.</p>
    </section>
  );
}
