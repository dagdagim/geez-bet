import Link from 'next/link';

const TABS = [['report', 'Quick report'], ['turnover', 'Turnover'], ['tickets', 'Tickets'], ['credits', 'Credit log']];

/** The cashier's pages, on each of them. */
export function CashierTabs({ here }: { here: 'report' | 'turnover' | 'tickets' | 'credits' }) {
  return (
    <nav className="tabs" aria-label="Cashier">
      <Link href="/cashier">Cashier</Link>
      {TABS.map(([key, label]) => (
        <Link key={key} href={`/cashier/${key}`} aria-current={here === key ? 'page' : undefined}>{label}</Link>
      ))}
    </nav>
  );
}
