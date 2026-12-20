import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { BetList } from '@/components/BetList';
import { listBets } from '@/lib/betting';
import { getDb } from '@/lib/db';
import { credits, raceTime } from '@/lib/format';
import { raceNumber } from '@/lib/racing';
import { scheduleOf } from '@/lib/schedule';
import { currentUser } from '@/lib/session';

export const metadata: Metadata = { title: 'My bets' };

export default async function BetsPage() {
  const user = await currentUser();
  if (!user) redirect('/login');
  const db = getDb();
  const bets = listBets(db, user.id);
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
            raceLabel={(bet) => {
              const label = `Race ${raceNumber(bet.raceId)}, ${raceTime(scheduleOf(db, bet.raceId).startsAt)}`;
              return bet.status === 'OPEN' ? label : <Link href={`/results/${bet.raceId}`}>{label}</Link>;
            }}
          />
        </>
      )}
    </section>
  );
}
