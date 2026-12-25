import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SpinBoard } from '@/components/SpinBoard';
import { getDb } from '@/lib/db';
import { raceTime } from '@/lib/format';
import { voidDraws } from '@/lib/keno';
import { getSpin } from '@/lib/spin';
import { colourOf, isSpin, spinNumber, spinSchedule } from '@/lib/spin-rules';
import { applyAutomaticTestPicks } from '@/lib/test-mode';

type Props = { params: Promise<{ id: string }> };

const isSpinId = (id: string) => /^\d{10}$/.test(id) && isSpin(Number(id));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: isSpinId(id) ? `Spin ${spinNumber(Number(id))} result` : 'Spin result' };
}

export default async function SpinPage({ params }: Props) {
  const { id } = await params;
  // Spins that have not finished are treated as missing, so results can't be read early.
  const now = Date.now();
  if (!isSpinId(id) || spinSchedule(Number(id)).settlesAt > now) notFound();
  const db = await getDb();
  await applyAutomaticTestPicks(db, now);
  const spin = await getSpin(db, Number(id));
  const cancelled = (await voidDraws(db, [spin.id])).has(spin.id);
  const colour = colourOf(spin.number);
  return (
    <div className="page">
      <p><Link href="/results/spin">All Spin results</Link></p>
      <h1>Spin {spinNumber(spin.id)}</h1>
      <p className="muted">{raceTime(spinSchedule(spin.id).startsAt)}</p>
      {cancelled ? (
        <p className="notice bad">This spin was made void and all stakes were returned.</p>
      ) : (
        <section className="panel">
          <p className={`spin-result spin-${colour}`}>
            <span>{spin.number}</span><small>{spin.number === 0 ? 'Zero' : colour === 'red' ? 'Red' : 'Black'}</small>
          </p>
          <SpinBoard result={spin.number} />
        </section>
      )}
      {spin.test ? (
        <section className="panel test-mark">
          <h2>Test result</h2>
          <p>The system picked the least-staked number in test mode. Ties were chosen at random.</p>
        </section>
      ) : (
        <section className="panel">
          <h2>Check the spin</h2>
          <p>
            The seed below decided this number. Its SHA-256 fingerprint was shown while betting was open, so the result
            could not be changed afterwards.
          </p>
          <dl className="proof">
            <dt>Fingerprint</dt><dd>{spin.hash}</dd>
            <dt>Seed</dt><dd>{spin.seed}</dd>
          </dl>
        </section>
      )}
    </div>
  );
}
