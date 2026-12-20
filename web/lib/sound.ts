// What the race and Keno sounds share: one audio context, the recordings, and the visitor's choice of sound on or off.

// One audio context for the whole visit: browsers only let a few exist, and it stays unlocked once the
// visitor has clicked somewhere.
let context: AudioContext | null = null;
export const audioContext = () => (context ??= new AudioContext());

const recordings = new Map<string, Promise<AudioBuffer>>();

/** A recording ready to play. Fetched once. */
export function load(url: string) {
  let recording = recordings.get(url);
  if (!recording) {
    const ctx = audioContext();
    recording = fetch(url).then(async (response) => {
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      return ctx.decodeAudioData(await response.arrayBuffer());
    });
    recordings.set(url, recording);
    recording.catch(() => recordings.delete(url)); // try again next time
  }
  return recording;
}

/** Lets go of recordings that are not needed any more, as they take up memory. */
export function unload(unwanted: (url: string) => boolean) {
  for (const url of recordings.keys()) if (unwanted(url)) recordings.delete(url);
}

// The choice is kept in the browser and shared by everything on the page.
const listeners = new Set<() => void>();
export const soundChoice = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  read: () => localStorage.getItem('sound') !== 'off',
  set(on: boolean) {
    localStorage.setItem('sound', on ? 'on' : 'off');
    listeners.forEach((listener) => listener());
  },
};

/**
 * Browsers keep sound off until the visitor does something on the page, and a hidden page should be silent. Calls
 * `arrange` whenever either changes.
 */
export function watchSound(wanted: () => boolean, arrange: () => void) {
  const ctx = audioContext();
  const unlock = (event?: Event) => {
    // The sound button decides for itself.
    if (event?.target instanceof Element && event.target.closest('[data-sound]')) return;
    if (wanted() && ctx.state !== 'running' && !document.hidden) void ctx.resume();
  };
  const onVisible = () => {
    unlock();
    arrange();
  };
  ctx.addEventListener('statechange', arrange);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
  return {
    unlock: () => unlock(),
    stop() {
      ctx.removeEventListener('statechange', arrange);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    },
  };
}
