import type { Metadata } from 'next';
import { WithdrawalTable } from '@/components/WithdrawalTable';
import { WithdrawForm } from '@/components/WithdrawForm';
import { Waiting } from '@/components/Waiting';
import { getDb } from '@/lib/db';
import { credits } from '@/lib/format';
import { requirePlayer } from '@/lib/session';
import { birrFor, listWithdrawals, MIN_WITHDRAWAL, WITHDRAW_CREDITS_PER_BIRR } from '@/lib/withdrawals';

export const metadata: Metadata = { title: 'Withdraw' };

export default async function WithdrawPage() {
  const user = await requirePlayer();
  const withdrawals = await listWithdrawals(await getDb(), { userId: user.id }, 50);
  return (
    <Waiting>
      <div className="add-money">
        <h1 className="whole">Withdraw</h1>
        <section className="panel">
          <h2>Turn credits into birr</h2>
          <p>
            You have <strong>{credits(user.balance)} credits</strong>, which make {credits(birrFor(user.balance))} birr.{' '}
            {WITHDRAW_CREDITS_PER_BIRR} credits give 1 birr: 10,000 credits are 2,000 birr.
          </p>
          <p className="muted">
            The credits come off your account as soon as you ask. The admin sends the birr by hand and marks it paid here.
            You can cancel while it is waiting, and a refused withdrawal gives the credits back.
          </p>
        </section>
        <section className="panel">
          <h2>Ask for a withdrawal</h2>
          <WithdrawForm rate={WITHDRAW_CREDITS_PER_BIRR} least={MIN_WITHDRAWAL} balance={user.balance} />
        </section>
        <section className="panel whole">
          <h2>Your withdrawals</h2>
          {withdrawals.length === 0 ? (
            <p className="muted">Withdrawals you ask for will be listed here, with the admin’s answer.</p>
          ) : (
            <WithdrawalTable withdrawals={withdrawals} />
          )}
        </section>
      </div>
    </Waiting>
  );
}
