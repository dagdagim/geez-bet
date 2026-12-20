'use client';

import { useActionState, useEffect, useState } from 'react';
import { confirmCode, leaveSignUp, sendCodeAgain, type FormState } from '@/app/actions';

/** The code from the text message. `wait` is how long until another can be sent, in ms. */
export function CodeForm({ phone, wait }: { phone: string; wait: number }) {
  const [state, confirm, confirming] = useActionState<FormState, FormData>(confirmCode, {});
  const [again, resend, sending] = useActionState<FormState, FormData>(sendCodeAgain, {});
  const [seconds, setSeconds] = useState(Math.ceil(wait / 1000));
  useEffect(() => setSeconds(Math.ceil(wait / 1000)), [wait, again.at]);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((left) => Math.max(0, left - 1)), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <section className="panel auth">
      <h1>Enter the code</h1>
      <p>We sent a code with 6 numbers to <strong>{phone}</strong> by SMS. It works for 10 minutes.</p>
      <form action={confirm}>
        <label htmlFor="code">Code</label>
        <input
          id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\s*(\d\s*){6}" title="6 numbers"
          maxLength={12} required autoFocus
        />
        {state.error && <p className="notice bad" role="alert">{state.error}</p>}
        <button className="button wide" disabled={confirming}>{confirming ? 'One moment…' : 'Create account'}</button>
      </form>
      <form action={resend}>
        {again.error && <p className="notice bad" role="alert">{again.error}</p>}
        {again.message && <p className="notice good" role="status">{again.message}</p>}
        <button className="button secondary wide" disabled={sending || seconds > 0}>
          {sending ? 'One moment…' : seconds > 0 ? `Send a new code in ${seconds} s` : 'Send a new code'}
        </button>
      </form>
      <form action={leaveSignUp}><button className="link-button">Use another number</button></form>
    </section>
  );
}
