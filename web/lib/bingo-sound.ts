// Calls the balls of a Bingo draw, “B 12” and so on, in Amharic. Timed from the draw's own clock, so it can be started,
// silenced or joined at any moment and still match the picture. The numbers are the Keno caller's, in the same voice;
// the letters, the opening and the closing line are a recording of their own.
import { BALL_EVERY, FIRST_BALL, letterOf } from './bingo-rules';
import numberSpans from './keno-clips-am.json';
import { audioContext, load, watchSound } from './sound';

const NUMBERS = '/keno/numbers-am.mp3';
const LETTERS = '/bingo/letters-am.mp3';
const LETTER_SPANS = '/bingo/clips-am.json';
/** The picture shows a ball up to this many seconds after its moment, so its sound waits a little. */
const LAG = 0.1;
/** Between the end of the letter and the start of the number. */
const GAP = 0.04;

export type BingoSound = {
  setNumbers(numbers: number[]): void;
  setMuted(muted: boolean): void;
  destroy(): void;
};

type Voice = { numbers: AudioBuffer; letters: AudioBuffer | null; spans: Record<string, number[]> };

let letterSpans: Promise<Record<string, number[]> | null> | null = null;
/** Null if the letters have not been recorded: the numbers are then called on their own. */
const loadLetterSpans = () =>
  (letterSpans ??= fetch(LETTER_SPANS).then((reply) => (reply.ok ? reply.json() : null)).catch(() => null));

export const preloadBingo = () => {
  void load(NUMBERS).catch(() => {}); // asked for again at the draw
  void loadLetterSpans().then((spans) => spans && load(LETTERS).catch(() => {}));
};

export function createBingoSound(options: {
  muted: boolean;
  /** Seconds since the draw started. Negative before that. */
  clock: () => number;
  onAudible: (audible: boolean) => void;
}): BingoSound {
  const ctx = audioContext();
  let muted = options.muted;
  let numbers: number[] = [];
  let voice: Voice | null = null;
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
    const { spans } = voice;

    /** Plays one line, unless its moment has passed: half a word would be worse than none. Returns its length. */
    const say = (buffer: AudioBuffer, [from, seconds]: number[], at: number) => {
      if (zero + at < now - 0.05) return null;
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      node.connect(out);
      node.start(Math.max(now, zero + at), from, seconds);
      nodes.push(node);
      return seconds;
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

    const { letters } = voice;
    if (letters && spans.start) say(letters, spans.start, -0.2 - spans.start[1]); // ends just as the draw starts
    numbers.forEach((n, i) => {
      const at = (FIRST_BALL + i * BALL_EVERY) / 1000 + LAG;
      const letter = letters && spans[letterOf(n)];
      const said = letter ? say(letters, letter, at) : 0;
      if (said === null) return;
      knock(at);
      say(voice!.numbers, numberSpans[String(n) as keyof typeof numberSpans], at + said + (said ? GAP : 0));
    });
    if (letters && spans.end && numbers.length > 0) say(letters, spans.end, (FIRST_BALL + numbers.length * BALL_EVERY) / 1000 + LAG);
  }

  async function fetchVoice() {
    if (loading) return;
    loading = true;
    try {
      const spans = await loadLetterSpans();
      const [recording, letters] = await Promise.all([load(NUMBERS), spans ? load(LETTERS).catch(() => null) : null]);
      voice = { numbers: recording, letters, spans: spans ?? {} };
      arrange();
    } catch (error) {
      console.warn('Bingo sound could not be loaded.', error); // the draw is fine without it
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
