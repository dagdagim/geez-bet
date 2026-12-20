'use client';

import { useEffect, useRef } from 'react';

/** For a race or draw over the whole window. Escape leaves it, and the page behind it can't be reached by keyboard. */
export function useStage(onLeave: () => void) {
  const stage = useRef<HTMLElement>(null);
  useEffect(() => {
    stage.current?.focus();
    const behind = document.querySelectorAll('body > header, body > footer, .desk');
    behind.forEach((element) => element.setAttribute('inert', ''));
    const onKey = (event: KeyboardEvent) => {
      // With a scanned ticket showing, Escape closes that first.
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) onLeave();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      behind.forEach((element) => element.removeAttribute('inert'));
      window.removeEventListener('keydown', onKey);
    };
  }, [onLeave]);
  return stage;
}
