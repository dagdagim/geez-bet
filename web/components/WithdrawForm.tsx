'use client';

import { useState } from 'react';
import { askWithdrawal } from '@/app/withdraw-actions';
import { ActionForm } from '@/components/ActionForm';
import { credits, parseStake } from '@/lib/format';

type Props = { rate: number; least: number; balance: number };

/** The player's request: where to send the birr and how many credits to turn into it. Says the birr as they type. */
export function WithdrawForm({ rate, least, balance }: Props) {
  const [method, setMethod] = useState<'telebirr' | 'cbe'>('telebirr');
  const [typed, setTyped] = useState('');
  const amount = parseStake(typed.replace(/,/g, ''));
  const phone = method === 'telebirr';
  return (
    <ActionForm
      action={askWithdrawal} button="Ask for the withdrawal" clears className="fields"
      onDone={() => { setTyped(''); setMethod('telebirr'); }}
      confirm="The credits come off your account now, and the admin sends the birr. Go on?"
    >
      <fieldset className="ways whole">
        <legend>Send the birr by</legend>
        <label>
          <input type="radio" name="method" value="telebirr" checked={phone} onChange={() => setMethod('telebirr')} />
          <span>Telebirr<span className="sub">To a phone number</span></span>
        </label>
        <label>
          <input type="radio" name="method" value="cbe" checked={!phone} onChange={() => setMethod('cbe')} />
          <span>Commercial Bank of Ethiopia<span className="sub">To a CBE account</span></span>
        </label>
      </fieldset>
      <div className="whole">
        <label htmlFor="account">{phone ? 'Telebirr phone number' : 'CBE account number'}</label>
        <input
          id="account" name="account" inputMode={phone ? 'tel' : 'numeric'} autoComplete="off" spellCheck={false} required
          maxLength={24} placeholder={phone ? '09xxxxxxxx' : '1000xxxxxxxxx'}
        />
      </div>
      <div className="whole">
        <label htmlFor="credits">Credits to withdraw</label>
        <input
          id="credits" name="credits" inputMode="numeric" autoComplete="off" required
          value={typed} onChange={(event) => setTyped(event.target.value)}
        />
        <p className="muted withdraw-birr" aria-live="polite">
          {amount && amount > 0
            ? <>You get <strong>{credits(Math.round(amount / rate))} birr</strong>.</>
            : <>{rate} credits make 1 birr. The least is {credits(least)} credits.</>}
          {amount !== null && amount > balance && ' That is more than you have.'}
        </p>
      </div>
    </ActionForm>
  );
}
