// Bingo: 35 balls are drawn from 75. A ticket holds numbered bingo cards, and a card is paid by how many lines it
// completes: rows, columns and the two diagonals, with the free middle square counting as drawn.
// No database and no server code here, so the browser can use it too.
import type { Schedule } from './racing.ts';

export const BALLS = 75;
export const DRAWN = 35;
/** Cards are numbered 1 to this. Card 57 is the same card everywhere, every day. */
export const CARDS = 1000;
export const LETTERS = ['B', 'I', 'N', 'G', 'O'] as const;
export type Letter = (typeof LETTERS)[number];
/** B is 1 to 15, I 16 to 30, N 31 to 45, G 46 to 60 and O 61 to 75. */
export const letterOf = (n: number): Letter => LETTERS[Math.floor((n - 1) / 15)];
/** Such as “B 12”. */
export const called = (n: number) => `${letterOf(n)} ${n}`;

// ------------------------------------------------------------------ schedule

/** Bingo draws are numbered from here, after the spins. All three games share one table of draws. */
export const FIRST_BINGO = 2_000_000_000;
/** A draw every 4 minutes. */
const CYCLE = 240_000;
const BETTING = 170_000;
/** Between betting closing and the first ball. */
const CLOSING = 5_000;
/** On screen: when the first ball shows after the start, and the time between two. Each is called “B 12” and so on. */
export const FIRST_BALL = 1_500;
export const BALL_EVERY = 1_700;
const DRAWING = FIRST_BALL + DRAWN * BALL_EVERY + 2_000;

export const bingoIdAt = (now: number) => FIRST_BINGO + Math.floor(now / CYCLE);
export const isBingo = (drawId: number) => drawId >= FIRST_BINGO;

export function bingoSchedule(id: number): Schedule {
  const opensAt = (id - FIRST_BINGO) * CYCLE;
  const closesAt = opensAt + BETTING;
  const startsAt = closesAt + CLOSING;
  return { opensAt, closesAt, startsAt, settlesAt: startsAt + DRAWING, endsAt: opensAt + CYCLE };
}

/** The latest draw whose bets can be paid. */
export const lastBingo = (now: number) => bingoIdAt(now) - (now >= bingoSchedule(bingoIdAt(now)).settlesAt ? 0 : 1);

/** Number shown to players: 1 to 360, then round again, once a day. */
export const bingoNumber = (id: number) => ((id - FIRST_BINGO) % (86_400_000 / CYCLE)) + 1;

// ------------------------------------------------------------------ cards

export const isCard = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= CARDS;

/**
 * Card `n`: its 25 squares row by row, with 0 for the free middle. Each column holds 5 numbers of its letter (the N
 * column 4), lowest at the top. Made from the card's number alone, so a printed card can always be checked.
 */
export function cardOf(n: number): number[] {
  let state = (Math.imul(n, 0x9e3779b1) ^ 0x5bd1e995) >>> 0;
  const random = () => { // mulberry32
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const grid = new Array<number>(25).fill(0);
  for (let column = 0; column < 5; column++) {
    const left = Array.from({ length: 15 }, (_, i) => column * 15 + i + 1);
    const count = column === 2 ? 4 : 5;
    const picked = Array.from({ length: count }, () => left.splice(Math.floor(random() * left.length), 1)[0]).sort((a, b) => a - b);
    const rows = column === 2 ? [0, 1, 3, 4] : [0, 1, 2, 3, 4];
    rows.forEach((row, i) => (grid[row * 5 + column] = picked[i]));
  }
  return grid;
}

/** The squares of each line: 5 rows, 5 columns, then the two diagonals. */
export const LINES: number[][] = [
  ...Array.from({ length: 5 }, (_, r) => Array.from({ length: 5 }, (_, c) => r * 5 + c)),
  ...Array.from({ length: 5 }, (_, c) => Array.from({ length: 5 }, (_, r) => r * 5 + c)),
  [0, 6, 12, 18, 24],
  [4, 8, 12, 16, 20],
];

/** The lines this card has completed with these balls. */
export const linesDone = (grid: number[], drawn: number[]) =>
  LINES.filter((line) => line.every((square) => grid[square] === 0 || drawn.includes(grid[square])));

// ------------------------------------------------------------------ what it pays

/** Prizes go by lines completed: 1, 2, 3, and 4 or more. */
export const TIERS = 4;
export const tierOf = (lines: number) => Math.min(lines, TIERS);
export const TIER_NAME = ['', '1 line', '2 lines', '3 lines', '4 lines or more'];

let chances: number[] | null = null;

/**
 * The chance that a card completes exactly 0, 1, 2… 12 lines, worked out exactly: for every set of lines, the chance
 * that all their squares are drawn, then inclusion and exclusion.
 */
export function lineChances() {
  if (chances) return chances;
  const sets = LINES.map((line) => line.filter((square) => square !== 12));
  /** Chance that k given numbers are all among the balls drawn. */
  const allDrawn = (k: number) => {
    let p = 1;
    for (let i = 0; i < k; i++) p *= (DRAWN - i) / (BALLS - i);
    return p;
  };
  const atLeast = new Array<number>(LINES.length + 1).fill(0); // S_j: sum over sets of j lines
  atLeast[0] = 1;
  for (let mask = 1; mask < 1 << LINES.length; mask++) {
    const squares = new Set<number>();
    let count = 0;
    for (let i = 0; i < LINES.length; i++) {
      if (!(mask & (1 << i))) continue;
      count++;
      for (const square of sets[i]) squares.add(square);
    }
    atLeast[count] += allDrawn(squares.size);
  }
  const choose = (n: number, k: number) => {
    let ways = 1;
    for (let i = 1; i <= k; i++) ways = (ways * (n - k + i)) / i;
    return ways;
  };
  chances = atLeast.map((_, k) => atLeast.reduce((sum, s, j) => (j < k ? sum : sum + (-1) ** (j - k) * choose(j, k) * s), 0));
  return chances;
}

/** Chance of a prize tier: exactly that many lines, or for the last tier that many or more. */
export function tierChance(tier: number) {
  const p = lineChances();
  return tier < TIERS ? p[tier] : p.slice(TIERS).reduce((sum, x) => sum + x, 0);
}

/** How the money that goes back is shared between the tiers. Adds up to 1. */
const SPLIT = [0, 0.55, 0.25, 0.12, 0.08];
/** Nothing pays more than 2,000 times the stake. */
export const MOST = 200_000;

/** What a card pays for each tier, as odds in hundredths: pays[lines]. `share` is what the house keeps, in percent. */
export function bingoPays(share: number) {
  return SPLIT.map((split, tier) => {
    if (tier === 0) return 0;
    const fair = (100 * split * (1 - share / 100)) / tierChance(tier);
    // Rounded down to a neat number, so the house's share is never lost. A win always gives back the stake at least.
    const step = fair < 2_000 ? 10 : fair < 10_000 ? 100 : 500;
    const pays = Math.min(MOST, Math.floor(fair / step) * step);
    return pays < 100 ? 0 : pays;
  });
}

/** What a card pays for these lines, as odds in hundredths. */
export const paysFor = (pays: number[], lines: number) => pays[tierOf(lines)];

/** What comes back on average of each 1 staked. */
export const returnedBingo = (pays: number[]) => pays.reduce((sum, odds, tier) => sum + (tierChance(tier) * odds) / 100, 0);

/** The most that cards on one draw can pay together. */
export const mostBingo = (bets: { top: number }[]) => bets.reduce((sum, bet) => sum + bet.top, 0);
