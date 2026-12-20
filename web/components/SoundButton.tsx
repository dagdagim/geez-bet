'use client';

import { soundChoice } from '@/lib/sound';
import { Icon } from './Icon';

/** `onUnlock` runs when sound was wanted but still held back by the browser. The click itself sets it free. */
export function SoundButton({ audible, onUnlock }: { audible: boolean; onUnlock: () => void }) {
  return (
    <button
      type="button" data-sound aria-label="Sound" aria-pressed={audible}
      title={audible ? 'Turn sound off' : 'Turn sound on'}
      onClick={() => {
        soundChoice.set(!audible);
        if (!audible) onUnlock();
      }}
    >
      <Icon d={audible ? 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11' : 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5'} />
    </button>
  );
}
