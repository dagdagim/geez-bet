import Link from 'next/link';
import { RaceControl } from '@/components/RaceControl';
import { Waiting } from '@/components/Waiting';
import { overview } from '@/lib/admin';
import { getDb } from '@/lib/db';
import { credits, localTime, signed } from '@/lib/format';
import { requireAdmin } from '@/lib/session';

export default async function AdminPage() {
  await requireAdmin();
  const { today, all, open, users, newToday, held, profit, buyers, days } = await overview(await getDb(), Date.now());
  const payments = (n: number) => `from ${n} approved ${n === 1 ? 'payment' : 'payments'}`;
  // Profit is what places pay the admin for credits; the bet margin is what the house keeps of the bets.
  const tiles = [
    ['Profit today', `${credits(profit.today.birr)} birr`, payments(profit.today.payments)],
    ['Profit this month', `${credits(profit.month.birr)} birr`, payments(profit.month.payments)],
    ['Profit in total', `${credits(profit.all.birr)} birr`, payments(profit.all.payments)],
    ['Bet margin today', signed(today.staked - today.paid), `${credits(today.staked)} staked, ${credits(today.paid)} paid`],
    ['Bet margin in total', signed(all.staked - all.paid), `${credits(all.staked)} staked, ${credits(all.paid)} paid`],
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
      <section className="panel">
        <h2>Places that bought credits</h2>
        {buyers.length === 0 ? (
          <p className="muted">Places will be listed here once one of their payments is approved.</p>
        ) : (
          <div className="scroll">
            <table className="results">
              <thead>
                <tr>
                  <th>Place</th><th className="num">Credits left</th><th className="num">Paid (birr)</th>
                  <th className="num">Credits bought</th><th className="num">Payments</th><th>Last payment</th>
                </tr>
              </thead>
              <tbody>
                {buyers.map((b) => (
                  <tr key={b.id}>
                    <td><Link href={`/admin/players/${b.id}`}>{b.name}</Link></td>
                    <td className="num"><strong>{credits(b.balance)}</strong></td>
                    <td className="num">{credits(b.birr)}</td>
                    <td className="num">{credits(b.bought)}</td>
                    <td className="num">{b.payments}</td>
                    <td>{localTime(b.last)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted">
          Credits left is what each place holds now, after selling tickets and being paid for winning ones.
        </p>
      </section>
      <RaceControl sport="dogs" />
      <RaceControl sport="horses" />
      <RaceControl sport="motorbikes" />
      <RaceControl sport="cars" />
      <section className="panel">
        <h2>Last 14 days</h2>
        {days.length === 0 ? (
          <p className="muted">Approved payments and finished bets will be added up here, day by day.</p>
        ) : (
          <div className="scroll">
            <table className="results">
              <thead>
                <tr>
                  <th>Day</th><th className="num">Profit (birr)</th><th className="num">Bets</th>
                  <th className="num">Staked</th><th className="num">Paid</th><th className="num">Bet margin</th>
                </tr>
              </thead>
              <tbody>
                {days.map((day) => (
                  <tr key={day.day}>
                    <td>{day.day}</td>
                    <td className="num"><strong>{credits(day.profit)}</strong></td>
                    <td className="num">{day.bets}</td>
                    <td className="num">{credits(day.staked)}</td>
                    <td className="num">{credits(day.paid)}</td>
                    <td className="num">{signed(day.staked - day.paid)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted">
          Profit is the birr places paid for credits, counted when the payment is approved, phone top-ups included.
          The bet margin counts finished bets only, in credits; refunded bets are left out.{' '}
          <Link href="/admin/payments">See payments</Link> · <Link href="/admin/bets">See all bets</Link>
        </p>
      </section>
    </Waiting>
  );
}
