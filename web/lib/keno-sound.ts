// Calls the numbers of a Keno draw as the balls come out. Timed from the draw's own clock, so it can be started,
// silenced or joined at any moment and still match the picture.
import spans from './keno-clips.json';
import { BALL_EVERY, FIRST_BALL } from './keno-rules';
import { audioContext, load, watchSound } from './sound';

const VOICE = '/keno/numbers.mp3';
/** The picture shows a ball up to this many seconds after its moment, so its sound waits a little. */
const LAG = 0.1;
/** The opening line ends just as the draw starts. */
const START_AT = -0.2 - spans.start[1];

export type KenoSound = {
  setNumbers(numbers: number[]): void;
  setMuted(muted: boolean): void;
  destroy(): void;
};

export const preloadKeno = () => void load(VOICE).catch(() => {}); // asked for again at the draw

export function createKenoSound(options: {
  muted: boolean;
  /** Seconds since the draw started. Negative before that. */
  clock: () => number;
  onAudible: (audible: boolean) => void;
}): KenoSound {
  const ctx = audioContext();
  let muted = options.muted;
  let numbers: number[] = [];
  let voice: AudioBuffer | null = null;
  let loading = false;
  let gone = false;
  let playing: { out: GainNode; nodes: AudioScheduledSourceNode[] } | null = null;

  function stop() {
    if (!playing) return;
    const now = ctx.currentTime;
    playing.out.gain.setValueAtTime(1, now);
    playing.out.gain.linearRampToValueAtTime(0, now + 0.05);
    for (const node of playing.nodes) node.stop(now + 0.05);
    playing = null;
  }

  /** Schedules everything that is still to come. */
  function arrange() {
    stop();
    if (gone) return;
    const audible = !muted && ctx.state === 'running' && !document.hidden;
    options.onAudible(audible);
    if (muted) return;
    if (!voice) return void fetchVoice(); // ready for when the browser lets sound start
    if (!audible) return;

    const now = ctx.currentTime;
    const zero = now - options.clock(); // when the draw starts, on the audio clock
    const out = ctx.createGain();
    out.connect(ctx.destination);
    const nodes: AudioScheduledSourceNode[] = [];
    playing = { out, nodes };

    /** Says one line, unless its moment has passed: half a number would be worse than none. */
    const say = (line: string, at: number) => {
      const [from, seconds] = (spans as Record<string, number[]>)[line];
      if (zero + at < now - 0.05) return false;
      const node = ctx.createBufferSource();
      node.buffer = voice;
      node.connect(out);
      node.start(Math.max(now, zero + at), from, seconds);
      nodes.push(node);
      return true;
    };
    /** The soft knock of a ball dropping into place. */
    const knock = (at: number) => {
      const node = ctx.createOscillator();
      const level = ctx.createGain();
      const start = Math.max(now, zero + at);
      node.frequency.setValueAtTime(620, start);
      node.frequency.exponentialRampToValueAtTime(190, start + 0.09);
      level.gain.setValueAtTime(0.0001, start);
      level.gain.exponentialRampToValueAtTime(0.28, start + 0.006);
      level.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
      node.connect(level).connect(out);
      node.start(start);
      node.stop(start + 0.18);
      nodes.push(node);
    };

    say('start', START_AT);
    numbers.forEach((n, i) => {
      const at = (FIRST_BALL + i * BALL_EVERY) / 1000 + LAG;
      if (say(String(n), at)) knock(at);
    });
    if (numbers.length > 0) say('end', (FIRST_BALL + numbers.length * BALL_EVERY) / 1000 + LAG);
  }

  async function fetchVoice() {
    if (loading) return;
    loading = true;
    try {
      voice = await load(VOICE);
      arrange();
    } catch (error) {
      console.warn('Keno sound could not be loaded.', error); // the draw is fine without it
    } finally {
      loading = false;
    }
  }

  const watch = watchSound(() => !muted, arrange);
  arrange();

  return {
    setNumbers(drawn) {
      numbers = drawn;
      arrange();
    },
    setMuted(value) {
      muted = value;
      watch.unlock();
      arrange();
    },
    destroy() {
      gone = true;
      stop();
      watch.stop();
    },
  };
}
