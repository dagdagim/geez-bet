// Spin: a roulette wheel with one green zero and 36 red and black numbers. A spin every 3 minutes.
// No database and no server code here, so the browser can use it too.
import { FIRST_BINGO } from './bingo-rules.ts';
import type { Schedule } from './racing.ts';

/** The pockets in the order they go round the wheel, clockwise from zero. */
export const WHEEL = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];
export const POCKETS = WHEEL.length;
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export type Colour = 'red' | 'black' | 'green';
export const colourOf = (n: number): Colour => (n === 0 ? 'green' : RED.has(n) ? 'red' : 'black');

// ------------------------------------------------------------------ schedule

/** Spins are numbered from here, so a draw's number says whether it is Keno or Spin. Both share one table. */
export const FIRST_SPIN = 1_000_000_000;
const CYCLE = 180_000;
const BETTING = 150_000;
/** Between betting closing and the ball going in. */
const CLOSING = 4_000;
/** From the ball going in until it has stopped in a pocket and the number is called. */
export const SPINNING = 14_000;

export const spinIdAt = (now: number) => FIRST_SPIN + Math.floor(now / CYCLE);
export const isSpin = (drawId: number) => drawId >= FIRST_SPIN && drawId < FIRST_BINGO;

export function spinSchedule(id: number): Schedule {
  const opensAt = (id - FIRST_SPIN) * CYCLE;
  const closesAt = opensAt + BETTING;
  const startsAt = closesAt + CLOSING;
  return { opensAt, closesAt, startsAt, settlesAt: startsAt + SPINNING + 1_000, endsAt: opensAt + CYCLE };
}

/** The latest spin whose bets can be paid. */
export const lastSpun = (now: number) => spinIdAt(now) - (now >= spinSchedule(spinIdAt(now)).settlesAt ? 0 : 1);

/** Number shown to players: 1 to 480, then round again, once a day. */
export const spinNumber = (id: number) => ((id - FIRST_SPIN) % (86_400_000 / CYCLE)) + 1;

// ------------------------------------------------------------------ bets

/** What a bet can be on: one number, or a group of them. */
export type Spot = `N${number}` | 'RED' | 'BLACK' | 'ODD' | 'EVEN' | 'D1' | 'D2' | 'D3';
const NUMBERS = Array.from({ length: 36 }, (_, i) => i + 1);
const GROUPS: Record<Exclude<Spot, `N${number}`>, { name: string; numbers: number[] }> = {
  RED: { name: 'Red', numbers: NUMBERS.filter((n) => RED.has(n)) },
  BLACK: { name: 'Black', numbers: NUMBERS.filter((n) => !RED.has(n)) },
  ODD: { name: 'Odd', numbers: NUMBERS.filter((n) => n % 2 === 1) },
  EVEN: { name: 'Even', numbers: NUMBERS.filter((n) => n % 2 === 0) },
  D1: { name: '1 to 12', numbers: NUMBERS.slice(0, 12) },
  D2: { name: '13 to 24', numbers: NUMBERS.slice(12, 24) },
  D3: { name: '25 to 36', numbers: NUMBERS.slice(24) },
};
export const GROUP_SPOTS = Object.keys(GROUPS) as (keyof typeof GROUPS)[];

export const isSpot = (spot: unknown): spot is Spot =>
  typeof spot === 'string' && (Object.hasOwn(GROUPS, spot) || (/^N(0|[1-9]\d?)$/.test(spot) && Number(spot.slice(1)) <= 36));

/** The numbers a bet wins on. Zero is only won by a bet on zero itself. */
export const numbersOf = (spot: Spot) => (spot.startsWith('N') ? [Number(spot.slice(1))] : GROUPS[spot as keyof typeof GROUPS].numbers);

/** The bet that wins on these numbers. Bets are kept as their numbers, so this finds the name again. */
export function spotOf(numbers: number[]): Spot | null {
  if (numbers.length === 1) return `N${numbers[0]}`;
  const key = numbers.toSorted((a, b) => a - b).join();
  return GROUP_SPOTS.find((spot) => GROUPS[spot].numbers.join() === key) ?? null;
}

/** Such as “17 Red”, “Zero” or “1 to 12”. */
export function spotName(spot: Spot) {
  if (!spot.startsWith('N')) return GROUPS[spot as keyof typeof GROUPS].name;
  const n = Number(spot.slice(1));
  return n === 0 ? 'Zero' : `${n} ${colourOf(n) === 'red' ? 'Red' : 'Black'}`;
}

/** What a bet returns for each 1 staked when it wins, stake included, as odds in hundredths: 36 for a number, 2 or 3 for a group. */
export const spinOdds = (numbers: number[]) => 3600 / numbers.length;

/** The most that bets on one spin can pay together: only one number comes up. */
export function mostSpin(bets: { picks: number[]; top: number }[]) {
  return Math.max(0, ...WHEEL.map((n) => bets.reduce((sum, bet) => sum + (bet.picks.includes(n) ? bet.top : 0), 0)));
}
