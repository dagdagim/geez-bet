'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { login, register, type FormState } from '@/app/actions';

type Props = { mode: 'login' | 'register'; credits?: string; phone?: boolean };

/** `phone` asks for a phone number, to send a code to. */
export function AuthForm({ mode, credits, phone }: Props) {
  const joining = mode === 'register';
  const [state, action, pending] = useActionState<FormState, FormData>(joining ? register : login, {});
  return (
    <section className="panel auth">
      <h1>{joining ? 'Create an account' : 'Sign in'}</h1>
      {joining && credits && <p className="muted">You start with {credits} credits.</p>}
      <form action={action}>
        <label htmlFor="name">Username</label>
        <input id="name" name="name" autoComplete="username" required maxLength={20} defaultValue={state.name} />
        <label htmlFor="password">Password</label>
        <input
          id="password" name="password" type="password" required maxLength={200}
          autoComplete={joining ? 'new-password' : 'current-password'}
          aria-describedby={joining ? 'password-help' : undefined}
        />
        {joining && (
          <>
            <p id="password-help" className="muted">At least 8 characters.</p>
            {phone && (
              <>
                <label htmlFor="phone">Phone number</label>
                <input
                  id="phone" name="phone" type="tel" autoComplete="tel" required maxLength={30}
                  aria-describedby="phone-help" defaultValue={state.phone}
                />
                <p id="phone-help" className="muted">We send a code to it by SMS.</p>
              </>
            )}
            <label className="check"><input type="checkbox" name="adult" required /> I am 18 or over</label>
          </>
        )}
        {state.error && <p className="notice bad" role="alert">{state.error}</p>}
        <button className="button wide" disabled={pending}>
          {pending ? 'One moment…' : joining ? (phone ? 'Send the code' : 'Create account') : 'Sign in'}
        </button>
      </form>
      <p>
        {joining ? 'Already have an account? ' : 'New here? '}
        <Link href={joining ? '/login' : '/register'}>{joining ? 'Sign in' : 'Create an account'}</Link>
      </p>
    </section>
  );
}
