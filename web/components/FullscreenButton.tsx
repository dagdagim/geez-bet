'use client';

import { useSyncExternalStore } from 'react';
import { Icon } from './Icon';

const subscribe = (listener: () => void) => {
  document.addEventListener('fullscreenchange', listener);
  return () => document.removeEventListener('fullscreenchange', listener);
};

/** Hides the browser's own bars. It is the whole page that goes full screen, so it stays that way from race to race. */
export function FullscreenButton({ dark }: { dark?: boolean }) {
  const possible = useSyncExternalStore(subscribe, () => document.fullscreenEnabled, () => false);
  const on = useSyncExternalStore(subscribe, () => document.fullscreenElement !== null, () => false);
  if (!possible) return null; // iPhones only allow it for videos
  const label = on ? 'Leave full screen' : 'Full screen';
  return (
    <button
      type="button" className={dark ? undefined : 'icon-button'} aria-label={label} title={label}
      onClick={() => void (on ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}
    >
      <Icon d={on ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'} />
    </button>
  );
}
