import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { BetList } from '@/components/BetList';
import { listBets } from '@/lib/betting';
import { getDb } from '@/lib/db';
import { credits, raceTime } from '@/lib/format';
import { bingoNumber, bingoSchedule } from '@/lib/bingo-rules';
import { drawNumber, drawSchedule } from '@/lib/keno-rules';
import { spinNumber, spinSchedule } from '@/lib/spin-rules';
import { schedulesOf } from '@/lib/schedule';
import { currentUser } from '@/lib/session';
import { raceName } from '@/lib/sports';

export const metadata: Metadata = { title: 'My bets' };

export default async function BetsPage() {
  const user = await currentUser();
  if (!user) redirect('/login');
  const db = await getDb();
  const bets = await listBets(db, user.id);
  const schedule = await schedulesOf(db);
  const done = bets.filter((b) => b.status !== 'OPEN');
  const net = done.reduce((sum, b) => sum + b.paid - b.stake, 0);

  return (
    <section className="panel page">
      <h1>My bets</h1>
      {bets.length === 0 ? (
        <p>You haven’t placed a bet yet. <Link href="/">Go to the race</Link></p>
      ) : (
        <>
          {bets.length === 100 && <p className="muted">Showing your latest 100 bets.</p>}
          {done.length > 0 && (
            <p className="muted">
              {done.length} finished {done.length === 1 ? 'bet' : 'bets'}, {net < 0 ? 'down' : 'up'}{' '}
              {credits(Math.abs(net))} in total.
            </p>
          )}
          <BetList
            bets={bets}
            label={(bet) => {
              const [name, at, page] = bet.type === 'BINGO'
                ? [`Bingo ${bingoNumber(bet.drawId)}`, bingoSchedule(bet.drawId), `/results/bingo/${bet.drawId}`]
                : bet.type === 'KENO'
                ? [`Keno ${drawNumber(bet.drawId)}`, drawSchedule(bet.drawId), `/results/keno/${bet.drawId}`]
                : bet.type === 'SPIN'
                  ? [`Spin ${spinNumber(bet.drawId)}`, spinSchedule(bet.drawId), `/results/spin/${bet.drawId}`]
                  : [raceName(bet.raceId), schedule(bet.raceId), `/results/${bet.raceId}`];
              const label = `${name}, ${raceTime(at.startsAt)}`;
              return bet.status === 'OPEN' ? label : <Link href={page}>{label}</Link>;
            }}
          />
        </>
      )}
    </section>
  );
}
