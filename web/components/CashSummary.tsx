import type { Cash } from '@/lib/cashier';
import { credits, signed } from '@/lib/format';

/** The drawer at a glance: what should be in it, and the cash that came in and went out. */
export function CashSummary({ label, cash, owed = 0 }: { label: string; cash: Cash; owed?: number }) {
  return (
    <div className="cash-hero">
      <p className="cash-hero-main">
        <span>{label}</span>
        <strong className={cash.net < 0 ? 'cash-minus' : undefined}>{signed(cash.net)}<small>birr</small></strong>
      </p>
      <dl className="cash-stats">
        <div><dt>Cash in</dt><dd>{credits(cash.taken)}</dd></div>
        <div><dt>Paid out</dt><dd>{credits(cash.paid)}</dd></div>
        <div><dt>Tickets sold</dt><dd>{cash.tickets}</dd></div>
        {owed > 0 && <div className="cash-owed"><dt>Wins still to pay</dt><dd>{credits(owed)}</dd></div>}
      </dl>
    </div>
  );
}
