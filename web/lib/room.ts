// What the race page is allowed to show at a given moment.
import type { DatabaseSync } from 'node:sqlite';
import { canTopUp, getRace, listBets, type Bet } from './betting.ts';
import {
  RACE_SECONDS, raceIdAt, raceNumber, scheduleOf,
  type Condition, type ExactaPrice, type RaceResult, type Runner, type Schedule,
} from './racing.ts';

export type PublicRunner = Omit<Runner, 'chance'>;
export type Room = Schedule & {
  now: number;
  id: number;
  number: number;
  condition: Condition;
  runners: PublicRunner[];
  exacta: ExactaPrice[];
  hash: string;
  seconds: number;
  /** Null until the race starts, so nobody can see it while betting is possible. */
  result: RaceResult | null;
  settled: boolean;
  user: { balance: number; canTopUp: boolean } | null;
  bets: Bet[];
};

export function buildRoom(db: DatabaseSync, user: { id: number; balance: number } | null, now: number): Room {
  const id = raceIdAt(now);
  const race = getRace(db, id);
  const schedule = scheduleOf(id);
  return {
    ...schedule,
    now,
    id,
    number: raceNumber(id),
    condition: race.condition,
    runners: race.runners.map(({ chance: _, ...runner }) => runner),
    exacta: race.exacta,
    hash: race.hash,
    seconds: RACE_SECONDS,
    result: now >= schedule.startsAt ? race.result : null,
    settled: now >= schedule.settlesAt,
    user: user && { balance: user.balance, canTopUp: canTopUp(db, user.id) },
    bets: user ? listBets(db, user.id, id) : [],
  };
}
