import { barcode } from '@/lib/barcode';
import { BET_TYPE, credits, decimal } from '@/lib/format';
import { payout } from '@/lib/payout';
import type { Ticket } from '@/lib/tickets';

const ORDER = { WIN: '', PLACE: '', QUINELLA: ' (any order)', EXACTA: ' (in this order)' };

export const groupCode = (code: string) => code.replace(/(\d{4})(?=\d)/g, '$1 ');

/** The printed ticket. On tickets one credit is one birr of cash. The styles hide it on screen, and hide everything else on paper. */
export function TicketPaper({ ticket, copy, width }: { ticket: Ticket; copy: boolean; width: 58 | 80 }) {
  const { bars, width: modules } = barcode(ticket.code);
  // Ticket printers have 8 dots to the millimetre. Whole dots per bar keep the edges sharp.
  const module = width === 80 ? 0.5 : 0.375;
  return (
    <div className="paper" style={{ width: `${width - 8}mm` }}>
      <p className="paper-name">GreyHouse</p>
      {copy && <p className="paper-copy">COPY</p>}
      <p className="paper-race">Race {ticket.raceNumber}</p>
      <p>{ticket.starts}</p>
      <ul>
        {ticket.bets.map((bet) => (
          <li key={bet.id}>
            <strong>{BET_TYPE[bet.type]}{ORDER[bet.type]}</strong>
            <div>Trap {bet.first}: {bet.firstName}</div>
            {bet.second !== null && <div>{bet.type === 'EXACTA' ? 'then' : 'and'} Trap {bet.second}: {bet.secondName}</div>}
            <div className="paper-row">
              <span>{credits(bet.stake)} at {decimal(bet.odds)}</span>
              <span>wins {credits(payout(bet.stake, bet.odds))} birr</span>
            </div>
          </li>
        ))}
      </ul>
      <p className="paper-row paper-total"><span>Total stake</span><span>{credits(ticket.staked)} birr</span></p>
      <p className="paper-row"><span>{ticket.bets.length > 1 ? 'Most you can win' : 'You can win'}</span><span>{credits(ticket.most)} birr</span></p>
      <svg
        viewBox={`0 0 ${modules} 30`} preserveAspectRatio="none" shapeRendering="crispEdges" role="img"
        aria-label={`Barcode ${ticket.code}`} style={{ width: `${modules * module}mm`, height: '16mm' }}
      >
        {bars.map(([at, wide]) => <rect key={at} x={at} y={0} width={wide} height={30} />)}
      </svg>
      <p className="paper-code">{groupCode(ticket.code)}</p>
      <p>Keep this ticket. Winnings are only paid for it, and only at {ticket.place}.</p>
      <p>Sold {ticket.sold}. 18+</p>
    </div>
  );
}
