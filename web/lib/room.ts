// What the race page is allowed to show at a given moment.
import { getRaces, listBets, voidRaces, type Bet } from './betting.ts';
import type { Queries } from './db.ts';
import { getHouse } from './house.ts';
import {
  RACE_SECONDS, raceNumber, type Condition, type PairPrice, type RaceResult, type Runner, type Schedule,
} from './racing.ts';
import { raceIdAt, scheduleOf } from './schedule.ts';

export type PublicRunner = Omit<Runner, 'chance'>;
export type Room = Schedule & {
  now: number;
  id: number;
  number: number;
  condition: Condition;
  runners: PublicRunner[];
  quinella: PairPrice[];
  exacta: PairPrice[];
  hash: string;
  seconds: number;
  /** Null until the race starts, so nobody can see it while betting is possible. */
  result: RaceResult | null;
  settled: boolean;
  /** Cancelled, with stakes returned. The race is not shown. */
  void: boolean;
  /** Whether bets are being taken at all. The race has its own closing time on top. */
  betting: boolean;
  stakes: { min: number; max: number };
  /** The race before this one. */
  last: { id: number; number: number; void: boolean; winner: { trap: number; name: string }; bets: Bet[] };
  user: { balance: number } | null;
  bets: Bet[];
};

/** Null while racing is paused. */
export async function buildRoom(
  db: Queries, user: { id: number; balance: number } | null, now: number,
): Promise<Room | null> {
  const id = await raceIdAt(db, now);
  if (id === null) return null;
  const house = await getHouse(db);
  const races = await getRaces(db, [id, id - 1]);
  const voids = await voidRaces(db, [id, id - 1]);
  const race = races.get(id)!;
  const before = races.get(id - 1)!;
  const cancelled = voids.has(id);
  const winner = before.runners[before.result.order[0] - 1];
  const schedule = await scheduleOf(db, id);
  return {
    ...schedule,
    now,
    id,
    number: raceNumber(id),
    condition: race.condition,
    runners: race.runners.map(({ chance: _, ...runner }) => runner),
    quinella: race.quinella,
    exacta: race.exacta,
    hash: race.hash,
    seconds: RACE_SECONDS,
    result: now >= schedule.startsAt && !cancelled ? race.result : null,
    settled: now >= schedule.settlesAt,
    void: cancelled,
    betting: house.betting,
    stakes: { min: house.minStake, max: house.maxStake },
    last: {
      id: before.id,
      number: raceNumber(before.id),
      void: voids.has(before.id),
      winner: { trap: winner.trap, name: winner.name },
      bets: user ? await listBets(db, user.id, before.id) : [],
    },
    user: user && { balance: user.balance },
    bets: user ? await listBets(db, user.id, id) : [],
  };
}
