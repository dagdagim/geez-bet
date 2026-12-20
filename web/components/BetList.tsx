import type { Bet } from '@/lib/betting';
import { credits } from '@/lib/format';
import { BetPick, couldWin, stakeOf } from './BetPick';

export const STATUS = { OPEN: 'Open', WON: 'Won', LOST: 'Lost', VOID: 'Refunded' };

export function BetList({ bets, label }: { bets: Bet[]; label?: (bet: Bet) => React.ReactNode }) {
  return (
    <ul className="bet-list">
      {bets.map((bet) => (
        <li key={bet.id}>
          <BetPick bet={bet} />
          <div className="bet-money">
            <span>{stakeOf(bet)}</span>
            <span className={`status status-${bet.status.toLowerCase()}`}>
              {bet.status === 'OPEN' ? `Can win ${couldWin(bet)}` : STATUS[bet.status]}
              {bet.status === 'WON' && ` ${credits(bet.paid)}`}
            </span>
          </div>
          {label && <div className="bet-race">{label(bet)}</div>}
        </li>
      ))}
    </ul>
  );
}
