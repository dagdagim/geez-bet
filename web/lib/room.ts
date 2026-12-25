// What the race, Keno, Spin and Bingo pages are allowed to show at a given moment.
import {
  bingoBets, drawBets, getRaces, raceBets, spinBets, voidRaces, type BingoBet, type KenoBet, type RaceBet, type SpinBet,
} from './betting.ts';
import { getBingoRules, getBingos } from './bingo.ts';
import { bingoIdAt, bingoNumber, bingoSchedule } from './bingo-rules.ts';
import type { Db, Queries } from './db.ts';
import { getHouse } from './house.ts';
import { lowered as lower, offerRace, spinCuts } from './odds-cut.ts';
import { getDraws, getKenoRules, voidDraws } from './keno.ts';
import { drawIdAt, drawNumber, drawSchedule } from './keno-rules.ts';
import type { PairPrice, RaceResult, Runner, Schedule } from './racing.ts';
import { raceIdAt, rulesOf, scheduleOf } from './schedule.ts';
import { getSpinRules, getSpins } from './spin.ts';
import { GROUP_SPOTS, numbersOf, spinIdAt, spinNumber, spinOdds, spinSchedule, WHEEL, type Spot } from './spin-rules.ts';
import { raceName, SPORTS, type Condition, type Sport } from './sports.ts';
import { applyAutomaticTestPicks } from './test-mode.ts';

export type PublicRunner = Omit<Runner, 'chance'>;
export type Room = Schedule & {
  now: number;
  sport: Sport;
  id: number;
  /** Such as “Horse race 12”. */
  name: string;
  condition: Condition;
  runners: PublicRunner[];
  quinella: PairPrice[];
  exacta: PairPrice[];
  trifecta?: number[];
  hash: string;
  /** The system picked the result in test mode. Never on the live site. */
  test: boolean;
  seconds: number;
  /** Running speed in percent. */
  pace: number;
  /** Null until the race starts, so nobody can see it while betting is possible. */
  result: RaceResult | null;
  settled: boolean;
  /** Cancelled, with stakes returned. The race is not shown. */
  void: boolean;
  /** Whether bets are being taken at all. The race has its own closing time on top. */
  betting: boolean;
  stakes: { min: number; max: number };
  /** The race before this one. */
  last: { id: number; void: boolean; winner: { trap: number; number?: number; name: string }; bets: RaceBet[] };
  user: { balance: number } | null;
  bets: RaceBet[];
};

/** Null while racing is paused. */
export async function buildRoom(
  db: Db, sport: Sport, user: { id: number; balance: number } | null, now: number,
): Promise<Room | null> {
  await applyAutomaticTestPicks(db, now);
  const id = await raceIdAt(db, sport, now);
  if (id === null) return null;
  const house = await getHouse(db);
  const races = await getRaces(db, [id, id - 1]);
  const voids = await voidRaces(db, [id, id - 1]);
  // With the odds new bets get now, which go down where much is staked. See odds-cut.ts.
  const race = await offerRace(db, races.get(id)!, user?.id ?? null, now);
  const before = races.get(id - 1)!;
  const cancelled = voids.has(id);
  const winner = before.runners[before.result.order[0] - 1];
  const schedule = await scheduleOf(db, id);
  return {
    ...schedule,
    now,
    sport,
    id,
    name: raceName(id),
    condition: race.condition,
    runners: race.runners.map(({ chance: _, ...runner }) => runner),
    quinella: race.quinella,
    exacta: race.exacta,
    trifecta: race.trifecta,
    hash: race.hash,
    test: Boolean(race.test),
    seconds: SPORTS[sport].seconds,
    pace: (await rulesOf(db))(id).pace ?? 100,
    result: now >= schedule.startsAt && !cancelled ? race.result : null,
    settled: now >= schedule.settlesAt,
    void: cancelled,
    betting: house.betting,
    stakes: { min: house.minStake, max: house.maxStake },
    last: {
      id: before.id,
      void: voids.has(before.id),
      winner: { trap: winner.trap, number: winner.number, name: winner.name },
      bets: user ? await raceBets(db, user.id, before.id) : [],
    },
    user: user && { balance: user.balance },
    bets: user ? await raceBets(db, user.id, id) : [],
  };
}

const SHOWN_BEFORE = 5;

export type KenoRoom = Schedule & {
  now: number;
  id: number;
  number: number;
  /** What each bet pays. See payTable in lib/keno-rules.ts. */
  pays: number[][];
  hash: string;
  /** The system picked the result in test mode. Never on the live site. */
  test: boolean;
  /** In the order they come out. Null until the draw starts. */
  result: number[] | null;
  settled: boolean;
  void: boolean;
  betting: boolean;
  stakes: { min: number; max: number };
  /** The draws before this one, latest first. */
  before: { id: number; number: number; void: boolean; numbers: number[] }[];
  user: { balance: number } | null;
  bets: KenoBet[];
  /** Bets on the draw before this one. */
  lastBets: KenoBet[];
};

