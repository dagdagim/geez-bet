import type { Bet } from '@/lib/betting';
import { BET_TYPE, credits, decimal } from '@/lib/format';
import { payout } from '@/lib/payout';
import { Trap } from './Trap';

export const STATUS = { OPEN: 'Open', WON: 'Won', LOST: 'Lost', VOID: 'Refunded' };

export function BetList({ bets, raceLabel }: { bets: Bet[]; raceLabel?: (bet: Bet) => React.ReactNode }) {
  return (
    <ul className="bet-list">
      {bets.map((bet) => (
        <li key={bet.id}>
          <div className="bet-pick">
            <span className="bet-type">{BET_TYPE[bet.type]}</span>
            <span className="winner"><Trap n={bet.first} small /> {bet.firstName}</span>
            {bet.second !== null && (
              <span className="winner"><Trap n={bet.second} small /> {bet.secondName}</span>
            )}
          </div>
          <div className="bet-money">
            <span>{credits(bet.stake)} at {decimal(bet.odds)}</span>
            <span className={`status status-${bet.status.toLowerCase()}`}>
              {bet.status === 'OPEN' ? `Can win ${credits(payout(bet.stake, bet.odds))}` : STATUS[bet.status]}
              {bet.status === 'WON' && ` ${credits(bet.paid)}`}
            </span>
          </div>
          {raceLabel && <div className="bet-race">{raceLabel(bet)}</div>}
        </li>
      ))}
    </ul>
  );
}
