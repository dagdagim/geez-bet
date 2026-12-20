// Plays the race: crowd, hare, traps, paws and commentator. Everything is timed from one race clock,
// so it can be started, silenced or joined at any moment and still match the picture.
import clips from './commentary-clips.json';
import type { Line } from './commentary';

export type RaceSound = {
  /** Sets the lines to speak and when the first and last dogs finish. */
  setRace(lines: Line[], finish: number, last: number): void;
  setMuted(muted: boolean): void;
  destroy(): void;
};

const fileOf = (name: string) => `/race/voice/${name.toLowerCase().replaceAll(' ', '-')}.mp3`;
const EFFECTS = ['crowd', 'roar', 'paws', 'gate', 'hare'].map((name) => `/race/sound/${name}.mp3`);
const [CROWD, ROAR, PAWS, GATE, HARE] = EFFECTS;
/** Loops carry this much spare sound at each end, so that they join without a click. */
const MARGIN = 0.25;
const FADE = 0.12;
/** The moment in the hare recording when it goes past, and when that happens in the race. */
const HARE_PASSES = 2.9 + 0.55;

// One audio context for the whole visit: browsers only let a few exist, and it stays unlocked once the
// visitor has clicked somewhere.
let context: AudioContext | null = null;
// Recordings ready to play: the effects, and the voices for the latest race only, as they take up memory.
const recordings = new Map<string, Promise<AudioBuffer>>();
const ANYONE = '/race/voice/any.mp3';

const voicesOf = (names: string[]) => [ANYONE, ...names.map(fileOf)];

function load(ctx: AudioContext, url: string) {
  let recording = recordings.get(url);
  if (!recording) {
    recording = fetch(url).then(async (response) => {
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      return ctx.decodeAudioData(await response.arrayBuffer());
    });
    recordings.set(url, recording);
    recording.catch(() => recordings.delete(url)); // try again next time
  }
  return recording;
}

/** Fetches the recordings ahead of the race. */
export function preloadSound(names: string[]) {
  const ctx = (context ??= new AudioContext());
  for (const url of [...EFFECTS, ...voicesOf(names)]) load(ctx, url).catch(() => {}); // asked for again at the race
}

