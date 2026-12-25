import type { Metadata } from 'next';
import Link from 'next/link';
import { payWithdrawal, refuseWithdrawalRequest } from '@/app/admin/withdrawals/actions';
import { ActionForm } from '@/components/ActionForm';
import { CopyButton } from '@/components/CopyButton';
import { Pager, readSearch, type Search } from '@/components/Pager';
import { Waiting } from '@/components/Waiting';
import { WithdrawalTable } from '@/components/WithdrawalTable';
import { PAGE } from '@/lib/admin';
import { getDb } from '@/lib/db';
import { credits, localTime } from '@/lib/format';
import { requireAdmin } from '@/lib/session';
import { listWithdrawals, METHODS, WITHDRAW_CREDITS_PER_BIRR, type Withdrawal } from '@/lib/withdrawals';

export const metadata: Metadata = { title: 'Withdrawals' };

export default async function WithdrawalsPage({ searchParams }: { searchParams: Search }) {
  await requireAdmin();
  const { page } = await readSearch(searchParams);
  const db = await getDb();
  const waiting = await listWithdrawals(db, { waiting: true }, PAGE);
  const done = await listWithdrawals(db, { waiting: false }, PAGE, (page - 1) * PAGE);
  return (
    <Waiting>
      <h1>Withdrawals</h1>
      <section className="panel">
        <h2>Waiting for you</h2>
        {waiting.length === 0 ? (
          <p className="muted">Nothing to pay. Withdrawals that players ask for show up here by themselves.</p>
        ) : (
          <>
            <p>
              The credits have already been taken from each player. Send the birr from your own Telebirr or CBE account,
              then mark it paid here or with the buttons in the Telegram group. Refusing gives the credits back.
              {WITHDRAW_CREDITS_PER_BIRR} credits are 1 birr.
            </p>
            <ul className="payments">
              {waiting.map((w) => <Request key={w.id} withdrawal={w} />)}
            </ul>
          </>
        )}
      </section>
      <section className="panel">
        <h2>Finished</h2>
        {done.length === 0 ? (
          <p className="muted">Withdrawals that are paid, refused or cancelled will be listed here.</p>
        ) : (
          <WithdrawalTable withdrawals={done} player />
        )}
        <Pager path="/admin/withdrawals" page={page} more={done.length === PAGE} />
      </section>
    </Waiting>
  );
}

function Request({ withdrawal: w }: { withdrawal: Withdrawal }) {
  const who = <input type="hidden" name="id" value={w.id} />;
  return (
    <li className="withdrawal">
      <div>
        <p className="payment-sum">Send {credits(w.birr)} birr</p>
        <p>
          <Link href={`/admin/players/${w.userId}`}>{w.player}</Link> asked {localTime(w.sentAt)} for{' '}
          {credits(w.credits)} credits by {METHODS[w.method]}.
        </p>
        <dl className="pay-to">
          <div>
            <dt>{w.method === 'telebirr' ? 'Telebirr phone number' : 'CBE account number'}</dt>
            <CopyButton value={w.account} label={`${METHODS[w.method]} ${w.method === 'telebirr' ? 'number' : 'account'}`} />
          </div>
        </dl>
        <ActionForm
          action={payWithdrawal} button="Mark as paid" className="fields"
          confirm={`Have you sent ${credits(w.birr)} birr to ${w.account}? This can't be undone.`}
        >
          {who}
          <div className="whole">
            <label htmlFor={`reference-${w.id}`}>Transaction ID of your transfer (optional)</label>
            <input id={`reference-${w.id}`} name="reference" autoComplete="off" spellCheck={false} maxLength={40} />
          </div>
        </ActionForm>
        <ActionForm action={refuseWithdrawalRequest} button="Refuse and give the credits back" look="danger" className="fields">
          {who}
          <div className="whole">
            <label htmlFor={`reason-${w.id}`}>Reason for refusing, shown to the player</label>
            <input id={`reason-${w.id}`} name="reason" maxLength={200} autoComplete="off" required />
          </div>
        </ActionForm>
      </div>
    </li>
  );
}
