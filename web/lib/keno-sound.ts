// Calls the numbers of a Keno draw as the balls come out. Timed from the draw's own clock, so it can be started,
// silenced or joined at any moment and still match the picture.
import amharic from './keno-clips-am.json';
import english from './keno-clips.json';
import { BALL_EVERY, FIRST_BALL } from './keno-rules';
import { audioContext, languageChoice, load, watchSound, type Language } from './sound';

/** Each caller's recording, and where every line starts in it and how long it is. */
const CALLERS: Record<Language, { url: string; spans: Record<string, number[]> }> = {
  am: { url: '/keno/numbers-am.mp3', spans: amharic },
  en: { url: '/keno/numbers.mp3', spans: english },
};
/** The picture shows a ball up to this many seconds after its moment, so its sound waits a little. */
const LAG = 0.1;

export type KenoSound = {
  setNumbers(numbers: number[]): void;
  setMuted(muted: boolean): void;
  setLanguage(language: Language): void;
  destroy(): void;
};

export const preloadKeno = () => void load(CALLERS[languageChoice.read()].url).catch(() => {}); // asked for again at the draw

export function createKenoSound(options: {
  muted: boolean;
  language: Language;
  /** Seconds since the draw started. Negative before that. */
  clock: () => number;
  onAudible: (audible: boolean) => void;
}): KenoSound {
  const ctx = audioContext();
  let muted = options.muted;
  let language = options.language;
  let numbers: number[] = [];
  let voice: AudioBuffer | null = null;
  let loading: Language | null = null;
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

    const { spans } = CALLERS[language];
    const now = ctx.currentTime;
    const zero = now - options.clock(); // when the draw starts, on the audio clock
    const out = ctx.createGain();
    out.connect(ctx.destination);
    const nodes: AudioScheduledSourceNode[] = [];
    playing = { out, nodes };

    /** Says one line, unless its moment has passed: half a number would be worse than none. */
    const say = (line: string, at: number) => {
      const [from, seconds] = spans[line];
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

    say('start', -0.2 - spans.start[1]); // ends just as the draw starts
    numbers.forEach((n, i) => {
      const at = (FIRST_BALL + i * BALL_EVERY) / 1000 + LAG;
      if (say(String(n), at)) knock(at);
    });
    if (numbers.length > 0) say('end', (FIRST_BALL + numbers.length * BALL_EVERY) / 1000 + LAG);
  }

  async function fetchVoice() {
    const asked = language;
    if (loading === asked) return;
    loading = asked;
    try {
      const recording = await load(CALLERS[asked].url);
      if (language !== asked) return; // changed meanwhile
      voice = recording;
      arrange();
    } catch (error) {
      console.warn('Keno sound could not be loaded.', error); // the draw is fine without it
    } finally {
      if (loading === asked) loading = null;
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
    setLanguage(value) {
      if (value === language) return;
      language = value;
      voice = null;
      arrange();
    },
    destroy() {
      gone = true;
      stop();
      watch.stop();
    },
  };
}
