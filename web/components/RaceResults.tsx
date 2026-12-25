import Link from 'next/link';
import { connection } from 'next/server';
import { getRaces, voidRaces } from '@/lib/betting';
import { getDb } from '@/lib/db';
import { BET_TYPE, decimal, raceTime } from '@/lib/format';
import { oddsFor } from '@/lib/payout';
import { lastFinished, schedulesOf } from '@/lib/schedule';
import { numberOf, raceName, SIZE, SPORTS, type BetType, type Selection, type Sport } from '@/lib/sports';
import { applyAutomaticTestPicks } from '@/lib/test-mode';
import { ResultTabs } from './ResultTabs';
import { Trap, TrapList } from './Trap';

/** The bet of one kind that won. */
function winningBet(type: BetType, [first, second, third]: number[]): Selection {
  if (type === 'QUINELLA') return { type, first: Math.min(first, second), second: Math.max(first, second) };
  return { type, first, second: SIZE[type] > 1 ? second : null, third: SIZE[type] > 2 ? third : null };
}

/** The latest races of one sport, with what the winning bets paid. */
export async function RaceResults({ sport }: { sport: Sport }) {
  await connection();
  const db = await getDb();
  const now = Date.now();
  await applyAutomaticTestPicks(db, now);
  const latest = await lastFinished(db, sport, now);
  const ids = Array.from({ length: 20 }, (_, i) => latest - i);
  const races = await getRaces(db, ids);
  const voids = await voidRaces(db, ids);
  const schedule = await schedulesOf(db);
  const paid = SPORTS[sport].bets.filter((type) => type === 'WIN' || SIZE[type] > 1);

  return (
    <section className="panel page">
      <h1>Results</h1>
      <ResultTabs game={sport} />
      <p className="muted">The last 20 races. Open one to watch it again.</p>
      <div className="scroll">
        <table className="results">
          <thead>
            <tr>
              <th>Race</th><th>Winner</th><th>Finish</th>
              {paid.map((type) => <th key={type} className="num">{BET_TYPE[type]}</th>)}
            </tr>
          </thead>
          <tbody>
            {[...races.values()].map((race) => {
              const { order } = race.result;
              return (
                <tr key={race.id}>
                  <td>
                    <Link href={`/results/${race.id}`}>{raceName(race.id)}</Link>
                    <span className="sub">{raceTime(schedule(race.id).startsAt)}{voids.has(race.id) && ' (void)'}</span>
                  </td>
                  <td>
                    <span className="winner"><Trap n={numberOf(race.runners[order[0] - 1])} sport={sport} small /> {race.runners[order[0] - 1].name}</span>
                  </td>
                  <td><TrapList order={order.map((trap) => numberOf(race.runners[trap - 1]))} sport={sport} label="Finishing order" /></td>
                  {paid.map((type) => (
                    <td key={type} className="num">{decimal(oddsFor(race, winningBet(type, order))!)}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
