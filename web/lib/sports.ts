// The two kinds of race and what differs between them. No database or secrets, so the browser can use it too.

export type Sport = 'dogs' | 'horses';
/**
 * Win, place and show: one runner in the first one, two or three. Quinella: the first two in any order. Exacta and
 * trifecta: the first two or three in the right order.
 */
export type BetType = 'WIN' | 'PLACE' | 'SHOW' | 'QUINELLA' | 'EXACTA' | 'TRIFECTA';
export type Condition = 'FAST' | 'NORMAL' | 'WET' | 'HEAVY';

export const SPORTS = {
  dogs: {
    /** How many run in a new race. */
    field: 6,
    bets: ['WIN', 'PLACE', 'QUINELLA', 'EXACTA'] as BetType[],
    /** Seconds the winner takes to reach the line on screen. */
    seconds: 14,
    page: '/', results: '/results', title: 'Dogs', race: 'Dog race',
    one: 'dog', many: 'dogs', One: 'Dog',
    /** What comes before a runner's number. */
    number: 'Trap',
    conditions: { FAST: 'Fast', NORMAL: 'Normal', WET: 'Wet', HEAVY: 'Heavy' } as Record<Condition, string>,
  },
  horses: {
    /** New races have six. Those run before the change had eight: a race's own field is its number of runners. */
    field: 6,
    bets: ['WIN', 'PLACE', 'SHOW', 'QUINELLA', 'EXACTA', 'TRIFECTA'] as BetType[],
    seconds: 20,
    page: '/horses', results: '/results/horses', title: 'Horses', race: 'Horse race',
    one: 'horse', many: 'horses', One: 'Horse',
    number: 'Horse',
    conditions: { FAST: 'Firm', NORMAL: 'Good', WET: 'Soft', HEAVY: 'Heavy' } as Record<Condition, string>,
  },
};
export const ALL_SPORTS = Object.keys(SPORTS) as Sport[];

/** Horse races are numbered from here, far above any dog race, so a race's id says which kind it is. */
export const FIRST_HORSE_RACE = 1_000_000_000;
export const sportOf = (raceId: number): Sport => (raceId >= FIRST_HORSE_RACE ? 'horses' : 'dogs');

/** Number shown to players: 1 to 960, then round again. */
export const raceNumber = (raceId: number) => (raceId % 960) + 1;
/** Such as “Horse race 12”. */
export const raceName = (raceId: number) => `${SPORTS[sportOf(raceId)].race} ${raceNumber(raceId)}`;

/** `second` and `third` are only there when the bet needs them. A quinella has the lower number first, so each pair is written one way. */
export type Selection = { type: BetType; first: number; second: number | null; third?: number | null };
/** The runners of a bet, in the order they were picked. */
export const runnersOf = ({ first, second, third }: Selection) => [first, second, third].filter((n) => n != null);

/** How many runners a bet is on. */
export const SIZE: Record<BetType, number> = { WIN: 1, PLACE: 1, SHOW: 1, QUINELLA: 2, EXACTA: 2, TRIFECTA: 3 };

export const numbersTo = (field: number) => Array.from({ length: field }, (_, i) => i + 1);

/** Every way for a field to fill the first three places. Trifecta odds are listed in this order, without the numbers. */
export function firstThrees(field: number) {
  const all = numbersTo(field);
  return all.flatMap((a) => all.flatMap((b) => all.flatMap((c) => (a === b || a === c || b === c ? [] : [[a, b, c]]))));
}

/** Where one of them is in that list. -1 if it is not a real one. */
export function threeAt(field: number, [a, b, c]: number[]) {
  const good = [a, b, c].every((n) => Number.isInteger(n) && n >= 1 && n <= field) && a !== b && a !== c && b !== c;
  if (!good) return -1;
  const second = b - 1 - Number(a < b);
  const third = c - 1 - Number(a < c) - Number(b < c);
  return ((a - 1) * (field - 1) + second) * (field - 2) + third;
}
