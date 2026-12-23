// Which bets win and what they pay. Apart from lib/racing.ts so that the browser can use it too.
import type { Race, Runner } from './racing.ts';
import { firstThrees, runnersOf, threeAt, type Selection } from './sports.ts';

/** The odds of a race, as players see them. */
type Offer = Pick<Race, 'quinella' | 'exacta' | 'trifecta'> & { runners: Omit<Runner, 'chance'>[] };

/** Current odds for a selection, or null if it is not a valid one. */
export function oddsFor(race: Offer, s: Selection) {
  if (s.type === 'TRIFECTA') return race.trifecta?.[threeAt(race.runners.length, [s.first, s.second ?? 0, s.third ?? 0])] ?? null;
  if (s.third != null) return null;
  if (s.type === 'EXACTA' || s.type === 'QUINELLA') {
    return race[s.type === 'EXACTA' ? 'exacta' : 'quinella'].find((e) => e.first === s.first && e.second === s.second)?.odds ?? null;
  }
  const runner = race.runners.find((r) => r.trap === s.first);
  if (!runner || s.second !== null) return null;
  return { WIN: runner.win, PLACE: runner.place, SHOW: runner.show ?? null }[s.type];
}

export function isWinner({ type, first, second, third }: Selection, order: number[]) {
  const [a, b, c] = order;
  switch (type) {
    case 'WIN': return a === first;
    case 'PLACE': return a === first || b === first;
    case 'SHOW': return a === first || b === first || c === first;
    case 'QUINELLA': return (a === first && b === second) || (a === second && b === first);
    case 'EXACTA': return a === first && b === second;
    case 'TRIFECTA': return a === first && b === second && c === third;
  }
}

export function payout(stake: number, odds: number) {
  return Math.floor((stake * odds) / 100);
}

/**
 * The most that bets on one race can pay together. Often less than all of them added up, as some rule others out. Runners
 * with no bet on them change nothing, so only numbers up to the highest one picked are tried, whatever the race's field.
 */
export function mostPaid(bets: (Selection & { stake: number; odds: number })[]) {
  const field = Math.max(3, ...bets.flatMap(runnersOf));
  return Math.max(...firstThrees(field).map((order) =>
    bets.reduce((sum, bet) => sum + (isWinner(bet, order) ? payout(bet.stake, bet.odds) : 0), 0),
  ));
}
