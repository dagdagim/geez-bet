import type { Metadata } from 'next';
import Link from 'next/link';
import { acceptPayment, refusePayment } from '@/app/admin/actions';
import { ActionForm } from '@/components/ActionForm';
import { Pager, readSearch, type Search } from '@/components/Pager';
import { PaymentTable } from '@/components/PaymentTable';
import { Waiting } from '@/components/Waiting';
import { PhonePayment } from '@/components/PhonePayment';
import { PAGE, playerNames } from '@/lib/admin';
import { getDb } from '@/lib/db';
import { CREDITS_PER_BIRR, listDeposits, PROMOTION_CREDITS_PER_BIRR, type Deposit } from '@/lib/deposits';
import { credits, localTime } from '@/lib/format';
import { getHouse } from '@/lib/house';
import { listPayAccounts } from '@/lib/pay-accounts';
import { requireAdmin } from '@/lib/session';

export const metadata: Metadata = { title: 'Payments' };

export default async function PaymentsPage({ searchParams }: { searchParams: Search }) {
  await requireAdmin();
  const { page } = await readSearch(searchParams);
  const waiting = await listDeposits(await getDb(), { waiting: true }, PAGE);
  const done = await listDeposits(await getDb(), { waiting: false }, PAGE, (page - 1) * PAGE);
  const db = await getDb();
  const [accounts, house, players] = [await listPayAccounts(db), await getHouse(db), await playerNames(db)];
  return (
    <Waiting>
      <h1>Payments</h1>
      <section className="panel">
        <h2>Waiting for you</h2>
        {waiting.length === 0 ? (
          <p className="muted">Nothing to check. Payments that players send show up here by themselves.</p>
        ) : (
          <>
            <p>
              Before you accept one, find it in your own account. A screenshot can be faked.
            </p>
            <ul className="payments">
              {waiting.map((payment) => <Payment key={payment.id} payment={payment} />)}
            </ul>
          </>
        )}
      </section>
      <section className="panel">
        <h2>Add money for a phone request</h2>
        <p className="muted">
          When a player phones and asks for credits. No transaction ID or screenshot is needed, and the credits go on at once.
        </p>
        <PhonePayment accounts={accounts} promotion={house.promotion} players={players} />
      </section>
      <section className="panel">
        <h2>Finished</h2>
        {done.length === 0 ? (
          <p className="muted">Payments you have accepted or refused will be listed here.</p>
        ) : (
          <PaymentTable payments={done} player />
        )}
        <Pager path="/admin/payments" page={page} more={done.length === PAGE} />
      </section>
    </Waiting>
  );
}

function Payment({ payment: p }: { payment: Deposit }) {
  const who = <input type="hidden" name="id" value={p.id} />;
  return (
    <li>
      {p.screenshot ? (
        <a className="payment-shot" href={`/screenshots/${p.id}`} target="_blank">
          <img src={`/screenshots/${p.id}`} alt={`Screenshot of the payment from ${p.player}. Opens in full.`} />
        </a>
      ) : (
        <p className="payment-shot">No screenshot</p>
      )}
      <div>
        <p className="payment-sum">{credits(p.amount)} birr</p>
        <p>
          <Link href={`/admin/players/${p.userId}`}>{p.player}</Link> paid with {p.method}{p.paidTo && ` into ${p.paidTo}`}. Sent{' '}
          {localTime(p.sentAt)}. That buys {credits(p.amount * CREDITS_PER_BIRR)} credits, or{' '}
          {credits(p.amount * PROMOTION_CREDITS_PER_BIRR)} with the promotion.
          {p.rate !== CREDITS_PER_BIRR && ' It was sent while the promotion was on.'}
        </p>
        {p.sameAs && (
          <p className="notice bad">The same transaction ID was sent by {p.sameAs}. Find out whose payment it is.</p>
        )}
        <ActionForm
          action={acceptPayment} button="Accept and add credits" className="fields"
          confirm={`Has this money arrived in your ${p.method} account? ${p.player} gets the credits at once.`}
        >
          {who}
          <div>
            <label htmlFor={`amount-${p.id}`}>Birr that arrived</label>
            <input
              id={`amount-${p.id}`} name="amount" inputMode="decimal" autoComplete="off" required
              defaultValue={(p.amount / 100).toFixed(2)}
            />
          </div>
          <div>
            <label htmlFor={`reference-${p.id}`}>Transaction ID</label>
            <input
              id={`reference-${p.id}`} name="reference" autoComplete="off" spellCheck={false} maxLength={40} required
              defaultValue={p.reference ?? ''}
            />
          </div>
          <label className="check whole promo-check">
            <input type="checkbox" name="promotion" defaultChecked={p.rate !== CREDITS_PER_BIRR} />
            Promotion: give {PROMOTION_CREDITS_PER_BIRR} credits for each birr ({PROMOTION_CREDITS_PER_BIRR}×) instead of {CREDITS_PER_BIRR}
          </label>
        </ActionForm>
        <ActionForm action={refusePayment} button="Refuse" look="danger" className="fields">
          {who}
          <div className="whole">
            <label htmlFor={`reason-${p.id}`}>Reason for refusing, shown to the player</label>
            <input id={`reason-${p.id}`} name="reason" maxLength={200} autoComplete="off" required />
          </div>
        </ActionForm>
      </div>
    </li>
  );
}
