import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { Ball } from '@/components/BetPick';
import { ResultTabs } from '@/components/ResultTabs';
import { getDb } from '@/lib/db';
import { raceTime } from '@/lib/format';
import { getDraws, voidDraws } from '@/lib/keno';
import { drawNumber, drawSchedule, lastDrawn } from '@/lib/keno-rules';
import { applyAutomaticTestPicks } from '@/lib/test-mode';

export const metadata: Metadata = { title: 'Keno results' };

export default async function KenoResultsPage() {
  await connection();
  const db = await getDb();
  const now = Date.now();
  await applyAutomaticTestPicks(db, now);
  const latest = lastDrawn(now);
  const ids = Array.from({ length: 20 }, (_, i) => latest - i);
  const draws = await getDraws(db, ids);
  const voids = await voidDraws(db, ids);
  return (
    <section className="panel page">
      <h1>Results</h1>
      <ResultTabs game="keno" />
      <p className="muted">The last 20 draws. Open one to check it.</p>
      <ul className="bet-list">
        {[...draws.values()].map((draw) => (
          <li key={draw.id}>
            <div>
              <Link href={`/results/keno/${draw.id}`}>Keno {drawNumber(draw.id)}</Link>
              <span className="sub">{raceTime(drawSchedule(draw.id).startsAt)}{voids.has(draw.id) && ' (void)'}</span>
            </div>
            <div className="balls">{draw.numbers.toSorted((a, b) => a - b).map((n) => <Ball key={n} n={n} />)}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}
