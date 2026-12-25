import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { ResultTabs } from '@/components/ResultTabs';
import { getDb } from '@/lib/db';
import { raceTime } from '@/lib/format';
import { voidDraws } from '@/lib/keno';
import { getSpins } from '@/lib/spin';
import { colourOf, lastSpun, spinNumber, spinSchedule } from '@/lib/spin-rules';
import { applyAutomaticTestPicks } from '@/lib/test-mode';

export const metadata: Metadata = { title: 'Spin results' };

export default async function SpinResultsPage() {
  await connection();
  const db = await getDb();
  const now = Date.now();
  await applyAutomaticTestPicks(db, now);
  const latest = lastSpun(now);
  const ids = Array.from({ length: 30 }, (_, i) => latest - i);
  const spins = await getSpins(db, ids);
  const voids = await voidDraws(db, ids);
  return (
    <section className="panel page">
      <h1>Results</h1>
      <ResultTabs game="spin" />
      <p className="muted">The last 30 spins. Open one to check it.</p>
      <ul className="bet-list">
        {[...spins.values()].map((spin) => (
          <li key={spin.id}>
            <div>
              <Link href={`/results/spin/${spin.id}`}>Spin {spinNumber(spin.id)}</Link>
              <span className="sub">{raceTime(spinSchedule(spin.id).startsAt)}{voids.has(spin.id) && ' (void)'}</span>
            </div>
            {!voids.has(spin.id) && <span className={`spin-number spin-${colourOf(spin.number)}`}>{spin.number}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
