import type { Bet } from '@/lib/betting';
import { BET_TYPE, credits, decimal } from '@/lib/format';
import { payout } from '@/lib/payout';
import { colourOf, spotName, type Spot } from '@/lib/spin-rules';
import { runnersOf, sportOf } from '@/lib/sports';
import { Trap } from './Trap';

export const Ball = ({ n, hit }: { n: number; hit?: boolean }) => (
  <span className={hit ? 'ball ball-hit' : 'ball'}>{n}{hit && <span className="unseen"> came up</span>}</span>
);

/** A number or a group on the Spin table, in its colour. */
export function SpotChip({ spot }: { spot: Spot }) {
  const colour = spot.startsWith('N') ? colourOf(Number(spot.slice(1))) : spot === 'RED' ? 'red' : spot === 'BLACK' ? 'black' : 'plain';
  return <span className={`spot spot-${colour}`}>{spotName(spot)}</span>;
}

/** What a bet is on: the dogs or horses, or the numbers with the ones that came up marked. */
export function BetPick({ bet }: { bet: Bet }) {
  if (bet.type === 'BINGO') {
    return (
      <span className="bet-pick">
        <span className="bet-type">Bingo</span>
        <strong>Card {bet.card}</strong>
        {bet.lines !== null && <span>{bet.lines === 1 ? '1 line' : `${bet.lines} lines`}</span>}
      </span>
    );
  }
  if (bet.type === 'SPIN') {
    return (
      <span className="bet-pick">
        <span className="bet-type">Spin</span>
        <SpotChip spot={bet.spot} />
        {bet.number !== null && <span>ball on {spotName(`N${bet.number}`)}</span>}
      </span>
    );
  }
  if (bet.type === 'KENO') {
    return (
      <span className="bet-pick">
        <span className="bet-type">Keno</span>
        <span className="balls">{bet.picks.map((n) => <Ball key={n} n={n} hit={bet.hits?.includes(n)} />)}</span>
        {bet.hits && <span>{bet.hits.length} of {bet.picks.length} right</span>}
      </span>
    );
  }
  return (
    <span className="bet-pick">
      <span className="bet-type">{BET_TYPE[bet.type]}</span>
      {runnersOf(bet).map((n, i) => (
        <span key={n} className="winner"><Trap n={bet.numbers[i]} sport={sportOf(bet.raceId)} small /> {bet.names[i]}</span>
      ))}
    </span>
  );
}

/** Such as “10.00 at 4.50”. Keno has no single odds. */
export const stakeOf = (bet: Bet) => (bet.type === 'KENO' || bet.type === 'BINGO' ? credits(bet.stake) : `${credits(bet.stake)} at ${decimal(bet.odds)}`);

/** Such as “84.00”, or “up to 655.00” for Keno, which also pays less for fewer numbers. */
export const couldWin = (bet: Bet) => `${(bet.type === 'KENO' && bet.picks.length > 2) || bet.type === 'BINGO' ? 'up to ' : ''}${credits(payout(bet.stake, bet.odds))}`;
