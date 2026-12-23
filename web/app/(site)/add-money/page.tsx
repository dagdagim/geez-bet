import type { Metadata } from 'next';
import { sendPayment } from '@/app/payment-actions';
import { ActionForm } from '@/components/ActionForm';
import { CopyButton } from '@/components/CopyButton';
import { PaymentTable } from '@/components/PaymentTable';
import { ScreenshotInput } from '@/components/ScreenshotInput';
import { Waiting } from '@/components/Waiting';
import { getDb } from '@/lib/db';
import { CREDITS_PER_BIRR, creditsPerBirr, listDeposits, MAX_SCREENSHOT } from '@/lib/deposits';
import { getHouse } from '@/lib/house';
import { listPayAccounts } from '@/lib/pay-accounts';
import { requirePlayer } from '@/lib/session';

export const metadata: Metadata = { title: 'Add money' };

export default async function AddMoneyPage() {
  const user = await requirePlayer();
  const db = await getDb();
  const house = await getHouse(db);
  const ways = await listPayAccounts(db);
  const rate = creditsPerBirr(house);
  const payments = await listDeposits(db, { userId: user.id }, 50);
  return (
    <Waiting>
      <div className="add-money">
        <h1 className="whole">Add money</h1>
        {ways.length === 0 ? (
          <p className="notice bad whole">Payments are closed at the moment. Please contact the admin.</p>
        ) : (
          <>
            {house.promotion && (
              <p className="promo whole">
                <strong>Promotion</strong> Every birr gives {rate} credits instead of {CREDITS_PER_BIRR}: send 2,000 birr and
                get {(2000 * rate).toLocaleString('en-US')} credits.
              </p>
            )}
            <section className="panel">
              <h2>1. Send the money</h2>
              <p>Send it to one of these accounts. 1 birr gives you {rate} credits.</p>
              <dl className="pay-to">
                {ways.map((way) => (
                  <div key={way.id}>
                    <dt>{way.bank}</dt>
                    <CopyButton value={way.number} label={`${way.bank} number`} />
                    {way.holder && <p className="pay-holder">Account holder: <strong>{way.holder}</strong></p>}
                  </div>
                ))}
              </dl>
            </section>
            <section className="panel">
              <h2>2. Tell the admin</h2>
              <ActionForm action={sendPayment} button="Send to the admin" clears className="fields">
                <fieldset className="ways whole">
                  <legend>Paid with</legend>
                  {ways.map((way) => (
                    <label key={way.id}>
                      <input type="radio" name="account" value={way.id} required defaultChecked={ways.length === 1} />
                      <span>{way.bank}<span className="sub">{way.number}</span></span>
                    </label>
                  ))}
                </fieldset>
                <div className="whole">
                  <label htmlFor="amount">Amount in birr</label>
                  <input id="amount" name="amount" inputMode="decimal" autoComplete="off" required />
                </div>
                <p className="whole muted">Give the transaction ID, a screenshot of the payment, or both.</p>
                <div className="whole">
                  <label htmlFor="reference">Transaction ID</label>
                  <input id="reference" name="reference" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} />
                </div>
                <div className="whole">
                  <label htmlFor="screenshot">Screenshot</label>
                  <ScreenshotInput limit={MAX_SCREENSHOT} />
                </div>
              </ActionForm>
            </section>
          </>
        )}
        <section className="panel whole">
          <h2>Your payments</h2>
          {payments.length === 0 ? (
            <p className="muted">Payments you send will be listed here, with the admin’s answer.</p>
          ) : (
            <PaymentTable payments={payments} />
          )}
        </section>
      </div>
    </Waiting>
  );
}
