// Keno: 20 numbers are drawn from 80. A customer picks 1 to 10, and is paid by how many of them come up.
// No database and no server code here, so the browser can use it too.
import type { Schedule } from './racing.ts';

export const NUMBERS = 80;
export const DRAWN = 20;
export const MAX_PICKS = 10;

// ------------------------------------------------------------------ schedule

/** A draw starts every 3 minutes, day and night, so the clock alone says which one is on. */
const CYCLE = 180_000;
const BETTING = 140_000;
/** Between betting closing and the first number. */
const CLOSING = 5_000;
const DRAWING = 25_000;
/** On screen: when the first number shows after the start, and the time between two. */
export const FIRST_BALL = 1_000;
export const BALL_EVERY = 1_100;

export const drawIdAt = (now: number) => Math.floor(now / CYCLE);

export function drawSchedule(id: number): Schedule {
  const opensAt = id * CYCLE;
  const closesAt = opensAt + BETTING;
  const startsAt = closesAt + CLOSING;
  return { opensAt, closesAt, startsAt, settlesAt: startsAt + DRAWING, endsAt: opensAt + CYCLE };
}

/** The latest draw whose bets can be paid. */
export const lastDrawn = (now: number) => drawIdAt(now) - (now >= drawSchedule(drawIdAt(now)).settlesAt ? 0 : 1);

/** Number shown to players: 1 to 480, then round again, once a day. */
export const drawNumber = (id: number) => (id % (86_400_000 / CYCLE)) + 1;

// ------------------------------------------------------------------ what it pays

const choose = (n: number, k: number) => {
  let ways = 1;
  for (let i = 1; i <= k; i++) ways = (ways * (n - k + i)) / i;
  return k > n ? 0 : ways;
};

/** Chance that exactly `hits` of `picks` numbers are drawn. */
export const hitChance = (picks: number, hits: number) =>
  (choose(DRAWN, hits) * choose(NUMBERS - DRAWN, picks - hits)) / choose(NUMBERS, picks);

/** How the money that goes back is shared out between the numbers of hits, for each number of picks. Each adds up to 1. */
const SPLIT: Record<number, number>[] = [
  {},
  { 1: 1 },
  { 2: 1 },
  { 2: 0.25, 3: 0.75 },
  { 2: 0.27, 3: 0.2, 4: 0.53 },
  { 3: 0.25, 4: 0.25, 5: 0.5 },
  { 3: 0.2, 4: 0.2, 5: 0.3, 6: 0.3 },
  { 3: 0.22, 4: 0.23, 5: 0.25, 6: 0.243, 7: 0.057 },
  { 4: 0.25, 5: 0.25, 6: 0.28, 7: 0.21, 8: 0.01 },
  { 4: 0.218, 5: 0.2, 6: 0.25, 7: 0.27, 8: 0.06, 9: 0.002 },
  { 5: 0.3, 6: 0.2577, 7: 0.28, 8: 0.15, 9: 0.012, 10: 0.0003 },
];
/** Nothing pays more than 2,000 times the stake. */
export const MOST = 200_000;

/** What each bet pays, as odds in hundredths: table[picks][hits]. 0 pays nothing. `share` is what the house keeps, in percent. */
export function payTable(share: number) {
  return SPLIT.map((split, picks) =>
    Array.from({ length: picks && picks + 1 }, (_, hits) => {
      const fair = (100 * (split[hits] ?? 0) * (1 - share / 100)) / hitChance(picks, hits);
      // Rounded down to a neat number, so the house's share is never lost. A win always gives back the stake at least.
      const step = fair < 2_000 ? 10 : fair < 10_000 ? 100 : 500;
      const pays = Math.min(MOST, Math.floor(fair / step) * step);
      return pays < 100 ? 0 : pays;
    }),
  );
}

/** What comes back on average of each 1 staked. */
export const returned = (table: number[][], picks: number) =>
  table[picks].reduce((sum, pays, hits) => sum + (hitChance(picks, hits) * pays) / 100, 0);

export const hitsOf = (picks: number[], numbers: number[]) => picks.filter((n) => numbers.includes(n));

/** The most that bets on one draw can pay together. Null if they have more numbers than are drawn, so can't all win. */
export function mostKeno(bets: { picks: number[]; top: number }[]) {
  return new Set(bets.flatMap((bet) => bet.picks)).size > DRAWN ? null : bets.reduce((sum, bet) => sum + bet.top, 0);
}
