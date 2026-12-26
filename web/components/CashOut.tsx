'use client';

import { useEffect, useState, useSyncExternalStore, useTransition } from 'react';
import { createPortal } from 'react-dom';
import { cashOutNow } from '@/app/cashier-actions';
import type { Cashout } from '@/lib/cashier';
import { credits, signed } from '@/lib/format';
import { paperWidth, slipWidth } from '@/lib/paper-width';

/** The button that hands the turnover over, and the slip it prints. */
export function CashOut({ net, empty }: { net: number; empty: boolean }) {
  const width = useSyncExternalStore(paperWidth.subscribe, paperWidth.read, () => 80 as const);
  const [busy, start] = useTransition();
  const [error, setError] = useState('');
  const [slip, setSlip] = useState<Cashout | null>(null);
  useEffect(() => {
    if (slip) window.print();
  }, [slip]);
  return (
    <>
      {error && <p className="notice bad" role="alert">{error}</p>}
      <button
        type="button" className="button" disabled={busy || empty}
        onClick={() => {
          if (!confirm(`Hand ${signed(net)} birr over to the owner? The turnover starts again from zero.`)) return;
          setError('');
          start(async () => {
            const reply = await cashOutNow();
            if (reply.error) setError(reply.error);
            if (reply.cashout) setSlip(reply.cashout);
          });
        }}
      >
        {busy ? 'Cashing out…' : empty ? 'Nothing to cash out' : 'Cash out and print'}
      </button>
      {slip && (
        <>
          <p className="notice good" role="status">
            Cashed out {signed(slip.net)} birr. <button type="button" className="link-button" onClick={() => window.print()}>Print again</button>
          </p>
          {/* Straight in <main>, as the printer shows only a paper there and hides the rest of the page. */}
          {createPortal(<div className="paper" style={{ width: slipWidth(width) }}>
            <p className="paper-name">GreyHouse</p>
            <p className="paper-race">Cash out</p>
            <p>{slip.place}</p>
            <p>{slip.from} to {slip.at}</p>
            <ul>
              <li className="paper-row"><span>Tickets sold</span><span>{slip.tickets}</span></li>
              <li className="paper-row"><span>Cash in</span><span>{credits(slip.taken)} birr</span></li>
              <li className="paper-row"><span>Paid out</span><span>{credits(slip.paid)} birr</span></li>
            </ul>
            <p className="paper-row paper-total"><span>Handed over</span><span>{signed(slip.net)} birr</span></p>
            <p>Cashier: ________________</p>
            <p>Owner: ________________</p>
          </div>, document.querySelector('main') ?? document.body)}
        </>
      )}
    </>
  );
}
