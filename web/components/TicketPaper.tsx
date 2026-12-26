import { barcode } from '@/lib/barcode';
import { LETTERS, TIER_NAME } from '@/lib/bingo-rules';
import { BET_TYPE, credits, decimal } from '@/lib/format';
import { MODULE, QUIET_ZONE, slipWidth } from '@/lib/paper-width';
import { payout } from '@/lib/payout';
import { spotName } from '@/lib/spin-rules';
import { runnersOf, sportOf, SPORTS } from '@/lib/sports';
import type { Ticket } from '@/lib/tickets';

const ORDER = {
  WIN: ' (first)', PLACE: ' (in the first 2)', SHOW: ' (in the first 3)',
  QUINELLA: ' (any order)', EXACTA: ' (in this order)', TRIFECTA: ' (in this order)',
};

export const groupCode = (code: string) => code.replace(/(\d{4})(?=\d)/g, '$1 ');

/** The printed ticket. On tickets one credit is one birr of cash. The styles hide it on screen, and hide everything else on paper. */
export function TicketPaper({ ticket, copy, width }: { ticket: Ticket; copy: boolean; width: 58 | 80 }) {
  const { bars, width: modules } = barcode(ticket.code);
  const module = MODULE[width];
  const across = modules + 2 * QUIET_ZONE; // the white on each side is part of the barcode, so nothing can crowd it
  return (
    <div className="paper" style={{ width: slipWidth(width) }}>
      <p className="paper-name">GreyHouse</p>
      {copy && <p className="paper-copy">COPY</p>}
      <p className="paper-race">{ticket.event}</p>
      <p>{ticket.starts}</p>
      <ul>
        {ticket.bets.map((bet) => (bet.type === 'BINGO' ? (
          <li key={bet.id}>
            <strong>Card {bet.card}, {credits(bet.stake)} birr</strong>
            <div className="paper-bingo">
              {LETTERS.map((letter) => <b key={letter}>{letter}</b>)}
              {bet.grid.map((n, i) => <span key={i}>{n === 0 ? '*' : n}</span>)}
            </div>
            {bet.pays.flatMap((odds, tier) => (odds > 0 ? [{ odds, tier }] : [])).reverse().map(({ odds, tier }) => (
              <div key={tier} className="paper-row">
                <span>{TIER_NAME[tier]}</span><span>wins {credits(payout(bet.stake, odds))} birr</span>
              </div>
            ))}
          </li>
        ) : bet.type === 'SPIN' ? (
          <li key={bet.id}>
            <strong>{bet.spot.startsWith('N') ? 'Number ' : ''}{spotName(bet.spot)}</strong>
            <div className="paper-row">
              <span>{credits(bet.stake)} at {decimal(bet.odds)}</span>
              <span>wins {credits(payout(bet.stake, bet.odds))} birr</span>
            </div>
          </li>
        ) : bet.type === 'KENO' ? (
          <li key={bet.id}>
            <strong>{bet.picks.length} {bet.picks.length === 1 ? 'number' : 'numbers'}, {credits(bet.stake)} birr</strong>
            <div className="paper-numbers">{bet.picks.map((n) => <span key={n}>{n}</span>)}</div>
            {bet.pays.flatMap((odds, hits) => (odds > 0 ? [{ odds, hits }] : [])).reverse().map(({ odds, hits }) => (
              <div key={hits} className="paper-row">
                <span>{hits} right</span><span>wins {credits(payout(bet.stake, odds))} birr</span>
              </div>
            ))}
          </li>
        ) : (
          <li key={bet.id}>
            <strong>{BET_TYPE[bet.type]}{ORDER[bet.type]}</strong>
            {runnersOf(bet).map((n, i) => (
              <div key={n}>
                {i > 0 && (bet.type === 'QUINELLA' ? 'and ' : 'then ')}{SPORTS[sportOf(bet.raceId)].number} {bet.numbers[i]}: {bet.names[i]}
              </div>
            ))}
            <div className="paper-row">
              <span>{credits(bet.stake)} at {decimal(bet.odds)}</span>
              <span>wins {credits(payout(bet.stake, bet.odds))} birr</span>
            </div>
          </li>
        )))}
      </ul>
      <p className="paper-row paper-total"><span>Total stake</span><span>{credits(ticket.staked)} birr</span></p>
      {ticket.most !== null && (
        <p className="paper-row">
          <span>{ticket.bets.length > 1 || ticket.bets[0].type === 'KENO' || ticket.bets[0].type === 'BINGO' ? 'Most you can win' : 'You can win'}</span>
          <span>{credits(ticket.most)} birr</span>
        </p>
      )}
      <svg
        viewBox={`${-QUIET_ZONE} 0 ${across} 30`} preserveAspectRatio="none" shapeRendering="crispEdges" role="img"
        aria-label={`Barcode ${ticket.code}`} style={{ width: `${across * module}mm`, height: '16mm' }}
      >
        {bars.map(([at, wide]) => <rect key={at} x={at} y={0} width={wide} height={30} />)}
      </svg>
      <p className="paper-code">{groupCode(ticket.code)}</p>
      <p>Keep this ticket. Winnings are only paid for it, and only at {ticket.place}.</p>
      <p>Sold {ticket.sold}. 18+</p>
    </div>
  );
}
