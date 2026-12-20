'use client';

import { useRef, useState } from 'react';

/** A value to copy, with the button that does it. */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const text = useRef<HTMLElement>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Browsers only allow the clipboard over HTTPS. Without it, select the text and copy it the old way.
      getSelection()?.selectAllChildren(text.current!);
      if (!document.execCommand('copy')) return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <>
      <dd ref={text}>{value}</dd>
      <button type="button" className="button secondary" aria-label={`Copy the ${label}`} onClick={copy}>
        <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
      </button>
    </>
  );
}
