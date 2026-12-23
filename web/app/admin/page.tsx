import Link from 'next/link';
import { RaceControl } from '@/components/RaceControl';
import { Waiting } from '@/components/Waiting';
import { overview } from '@/lib/admin';
import { getDb } from '@/lib/db';
import { credits, signed } from '@/lib/format';
import { requireAdmin } from '@/lib/session';

export default async function AdminPage() {
  await requireAdmin();
  const { today, all, open, users, newToday, held, days } = await overview(await getDb(), Date.now());
  const tiles = [
    ['Profit today', signed(today.staked - today.paid), `${credits(today.staked)} staked, ${credits(today.paid)} paid`],
    ['Profit in total', signed(all.staked - all.paid), `${credits(all.staked)} staked, ${credits(all.paid)} paid`],
    ['Open bets', String(open.bets), `${credits(open.staked)} staked`],
    ['Bets finished today', String(today.bets), 'from all players'],
    ['Accounts', String(users), `${newToday} new today`],
    ['Held by players', credits(held), 'credits in all accounts'],
  ];
  return (
    <Waiting>
      <h1>Overview</h1>
      <dl className="tiles">
        {tiles.map(([label, value, note]) => (
          <div key={label} className="panel">
            <dt>{label}</dt>
            <dd><strong>{value}</strong><span className="muted">{note}</span></dd>
          </div>
        ))}
      </dl>
      <RaceControl sport="dogs" />
      <RaceControl sport="horses" />
      <RaceControl sport="motorbikes" />
      <RaceControl sport="cars" />
      <section className="panel">
        <h2>Last 14 days</h2>
        {days.length === 0 ? (
          <p className="muted">Finished bets will be added up here, day by day.</p>
        ) : (
          <div className="scroll">
            <table className="results">
              <thead>
                <tr>
                  <th>Day</th><th className="num">Bets</th><th className="num">Staked</th><th className="num">Paid</th>
                  <th className="num">Profit</th>
                </tr>
              </thead>
              <tbody>
                {days.map((day) => (
                  <tr key={day.day}>
                    <td>{day.day}</td>
                    <td className="num">{day.bets}</td>
                    <td className="num">{credits(day.staked)}</td>
                    <td className="num">{credits(day.paid)}</td>
                    <td className="num"><strong>{signed(day.staked - day.paid)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted">
          Finished bets only. Refunded bets are left out.{' '}
          <Link href="/admin/bets">See all bets</Link>
        </p>
      </section>
    </Waiting>
  );
}
