'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * What the keys do. Each gets the number typed before it ('' if none) and returns an error to show, or nothing. A
 * letter key is named in lower case, Space is ' ', and Escape also clears what was typed.
 */
export type Keys = Record<string, (typed: string) => string | void>;

/** A stake box: Enter in it prints the ticket and Escape goes back to picking. The slips mark theirs with this. */
export const STAKE = 'data-stake';

/**
 * Cashier shortcuts. Digits typed outside a text box make a number, and a letter or Space then acts on it. Enter
 * goes to the stake (see `onEnter`). Keys typed in a text box are left to the box, and so is any key while a dialog
 * is open. A barcode scanner types too: when it finishes a ticket number, what it typed here is forgotten.
 */
export function useShortcuts({ on, keys, onEnter, digits = 2, first, onScan }: {
  on: boolean;
  keys: Keys;
  /**
   * For a game whose keys don't fit the number-then-key pattern: it gets every key first (a letter in lower case,
   * or Enter, Escape, Backspace, a digit or +), and returns false for one it leaves to the rest of this hook.
   * Otherwise it returns an error to show, or nothing.
   */
  first?: (key: string) => string | void | false;
  /** A barcode scanner has just typed a ticket number, which should be forgotten. */
  onScan?: () => void;
  /** Enter while picking. Returns an error to show, or nothing. */
  onEnter: () => string | void;
  /** The longest number to keep. Older digits drop off the front. */
  digits?: number;
}) {
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const latest = useRef({ keys, onEnter, first, onScan, typed: '' });
  useLayoutEffect(() => {
    Object.assign(latest.current, { keys, onEnter, first, onScan });
  });

  useEffect(() => {
    if (!on) return;
    let last = -Infinity;
    let burst = 0; // digits typed quickly one after another: a scanner types twelve
    let before = ''; // what was typed before the latest burst of digits, in case a scanner typed them
    const type = (next: string) => {
      latest.current.typed = next;
      setTyped(next);
    };
    const onKey = (event: KeyboardEvent) => {
      const quick = event.timeStamp - last < 100;
      last = event.timeStamp;
      const digit = /^\d$/.test(event.key);
      burst = digit ? (quick ? burst + 1 : 1) : burst;
      if (event.defaultPrevented) {
        if (event.key === 'Enter' && quick && burst >= 12) {
          // The scanner read a ticket.
          type(before);
          setError('');
          latest.current.onScan?.();
        }
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]')) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const now = latest.current.typed;

      if (latest.current.first && !(event.key === 'Enter' && target?.closest('button, a, summary'))) {
        const named = ['Enter', 'Escape', 'Backspace'].includes(event.key) ? event.key : event.key.toLowerCase();
        const said = latest.current.first(named);
        if (said !== false) {
          event.preventDefault();
          if (target instanceof HTMLElement && target.closest('button')) target.blur();
          setError(said || '');
          return;
        }
      }
      if (digit) {
        if (!quick) before = now;
        type((now + event.key).slice(-digits));
        setError('');
      } else if (event.key === 'Backspace' && now) {
        event.preventDefault();
        type(now.slice(0, -1));
      } else if (event.key === 'Enter') {
        if (target?.closest('button, a, summary')) return; // that press is the button's
        event.preventDefault();
        setError(latest.current.onEnter() || '');
      } else {
        const key = event.key === 'Escape' ? 'Escape' : event.key.toLowerCase();
        const act = latest.current.keys[key];
        if (key !== 'Escape' && !act) return;
        event.preventDefault();
        // Space would also press a button left in focus by the mouse.
        if (target instanceof HTMLElement && target.closest('button')) target.blur();
        type('');
        setError(act?.(now) || '');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      type(''); // nothing typed is kept for the next time betting opens
    };
  }, [on, digits]);

  const clear = () => {
    latest.current.typed = '';
    setTyped('');
    setError('');
  };
  return { typed: on ? typed : '', error: on ? error : '', clear, setError };
}

/** Puts the cursor in a slip's stake box, with what is there selected so that typing replaces it. */
export function focusStake(where: Element | null) {
  const box = where?.querySelector<HTMLInputElement>(`input[${STAKE}="now"]`);
  if (!box) return false;
  box.focus();
  box.select();
  return true;
}

/** Enter in a stake box prints, Escape goes back to picking. For the stake boxes' `onKeyDown`. */
export function stakeKeys(print: () => void) {
  return (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.defaultPrevented) return; // a barcode scanner's Enter
    if (event.key === 'Enter') {
      event.preventDefault();
      print();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.currentTarget.blur();
    }
  };
}
