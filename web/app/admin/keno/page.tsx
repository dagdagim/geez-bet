import type { Metadata } from 'next';
import Link from 'next/link';
import { cancelDraw, saveKeno } from '@/app/admin/actions';
import { ActionForm } from '@/components/ActionForm';
import { KenoPays } from '@/components/KenoPays';
import { Waiting } from '@/components/Waiting';
import { kenoBook } from '@/lib/admin';
import { getDb } from '@/lib/db';
import { credits, signed } from '@/lib/format';
import { getKenoRules } from '@/lib/keno';
import { MOST, payTable, returned } from '@/lib/keno-rules';
import { requireAdmin } from '@/lib/session';

export const metadata: Metadata = { title: 'Keno' };

export default async function AdminKenoPage() {
  await requireAdmin();
  const db = await getDb();
  const now = Date.now();
  const book = await kenoBook(db, now);
  const rules = await getKenoRules(db);
  const pays = payTable(rules.share);
  const back = pays.slice(1).map((_, i) => returned(pays, i + 1) * 100);
  const tiles = [
    ['Keno profit today', book.today], ['Keno profit in total', book.all],
  ] as const;
  const phase = () => {
    if (book.void) return 'Void';
    if (now < book.schedule.closesAt) return 'Betting open';
    return now < book.schedule.settlesAt ? 'Drawing' : 'Finished';
  };
  return (
    <Waiting>
      <h1>Keno</h1>
      <p className="muted">
        A place can only sell Keno once you approve it. <Link href="/admin/requests">See the requests</Link>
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
          <h2>Draw {book.number}</h2>
          <span className="status">{phase()}</span>
        </div>
        <p className="muted">
          {book.bets} {book.bets === 1 ? 'bet' : 'bets'}, {credits(book.staked)} staked. There is a draw every 3 minutes.
        </p>
        {!book.void && now < book.schedule.settlesAt && (
          <ActionForm
            key={book.id} action={cancelDraw} look="danger" button="Make this draw void"
            confirm={`Make Keno draw ${book.number} void and return all stakes? This can’t be undone.`}
          >
            <input type="hidden" name="id" value={book.id} />
          </ActionForm>
        )}
      </section>
      <section className="panel">
        <h2>Rules</h2>
        <p className="muted">
          One bet can win up to {credits(rules.maxStake * (MOST / 100))} credits: the largest stake times {credits(MOST).replace('.00', '')}.
          The smallest stake is on the Settings page.
        </p>
        <ActionForm action={saveKeno} button="Save" className="fields">
          <div className="whole">
            <label className="check"><input type="checkbox" name="open" defaultChecked={rules.open} /> Take bets on Keno</label>
          </div>
          <div>
            <label htmlFor="share">House’s share (%)</label>
            <input id="share" name="share" type="number" step="any" min={5} max={50} required defaultValue={rules.share} />
          </div>
          <div>
            <label htmlFor="maxStake">Largest stake</label>
            <input id="maxStake" name="maxStake" inputMode="decimal" autoComplete="off" required defaultValue={(rules.maxStake / 100).toFixed(2)} />
          </div>
        </ActionForm>
        <p className="muted">
          A bigger share means lower prizes. A new share starts with the next draw. Of every 100 staked, players win back{' '}
          {Math.min(...back).toFixed(0)} to {Math.max(...back).toFixed(0)} on average. A single day can be far above or below that.
        </p>
      </section>
      <KenoPays pays={pays} />
      <section className="panel">
        <h2>Which numbers come up</h2>
        <p>
          Nobody can choose the numbers or see them before the draw, admins included. Each draw is fixed before betting
          opens, and players can check it afterwards.
        </p>
      </section>
    </Waiting>
  );
}
