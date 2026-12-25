'use client';

import { startTransition, useActionState, useEffect, useRef } from 'react';
import type { FormState } from '@/app/actions';

type Props = {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  button: string;
  /** Asked before anything is sent. */
  confirm?: string;
  /** Empties the form once it has worked. */
  clears?: boolean;
  /** Called each time it has worked. */
  onDone?: () => void;
  look?: 'button' | 'secondary' | 'danger' | 'link';
  className?: string;
  children?: React.ReactNode;
};

const LOOKS = { button: 'button', secondary: 'button secondary', danger: 'button danger', link: 'link-button' };

/** An admin form: sends itself, then says what was done or what is wrong, keeping what was typed. */
export function ActionForm({ action, button, confirm: question, clears, onDone, look = 'button', className, children }: Props) {
  const [state, send, pending] = useActionState<FormState, FormData>(action, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (clears && state.at) form.current?.reset();
    if (state.at) onDone?.();
  }, [clears, state.at]); // once for each time it worked, not each time onDone changes
  return (
    <form
      ref={form} className={className}
      onSubmit={(event) => {
        event.preventDefault();
        if (question && !window.confirm(question)) return;
        const data = new FormData(event.currentTarget);
        startTransition(() => send(data));
      }}
    >
      {children}
      <button className={LOOKS[look]} disabled={pending}>{pending ? 'One moment…' : button}</button>
      {state.error && <p className="notice bad" role="alert">{state.error}</p>}
      {state.message && <p key={state.at} className="notice good" role="status">{state.message}</p>}
    </form>
  );
}
