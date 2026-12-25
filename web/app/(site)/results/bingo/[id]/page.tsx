import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BingoBoard } from '@/components/BingoBoard';
import { BingoCard } from '@/components/BingoCard';
import { BingoBall } from '@/components/BingoStage';
import { getBingo } from '@/lib/bingo';
import { bingoNumber, bingoSchedule, cardOf, CARDS, isBingo, isCard, linesDone, paysFor } from '@/lib/bingo-rules';
import { getDb } from '@/lib/db';
import { decimal, raceTime } from '@/lib/format';
import { voidDraws } from '@/lib/keno';
import { applyAutomaticTestPicks } from '@/lib/test-mode';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ card?: string }> };

const isBingoId = (id: string) => /^\d{10}$/.test(id) && isBingo(Number(id));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: isBingoId(id) ? `Bingo ${bingoNumber(Number(id))} result` : 'Bingo result' };
}

export default async function BingoDrawPage({ params, searchParams }: Props) {
  const { id } = await params;
  // Draws that have not finished are treated as missing, so results can't be read early.
  const now = Date.now();
  if (!isBingoId(id) || bingoSchedule(Number(id)).settlesAt > now) notFound();
  const db = await getDb();
  await applyAutomaticTestPicks(db, now);
  const draw = await getBingo(db, Number(id));
  const cancelled = (await voidDraws(db, [draw.id])).has(draw.id);
  const asked = Number((await searchParams).card);
  const card = isCard(asked) ? asked : null;
  const lines = card === null ? 0 : linesDone(cardOf(card), draw.numbers).length;
  return (
    <div className="page">
      <p><Link href="/results/bingo">All Bingo results</Link></p>
      <h1>Bingo {bingoNumber(draw.id)}</h1>
      <p className="muted">{raceTime(bingoSchedule(draw.id).startsAt)}</p>
      {cancelled && <p className="notice bad">This draw was made void and all stakes were returned.</p>}
      <section className="panel">
        <BingoBoard drawn={draw.numbers} />
        <h2>In the order they came out</h2>
        <div className="balls">{draw.numbers.map((n) => <BingoBall key={n} n={n} />)}</div>
      </section>
      <section className="panel">
        <h2>Check a card</h2>
        <form className="bingo-pick">
          <label htmlFor="card">Card number</label>
          <input id="card" name="card" inputMode="numeric" autoComplete="off" defaultValue={card ?? ''} placeholder={`1 to ${CARDS}`} />
          <button className="button secondary">Check</button>
        </form>
        {card !== null && (
          <>
            <BingoCard card={card} grid={cardOf(card)} drawn={draw.numbers} />
            <p className={lines > 0 ? 'status status-won' : 'status'}>
              {lines === 0 ? 'No lines: this card did not win.'
                : `${lines === 1 ? '1 line' : `${lines} lines`}: pays ${decimal(paysFor(draw.pays, lines))} times the stake.`}
            </p>
          </>
        )}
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
            The seed below decided these balls. Its SHA-256 fingerprint was shown while betting was open, so the result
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
