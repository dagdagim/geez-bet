import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Ball } from '@/components/BetPick';
import { KenoBoard } from '@/components/KenoBoard';
import { getDb } from '@/lib/db';
import { raceTime } from '@/lib/format';
import { getDraw, voidDraws } from '@/lib/keno';
import { drawNumber, drawSchedule } from '@/lib/keno-rules';
import { isSpin } from '@/lib/spin-rules';
import { isBingo } from '@/lib/bingo-rules';
import { applyAutomaticTestPicks } from '@/lib/test-mode';

type Props = { params: Promise<{ id: string }> };

const isDrawId = (id: string) => /^\d{1,10}$/.test(id) && !isSpin(Number(id)) && !isBingo(Number(id)); // spins and Bingo share the numbering

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: isDrawId(id) ? `Keno ${drawNumber(Number(id))} result` : 'Keno result' };
}

export default async function DrawPage({ params }: Props) {
  const { id } = await params;
  // Draws that have not finished are treated as missing, so results can't be read early.
  const now = Date.now();
  if (!isDrawId(id) || drawSchedule(Number(id)).settlesAt > now) notFound();
  const db = await getDb();
  await applyAutomaticTestPicks(db, now);
  const draw = await getDraw(db, Number(id));
  const cancelled = (await voidDraws(db, [draw.id])).has(draw.id);
  return (
    <div className="page">
      <p><Link href="/results/keno">All Keno results</Link></p>
      <h1>Keno {drawNumber(draw.id)}</h1>
      <p className="muted">{raceTime(drawSchedule(draw.id).startsAt)}</p>
      {cancelled && <p className="notice bad">This draw was made void and all stakes were returned.</p>}
      <section className="panel">
        <KenoBoard drawn={draw.numbers} />
        <h2>In the order they came out</h2>
        <div className="balls">{draw.numbers.map((n) => <Ball key={n} n={n} />)}</div>
      </section>
      {draw.test ? (
        <section className="panel test-mark">
          <h2>Test result</h2>
          <p>The system picked the least-staked numbers in test mode. Ties were chosen at random.</p>
        </section>
      ) : (
        <section className="panel">
          <h2>Check the draw</h2>
          <p>
            The seed below decided these numbers. Its SHA-256 fingerprint was shown while betting was open, so the result
            could not be changed afterwards.
          </p>
          <dl className="proof">
            <dt>Fingerprint</dt><dd>{draw.hash}</dd>
            <dt>Seed</dt><dd>{draw.seed}</dd>
          </dl>
        </section>
      )}
    </div>
  );
}
