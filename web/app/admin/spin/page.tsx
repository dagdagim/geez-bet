import type { Metadata } from 'next';
import Link from 'next/link';
import { cancelSpin, saveSpin } from '@/app/admin/actions';
import { ActionForm } from '@/components/ActionForm';
import { SpinBoard } from '@/components/SpinBoard';
import { Waiting } from '@/components/Waiting';
import { spinBook } from '@/lib/admin';
import { getDb } from '@/lib/db';
import { credits, signed } from '@/lib/format';
import { getSpinRules } from '@/lib/spin';
import { requireAdmin } from '@/lib/session';

export const metadata: Metadata = { title: 'Spin' };

export default async function AdminSpinPage() {
  await requireAdmin();
  const db = await getDb();
  const now = Date.now();
  const book = await spinBook(db, now);
  const rules = await getSpinRules(db);
  const tiles = [['Spin profit today', book.today], ['Spin profit in total', book.all]] as const;
  const phase = () => {
    if (book.void) return 'Void';
    if (now < book.schedule.closesAt) return 'Betting open';
    return now < book.schedule.settlesAt ? 'Spinning' : 'Finished';
  };
  return (
    <Waiting>
      <h1>Spin</h1>
      <p className="muted">
        A place can only sell Spin once you approve it. <Link href="/admin/requests">See the requests</Link>
      </p>
      <dl className="tiles">
        {tiles.map(([label, money]) => (
          <div key={label} className="panel">
            <dt>{label}</dt>
            <dd>
              <strong>{signed(money.staked - money.paid)}</strong>
              <span className="muted">{credits(money.staked)} staked, {credits(money.paid)} paid</span>
            </dd>
          </div>
        ))}
      </dl>
      <section className="panel">
        <div className="card-head">
          <h2>Spin {book.number}</h2>
          <span className="status">{phase()}</span>
        </div>
        <p className="muted">
          {book.bets} {book.bets === 1 ? 'bet' : 'bets'}, {credits(book.staked)} staked. There is a spin every 3 minutes.
        </p>
        {!book.void && now < book.schedule.settlesAt && (
          <ActionForm
            key={book.id} action={cancelSpin} look="danger" button="Make this spin void"
            confirm={`Make spin ${book.number} void and return all stakes? This can’t be undone.`}
          >
            <input type="hidden" name="id" value={book.id} />
          </ActionForm>
        )}
      </section>
      <section className="panel">
        <h2>Rules</h2>
        <p className="muted">
          A bet on one number pays 36 times the stake, a dozen 3 times, and red, black, odd or even 2 times. With zero on
          the wheel, the house keeps 1 of every 37 staked on average. One bet can win up to {credits(rules.maxStake * 36)} credits.
          The smallest stake is on the Settings page.
        </p>
        <ActionForm action={saveSpin} button="Save" className="fields">
          <div className="whole">
            <label className="check"><input type="checkbox" name="open" defaultChecked={rules.open} /> Take bets on Spin</label>
          </div>
          <div>
            <label htmlFor="maxStake">Largest stake</label>
            <input id="maxStake" name="maxStake" inputMode="decimal" autoComplete="off" required defaultValue={(rules.maxStake / 100).toFixed(2)} />
          </div>
        </ActionForm>
      </section>
      <section className="panel">
        <h2>The table</h2>
        <SpinBoard />
      </section>
      <section className="panel">
        <h2>Where the ball stops</h2>
        <p>
          Nobody can choose the number or see it before the spin, admins included. Each spin is fixed before betting
          opens, and players can check it afterwards.
        </p>
      </section>
    </Waiting>
  );
}
