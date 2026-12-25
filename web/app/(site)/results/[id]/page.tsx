import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Replay } from '@/components/Replay';
import { Trap } from '@/components/Trap';
import { getRace, isVoid } from '@/lib/betting';
import { getDb } from '@/lib/db';
import { BET_TYPE, decimal, raceTime } from '@/lib/format';
import { oddsFor } from '@/lib/payout';
import { rulesOf, scheduleOf } from '@/lib/schedule';
import { numberOf, raceName, SIZE, sportOf, SPORTS } from '@/lib/sports';
import { applyAutomaticTestPicks } from '@/lib/test-mode';

type Props = { params: Promise<{ id: string }> };

const isRaceId = (id: string) => /^\d{1,10}$/.test(id);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: isRaceId(id) ? `${raceName(Number(id))} result` : 'Race result' };
}

export default async function ResultPage({ params }: Props) {
  const { id } = await params;
  // Races that have not finished are treated as missing, so results can't be read early.
  const db = await getDb();
  if (!isRaceId(id)) notFound();
  const now = Date.now();
  const { startsAt, settlesAt } = await scheduleOf(db, Number(id));
  if (settlesAt > now) notFound();
  await applyAutomaticTestPicks(db, now);
  const race = await getRace(db, Number(id));
  const cancelled = await isVoid(db, race.id);
  const sport = sportOf(race.id);
  const { One, seconds, conditions, results, bets } = SPORTS[sport];
  const singles = bets.filter((type) => SIZE[type] === 1);

  return (
    <div className="page">
      <p><Link href={results}>All results</Link></p>
      <h1>{raceName(race.id)}</h1>
      <p className="muted">{raceTime(startsAt)}. Track: {conditions[race.condition]}</p>
      {cancelled && <p className="notice bad">This race was made void and all stakes were returned.</p>}
      <Replay
        sport={sport} raceId={race.id} seconds={seconds} pace={(await rulesOf(db))(race.id).pace ?? 100} result={race.result}
        runners={race.runners.map(({ trap, number, name }) => ({ trap, number, name }))}
      />
      <section className="panel">
        <h2>Finishing order</h2>
        <div className="scroll">
          <table className="results">
            <thead>
              <tr>
                <th>Place</th><th>{One}</th><th className="num">Time</th>
                {singles.map((type) => <th key={type} className="num">{BET_TYPE[type]} odds</th>)}
              </tr>
            </thead>
            <tbody>
              {race.result.order.map((trap, i) => {
                const runner = race.runners[trap - 1];
                return (
                  <tr key={trap}>
                    <td>{i + 1}</td>
                    <td><span className="winner"><Trap n={numberOf(runner)} sport={sport} small /> {runner.name}</span></td>
                    <td className="num">{race.result.times[i].toFixed(2)}s</td>
                    {singles.map((type) => (
                      <td key={type} className="num">{decimal(oddsFor(race, { type, first: trap, second: null })!)}</td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      {race.test ? (
        <section className="panel test-mark">
          <h2>Test result</h2>
          <p>The system picked the lowest-stake runner in test mode. Ties were chosen at random.</p>
        </section>
      ) : (
        <section className="panel">
          <h2>Check the draw</h2>
          <p>
            The seed below decided this race. Its SHA-256 fingerprint was shown while betting was open, so the
            result could not be changed afterwards.
          </p>
          <dl className="proof">
            <dt>Fingerprint</dt><dd>{race.hash}</dd>
            <dt>Seed</dt><dd>{race.seed}</dd>
          </dl>
        </section>
      )}
    </div>
  );
}
