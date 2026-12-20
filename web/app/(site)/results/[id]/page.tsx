import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Replay } from '@/components/Replay';
import { Trap } from '@/components/Trap';
import { getRace, isVoid } from '@/lib/betting';
import { getDb } from '@/lib/db';
import { CONDITION, decimal, raceTime } from '@/lib/format';
import { RACE_SECONDS, raceNumber } from '@/lib/racing';
import { scheduleOf } from '@/lib/schedule';

type Props = { params: Promise<{ id: string }> };

const isRaceId = (id: string) => /^\d{1,10}$/.test(id);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: isRaceId(id) ? `Race ${raceNumber(Number(id))} result` : 'Race result' };
}

export default async function ResultPage({ params }: Props) {
  const { id } = await params;
  // Races that have not finished are treated as missing, so results can't be read early.
  const db = await getDb();
  if (!isRaceId(id)) notFound();
  const { startsAt, settlesAt } = await scheduleOf(db, Number(id));
  if (settlesAt > Date.now()) notFound();
  const race = await getRace(db, Number(id));
  const cancelled = await isVoid(db, race.id);

  return (
    <div className="page">
      <p><Link href="/results">All results</Link></p>
      <h1>Race {raceNumber(race.id)}</h1>
      <p className="muted">{raceTime(startsAt)}. Track: {CONDITION[race.condition]}</p>
      {cancelled && <p className="notice bad">This race was made void and all stakes were returned.</p>}
      <Replay
        raceId={race.id} seconds={RACE_SECONDS} result={race.result}
        runners={race.runners.map(({ trap, name }) => ({ trap, name }))}
      />
      <section className="panel">
        <h2>Finishing order</h2>
        <div className="scroll">
          <table className="results">
            <thead>
              <tr>
                <th>Place</th><th>Dog</th><th className="num">Time</th>
                <th className="num">Win odds</th><th className="num">Place odds</th>
              </tr>
            </thead>
            <tbody>
              {race.result.order.map((trap, i) => {
                const runner = race.runners[trap - 1];
                return (
                  <tr key={trap}>
                    <td>{i + 1}</td>
                    <td><span className="winner"><Trap n={trap} small /> {runner.name}</span></td>
                    <td className="num">{race.result.times[i].toFixed(2)}s</td>
                    <td className="num">{decimal(runner.win)}</td>
                    <td className="num">{decimal(runner.place)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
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
    </div>
  );
}
