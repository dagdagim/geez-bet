import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { Trap, TrapList } from '@/components/Trap';
import { getRace } from '@/lib/betting';
import { getDb } from '@/lib/db';
import { decimal, raceTime } from '@/lib/format';
import { oddsFor, raceIdAt, raceNumber, scheduleOf } from '@/lib/racing';

export const metadata: Metadata = { title: 'Results' };

export default async function ResultsPage() {
  await connection();
  const now = Date.now();
  const current = raceIdAt(now);
  const latest = now >= scheduleOf(current).settlesAt ? current : current - 1;
  const races = Array.from({ length: 20 }, (_, i) => getRace(getDb(), latest - i));

  return (
    <section className="panel page">
      <h1>Results</h1>
      <p className="muted">The last 20 races. Open one to watch it again.</p>
      <div className="scroll">
        <table className="results">
          <thead>
            <tr>
              <th>Race</th><th>Winner</th><th className="num">Win</th><th>Finish</th><th className="num">Exacta</th>
            </tr>
          </thead>
          <tbody>
            {races.map((race) => {
              const [first, second] = race.result.order;
              const winner = race.runners[first - 1];
              return (
                <tr key={race.id}>
                  <td>
                    <Link href={`/results/${race.id}`}>Race {raceNumber(race.id)}</Link>
                    <span className="sub">{raceTime(scheduleOf(race.id).startsAt)}</span>
                  </td>
                  <td><span className="winner"><Trap n={first} small /> {winner.name}</span></td>
                  <td className="num">{decimal(winner.win)}</td>
                  <td><TrapList order={race.result.order} label="Finishing order" /></td>
                  <td className="num">{decimal(oddsFor(race, { type: 'EXACTA', first, second })!)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
