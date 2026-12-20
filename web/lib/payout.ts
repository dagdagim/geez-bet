// Which bets win and what they pay. Apart from lib/racing.ts so that the browser can use it too.
import type { Selection } from './racing.ts';

export function isWinner(s: Selection, order: number[]) {
  if (s.type === 'WIN') return order[0] === s.first;
  if (s.type === 'PLACE') return order[0] === s.first || order[1] === s.first;
  const inOrder = order[0] === s.first && order[1] === s.second;
  return inOrder || (s.type === 'QUINELLA' && order[0] === s.second && order[1] === s.first);
}

export function payout(stake: number, odds: number) {
  return Math.floor((stake * odds) / 100);
}

const TRAPS = [1, 2, 3, 4, 5, 6];

/** The most that bets on one race can pay together. Often less than all of them added up, as some rule others out. */
export function mostPaid(bets: (Selection & { stake: number; odds: number })[]) {
  const finishes = TRAPS.flatMap((first) => TRAPS.filter((second) => second !== first).map((second) => [first, second]));
  return Math.max(...finishes.map((order) =>
    bets.reduce((sum, bet) => sum + (isWinner(bet, order) ? payout(bet.stake, bet.odds) : 0), 0),
  ));
}
