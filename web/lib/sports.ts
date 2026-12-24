// The kinds of race and what differs between them. No database or secrets, so the browser can use it too.

export type Sport = 'dogs' | 'horses' | 'motorbikes' | 'cars';
/**
 * Win, place and show: one runner in the first one, two or three. Quinella: the first two in any order. Exacta and
 * trifecta: the first two or three in the right order.
 */
export type BetType = 'WIN' | 'PLACE' | 'SHOW' | 'QUINELLA' | 'EXACTA' | 'TRIFECTA';
export type Condition = 'FAST' | 'NORMAL' | 'WET' | 'HEAVY';

type SportInfo = {
  /** How many run in a new race. */
  field: number;
  /** Motor races only: how many bikes or cars there are, of which each race draws its own `field`. */
  pool?: number;
  bets: BetType[];
  /** Seconds the winner takes to reach the line on screen. */
  seconds: number;
  page: string; results: string; title: string; race: string;
  one: string; many: string; One: string;
  /** What comes before a runner's number. */
  number: string;
  conditions: Record<Condition, string>;
  /** This sport's races are numbered from here. Each sport has its own thousand million. */
  firstId: number;
  /** Only dogs can be sold by every place; the others need the admin's approval. */
  open: boolean;
  /** Who is in a race: the animal, or for motor races the rider or driver, by name. */
  entrant: string; entrants: string;
  /** The race's own time on the card, in seconds for each going, and how far apart they finish. */
  time: Record<Condition, number>;
  gaps: [number, number];
};

const VEHICLE_GOING: Record<Condition, string> = { FAST: 'Hot', NORMAL: 'Dry', WET: 'Damp', HEAVY: 'Wet' };

export const SPORTS: Record<Sport, SportInfo> = {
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
    conditions: { FAST: 'Fast', NORMAL: 'Normal', WET: 'Wet', HEAVY: 'Heavy' },
    firstId: 0, open: true, entrant: 'dog', entrants: 'dogs',
    time: { FAST: 28.1, NORMAL: 28.4, WET: 28.85, HEAVY: 29.3 }, gaps: [0.02, 0.16],
  },
  horses: {
    /** New races have six. Those run before the change had eight: a race's own field is its number of runners. */
    field: 6,
    bets: ['WIN', 'PLACE', 'SHOW', 'QUINELLA', 'EXACTA', 'TRIFECTA'] as BetType[],
    seconds: 20,
    page: '/horses', results: '/results/horses', title: 'Horses', race: 'Horse race',
    one: 'horse', many: 'horses', One: 'Horse',
    number: 'Horse',
    conditions: { FAST: 'Firm', NORMAL: 'Good', WET: 'Soft', HEAVY: 'Heavy' },
    firstId: 1_000_000_000, open: false, entrant: 'horse', entrants: 'horses',
    time: { FAST: 69.6, NORMAL: 70.4, WET: 72.1, HEAVY: 74.3 }, gaps: [0.03, 0.3],
  },
  motorbikes: {
    field: 6,
    pool: 15,
    bets: ['WIN', 'PLACE', 'SHOW', 'QUINELLA', 'EXACTA', 'TRIFECTA'],
    seconds: 18,
    page: '/motorbikes', results: '/results/motorbikes', title: 'Motorbikes', race: 'Motorbike race',
    one: 'bike', many: 'bikes', One: 'Bike',
    number: 'Bike',
    conditions: VEHICLE_GOING,
    firstId: 2_000_000_000, open: false, entrant: 'rider', entrants: 'riders',
    time: { FAST: 41.2, NORMAL: 41.6, WET: 43.9, HEAVY: 46.4 }, gaps: [0.02, 0.22],
  },
  cars: {
    field: 6,
    pool: 15,
    bets: ['WIN', 'PLACE', 'SHOW', 'QUINELLA', 'EXACTA', 'TRIFECTA'],
    seconds: 18,
    page: '/cars', results: '/results/cars', title: 'Cars', race: 'Car race',
    one: 'car', many: 'cars', One: 'Car',
    number: 'Car',
    conditions: VEHICLE_GOING,
    firstId: 3_000_000_000, open: false, entrant: 'driver', entrants: 'drivers',
    time: { FAST: 38.4, NORMAL: 38.8, WET: 41.3, HEAVY: 43.8 }, gaps: [0.02, 0.2],
  },
};
export const ALL_SPORTS = Object.keys(SPORTS) as Sport[];

/** Horse races are numbered from here, far above any dog race, so a race's id says which kind it is. */
export const FIRST_HORSE_RACE = SPORTS.horses.firstId;
/** Each sport's races are numbered within its own thousand million. */
const SPAN = 1_000_000_000;
export const sportOf = (raceId: number): Sport => ALL_SPORTS.find((sport) => raceId < SPORTS[sport].firstId + SPAN) ?? 'cars';
/** The first and last possible race ids of a sport. */
export const idsOf = (sport: Sport): [number, number] => [SPORTS[sport].firstId, SPORTS[sport].firstId + SPAN - 1];
/** Motorbikes and cars: they have wheels and engines, not legs. */
export const isMotor = (sport: Sport) => sport === 'motorbikes' || sport === 'cars';

/** Number shown to players: 1 to 960, then round again. */
export const raceNumber = (raceId: number) => (raceId % 960) + 1;
/** Such as “Horse race 12”. */
export const raceName = (raceId: number) => `${SPORTS[sportOf(raceId)].race} ${raceNumber(raceId)}`;

/** `second` and `third` are only there when the bet needs them. A quinella has the lower number first, so each pair is written one way. */
export type Selection = { type: BetType; first: number; second: number | null; third?: number | null };
/** The runners of a bet, in the order they were picked. */
export const runnersOf = ({ first, second, third }: Selection) => [first, second, third].filter((n) => n != null);

/**
 * The number a runner wears and the screens and tickets show: its own bike's or car's, when races draw from a pool of
 * them, or else its trap. Bets and odds go by the trap.
 */
export const numberOf = (runner: { trap: number; number?: number }) => runner.number ?? runner.trap;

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
