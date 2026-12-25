import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { BingoBall } from '@/components/BingoStage';
import { ResultTabs } from '@/components/ResultTabs';
import { getBingos } from '@/lib/bingo';
import { bingoNumber, bingoSchedule, lastBingo } from '@/lib/bingo-rules';
import { getDb } from '@/lib/db';
import { raceTime } from '@/lib/format';
import { voidDraws } from '@/lib/keno';
import { applyAutomaticTestPicks } from '@/lib/test-mode';

export const metadata: Metadata = { title: 'Bingo results' };

export default async function BingoResultsPage() {
  await connection();
  const db = await getDb();
  const now = Date.now();
  await applyAutomaticTestPicks(db, now);
  const latest = lastBingo(now);
  const ids = Array.from({ length: 20 }, (_, i) => latest - i);
  const draws = await getBingos(db, ids);
  const voids = await voidDraws(db, ids);
  return (
    <section className="panel page">
      <h1>Results</h1>
      <ResultTabs game="bingo" />
      <p className="muted">The last 20 draws, with their 35 balls. Open one to check a card against it.</p>
      <ul className="bet-list">
        {[...draws.values()].map((draw) => (
          <li key={draw.id}>
            <div>
              <Link href={`/results/bingo/${draw.id}`}>Bingo {bingoNumber(draw.id)}</Link>
              <span className="sub">{raceTime(bingoSchedule(draw.id).startsAt)}{voids.has(draw.id) && ' (void)'}</span>
            </div>
            <div className="balls">{draw.numbers.toSorted((a, b) => a - b).map((n) => <BingoBall key={n} n={n} />)}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}