export async function buildKeno(db: Db, user: { id: number; balance: number } | null, now: number): Promise<KenoRoom> {
  await applyAutomaticTestPicks(db, now);
  const id = drawIdAt(now);
  const house = await getHouse(db);
  const rules = await getKenoRules(db);
  const ids = Array.from({ length: SHOWN_BEFORE + 1 }, (_, i) => id - i);
  const draws = await getDraws(db, ids);
  const voids = await voidDraws(db, ids);
  const draw = draws.get(id)!;
  const schedule = drawSchedule(id);
  return {
    ...schedule,
    now,
    id,
    number: drawNumber(id),
    pays: draw.pays,
    hash: draw.hash,
    test: Boolean(draw.test),
    result: now >= schedule.startsAt && !voids.has(id) ? draw.numbers : null,
    settled: now >= schedule.settlesAt,
    void: voids.has(id),
    betting: house.betting && rules.open,
    stakes: { min: house.minStake, max: rules.maxStake },
    before: ids.slice(1).map((id) => ({
      id, number: drawNumber(id), void: voids.has(id), numbers: draws.get(id)!.numbers.toSorted((a, b) => a - b),
    })),
    user: user && { balance: user.balance },
    bets: user ? await drawBets(db, user.id, id) : [],
    lastBets: user ? await drawBets(db, user.id, id - 1) : [],
  };
}

export type SpinRoom = Schedule & {
  now: number;
  id: number;
  number: number;
  hash: string;
  /** The system picked the result in test mode. Never on the live site. */
  test: boolean;
  /** Where the ball stops. Null until the spin starts. */
  result: number | null;
  settled: boolean;
  void: boolean;
  betting: boolean;
  stakes: { min: number; max: number };
  /** The spins before this one, latest first. */
  before: { id: number; number: number; void: boolean; result: number }[];
  user: { balance: number } | null;
  bets: SpinBet[];
  /** Bets on the spin before this one. */
  lastBets: SpinBet[];
  /** Odds in hundredths of bets whose odds are lower than usual now, because much is staked. See odds-cut.ts. */
  lowered: Partial<Record<Spot, number>>;
};

const ALL_SPOTS: Spot[] = [...WHEEL.map((n): Spot => `N${n}`), ...GROUP_SPOTS];

async function loweredSpots(db: Queries, spinId: number, shopId: number | null, now: number) {
  const cut = await spinCuts(db, spinId, shopId, now);
  const lowered: Partial<Record<Spot, number>> = {};
  for (const spot of ALL_SPOTS) {
    const picks = numbersOf(spot);
    const odds = lower(spinOdds(picks), cut(picks));
    if (odds !== spinOdds(picks)) lowered[spot] = odds;
  }
  return lowered;
}

/** Spins shown on the page, with the latest results. */
const SPINS_BEFORE = 12;

export async function buildSpin(db: Db, user: { id: number; balance: number } | null, now: number): Promise<SpinRoom> {
  await applyAutomaticTestPicks(db, now);
  const id = spinIdAt(now);
  const house = await getHouse(db);
  const rules = await getSpinRules(db);
  const ids = Array.from({ length: SPINS_BEFORE + 1 }, (_, i) => id - i);
  const spins = await getSpins(db, ids);
  const voids = await voidDraws(db, ids);
  const schedule = spinSchedule(id);
  return {
    ...schedule,
    now,
    id,
    number: spinNumber(id),
    hash: spins.get(id)!.hash,
    test: Boolean(spins.get(id)!.test),
    result: now >= schedule.startsAt && !voids.has(id) ? spins.get(id)!.number : null,
    settled: now >= schedule.settlesAt,
    void: voids.has(id),
    betting: house.betting && rules.open,
    stakes: { min: house.minStake, max: rules.maxStake },
    before: ids.slice(1).map((id) => ({ id, number: spinNumber(id), void: voids.has(id), result: spins.get(id)!.number })),
    user: user && { balance: user.balance },
    bets: user ? await spinBets(db, user.id, id) : [],
    lastBets: user ? await spinBets(db, user.id, id - 1) : [],
    lowered: await loweredSpots(db, id, user?.id ?? null, now),
  };
}

export type BingoRoom = Schedule & {
  now: number;
  id: number;
  number: number;
  /** What a card pays by lines completed. See bingoPays in lib/bingo-rules.ts. */
  pays: number[];
  hash: string;
  /** The system picked the result in test mode. Never on the live site. */
  test: boolean;
  /** The balls in the order they come out. Null until the draw starts. */
  result: number[] | null;
  settled: boolean;
  void: boolean;
  betting: boolean;
  stakes: { min: number; max: number };
  /** The draws before this one, latest first, with their balls lowest first. */
  before: { id: number; number: number; void: boolean; numbers: number[] }[];
  user: { balance: number } | null;
  bets: BingoBet[];
  /** Bets on the draw before this one. */
  lastBets: BingoBet[];
};

export async function buildBingo(db: Db, user: { id: number; balance: number } | null, now: number): Promise<BingoRoom> {
  await applyAutomaticTestPicks(db, now);
  const id = bingoIdAt(now);
  const house = await getHouse(db);
  const rules = await getBingoRules(db);
  const ids = Array.from({ length: SHOWN_BEFORE + 1 }, (_, i) => id - i);
  const draws = await getBingos(db, ids);
  const voids = await voidDraws(db, ids);
  const draw = draws.get(id)!;
  const schedule = bingoSchedule(id);
  return {
    ...schedule,
    now,
    id,
    number: bingoNumber(id),
    pays: draw.pays,
    hash: draw.hash,
    test: Boolean(draw.test),
    result: now >= schedule.startsAt && !voids.has(id) ? draw.numbers : null,
    settled: now >= schedule.settlesAt,
    void: voids.has(id),
    betting: house.betting && rules.open,
    stakes: { min: house.minStake, max: rules.maxStake },
    before: ids.slice(1).map((id) => ({
      id, number: bingoNumber(id), void: voids.has(id), numbers: draws.get(id)!.numbers.toSorted((a, b) => a - b),
    })),
    user: user && { balance: user.balance },
    bets: user ? await bingoBets(db, user.id, id) : [],
    lastBets: user ? await bingoBets(db, user.id, id - 1) : [],
  };
}