export function createRaceSound(options: {
  /** As the commentator says them. */
  names: string[];
  muted: boolean;
  /** Seconds since the traps opened. Negative before that. */
  clock: () => number;
  /** A crowd before and after the race too, or only while it runs. */
  ambient: boolean;
  onAudible: (audible: boolean) => void;
}): RaceSound {
  const ctx = (context ??= new AudioContext());
  const out = ctx.createDynamicsCompressor();
  const master = ctx.createGain();
  master.gain.value = 0.8;
  out.connect(master).connect(ctx.destination);

  // The commentator comes over the stadium speakers, with a short echo.
  const voice = ctx.createGain();
  voice.gain.value = 1.5;
  const echo = ctx.createDelay(0.5);
  echo.delayTime.value = 0.13;
  const echoLevel = ctx.createGain();
  echoLevel.gain.value = 0.13;
  voice.connect(out);
  voice.connect(echo).connect(echoLevel).connect(out);

  let muted = options.muted;
  let race: { lines: Line[]; finish: number; last: number } | null = null;
  let buffers: Map<string, AudioBuffer> | null = null;
  let loading = false;
  let gone = false;
  // What is playing now. Each new arrangement fades in as the one before fades out.
  let set: { bed: GainNode; speech: GainNode; nodes: AudioScheduledSourceNode[] } | null = null;

  function stop() {
    if (!set) return;
    const now = ctx.currentTime;
    for (const gain of [set.bed, set.speech]) {
      gain.gain.setValueAtTime(1, now);
      gain.gain.linearRampToValueAtTime(0, now + FADE);
    }
    for (const node of set.nodes) node.stop(now + FADE);
    set = null;
  }

  function source(url: string, to: AudioNode) {
    const node = ctx.createBufferSource();
    node.buffer = buffers!.get(url)!;
    node.connect(to);
    set!.nodes.push(node);
    return node;
  }

  /** Schedules everything that is still to come. */
  function arrange() {
    stop();
    const audible = !muted && ctx.state === 'running' && !document.hidden;
    options.onAudible(audible);
    const clock = options.clock();
    if (gone || muted) return;
    if (!buffers) return void fetchAll(); // ready for when the browser lets sound start
    if (!audible) return;
    if (!Number.isFinite(clock)) return; // a replay nobody has started

    const now = ctx.currentTime;
    const zero = now - clock; // when the traps open, on the audio clock
    const bed = ctx.createGain();
    const speech = ctx.createGain();
    bed.connect(out);
    speech.connect(voice);
    for (const { gain } of [bed, speech]) {
      gain.setValueAtTime(0, now);
      gain.linearRampToValueAtTime(1, now + FADE);
    }
    set = { bed, speech, nodes: [] };

    const loop = (url: string, levels: [number, number][]) => {
      const gain = ctx.createGain();
      gain.connect(bed);
      // Start at the level the curve has reached by now, then follow the rest of it.
      const next = levels.findIndex(([at]) => at > clock);
      const [a, b] = [levels[next - 1], levels[next]];
      const level =
        next === -1 ? levels[levels.length - 1][1] : !a ? b[1] : a[1] + ((b[1] - a[1]) * (clock - a[0])) / (b[0] - a[0]);
      gain.gain.setValueAtTime(level, now);
      for (const [at, value] of levels) {
        if (at > clock) gain.gain.linearRampToValueAtTime(value, zero + at);
      }
      const node = source(url, gain);
      node.loop = true;
      node.loopStart = MARGIN;
      node.loopEnd = node.buffer!.duration - MARGIN;
      node.start(now, MARGIN + (now % (node.loopEnd - MARGIN)));
    };
    /** Plays part of a recording at a moment in the race, or what is left of it if that has passed. */
    const once = (url: string, at: number, level: number, to = bed, from = 0, seconds = buffers!.get(url)?.duration ?? 0) => {
      if (!buffers!.has(url)) return;
      const missed = Math.max(0, clock - at);
      if (missed >= seconds) return;
      const gain = ctx.createGain();
      gain.gain.value = level;
      gain.connect(to);
      source(url, gain).start(Math.max(now, zero + at), from + missed, seconds - missed);
    };

    const quiet = options.ambient ? 0.34 : 0;
    if (!race) {
      if (options.ambient) loop(CROWD, [[-5, quiet], [-1, 0.55]]);
      once(HARE, -HARE_PASSES, 0.55);
      return;
    }
    const { lines, finish, last } = race;
    const end = last + 7;
    if (!options.ambient && clock > end) return;
    loop(CROWD, [[-5, options.ambient ? quiet : 0.3], [0, 0.6], [finish, 0.75], [end - 1, 0.4], [end, quiet]]);
    loop(ROAR, [
      [-0.4, 0], [0.5, 0.34], [2.5, 0.16], [finish * 0.55, 0.2], [finish - 3, 0.42], [finish, 0.85], [finish + 1.2, 0.8],
      [last + 3.5, 0.2], [last + 6, 0],
    ]);
    loop(PAWS, [[0.1, 0], [0.5, 0.55], [finish, 0.6], [last + 0.5, 0]]);
    once(HARE, -HARE_PASSES, 0.55);
    once(GATE, -0.05, 1);
    for (const line of lines) {
      const span = line.name === null ? clips.any : clips.dogs[line.name as keyof typeof clips.dogs];
      const [from] = (span as Record<string, number[]>)[line.key];
      once(line.name === null ? ANYONE : fileOf(line.name), line.at, 1, speech, from, line.seconds);
    }
  }

  async function fetchAll() {
    if (loading) return;
    loading = true;
    const voices = voicesOf(options.names);
    for (const url of recordings.keys()) {
      if (!EFFECTS.includes(url) && !voices.includes(url)) recordings.delete(url);
    }
    try {
      const found = await Promise.all([
        ...EFFECTS.map((url) => load(ctx, url)),
        ...voices.map((url) => load(ctx, url).catch(() => null)), // a missing line is simply not said
      ]);
      buffers = new Map([...EFFECTS, ...voices].flatMap((url, i) => (found[i] ? [[url, found[i]] as const] : [])));
      arrange();
    } catch (error) {
      console.warn('Race sound could not be loaded.', error); // the race is fine without it
    } finally {
      loading = false;
    }
  }

  // Browsers keep sound off until the visitor does something on the page.
  const unlock = (event?: Event) => {
    // The sound button decides for itself.
    if (event?.target instanceof Element && event.target.closest('[data-sound]')) return;
    if (!muted && ctx.state !== 'running' && !document.hidden) void ctx.resume();
  };
  const onVisible = () => {
    unlock();
    arrange();
  };
  ctx.addEventListener('statechange', arrange);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
  arrange();

  return {
    setRace(lines, finish, last) {
      race = { lines, finish, last };
      arrange();
    },
    setMuted(value) {
      muted = value;
      unlock();
      arrange();
    },
    destroy() {
      gone = true;
      stop();
      master.disconnect();
      ctx.removeEventListener('statechange', arrange);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    },
  };
}
