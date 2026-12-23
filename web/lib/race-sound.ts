// Plays the race: crowd, gates, feet and commentator, with the hare for dogs and the bell for horses, or the engines of a motor race. Everything is timed from one race clock,
// so it can be started, silenced or joined at any moment and still match the picture.
import dogClips from './commentary-clips.json';
import horseClips from './commentary-horses.json';
import carClips from './commentary-cars.json';
import bikeClips from './commentary-motorbikes.json';
import type { Clips, Line } from './commentary';
import { audioContext, load, unload, watchSound } from './sound';
import { isMotor, type Sport } from './sports';

/** What has been recorded of the commentator. */
export const CLIPS: Record<Sport, Clips> = { dogs: dogClips, horses: horseClips, motorbikes: bikeClips, cars: carClips };

export type RaceSound = {
  /** Sets the lines to speak and when the first and last dogs finish. */
  setRace(lines: Line[], finish: number, last: number): void;
  setMuted(muted: boolean): void;
  destroy(): void;
};

const VOICES = '/race/voice/';
const fileOf = (name: string) => `${VOICES}${name.toLowerCase().replaceAll(' ', '-')}.mp3`;
const effect = (name: string) => `/race/sound/${name}.mp3`;
const [CROWD, ROAR, GATE, HARE, BELL] = ['crowd', 'roar', 'gate', 'hare', 'bell'].map(effect);
/** Paws and hooves loop. The engines are one recording of the whole start, from six seconds before the lights go out. */
const FEET: Record<Sport, string> = {
  dogs: effect('paws'), horses: effect('hooves'), motorbikes: effect('engines-motorbikes'), cars: effect('engines-cars'),
};
const ENGINES_FROM = -6;
const EFFECTS: Record<Sport, string[]> = {
  dogs: [CROWD, ROAR, GATE, FEET.dogs, HARE], horses: [CROWD, ROAR, GATE, FEET.horses, BELL],
  motorbikes: [CROWD, ROAR, FEET.motorbikes], cars: [CROWD, ROAR, FEET.cars],
};
/** Loops carry this much spare sound at each end, so that they join without a click. */
const MARGIN = 0.25;
const FADE = 0.12;
/** The moment in the hare recording when it goes past, and when that happens in the race. */
const HARE_PASSES = 2.9 + 0.55;

/** Lines that name nobody. */
const ANYONE: Record<Sport, string> = {
  dogs: `${VOICES}any.mp3`, horses: `${VOICES}any-horses.mp3`, motorbikes: `${VOICES}any-motorbikes.mp3`, cars: `${VOICES}any-cars.mp3`,
};

const voicesOf = (sport: Sport, names: string[]) => [ANYONE[sport], ...names.map(fileOf)];

/** Fetches the recordings ahead of the race. */
export function preloadSound(sport: Sport, names: string[]) {
  for (const url of [...EFFECTS[sport], ...voicesOf(sport, names)]) load(url).catch(() => {}); // asked for again at the race
}

export function createRaceSound(options: {
  sport: Sport;
  /** As the commentator says them. */
  names: string[];
  muted: boolean;
  /** Seconds since the traps opened. Negative before that. */
  clock: () => number;
  /** A crowd before and after the race too, or only while it runs. */
  ambient: boolean;
  onAudible: (audible: boolean) => void;
}): RaceSound {
  const { sport } = options;
  const effects = EFFECTS[sport];
  const ctx = audioContext();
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

    const before = () => {
      if (sport === 'dogs') once(HARE, -HARE_PASSES, 0.55);
    };
    const quiet = options.ambient ? 0.34 : 0;
    const motor = isMotor(sport);
    if (!race) {
      if (options.ambient) loop(CROWD, [[-5, quiet], [-1, 0.55]]);
      before();
      if (motor) once(FEET[sport], ENGINES_FROM, 0.8);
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
    if (motor) once(FEET[sport], ENGINES_FROM, 0.8);
    else loop(FEET[sport], [[0.1, 0], [0.5, 0.55], [finish, 0.6], [last + 0.5, 0]]);
    before();
    if (!motor) once(GATE, -0.05, 1);
    if (sport === 'horses') once(BELL, -0.02, 0.5);
    for (const line of lines) {
      const clips = CLIPS[sport];
      const [from] = (line.name === null ? clips.any : clips.names[line.name])[line.key];
      once(line.name === null ? ANYONE[sport] : fileOf(line.name), line.at, 1, speech, from, line.seconds);
    }
  }

  async function fetchAll() {
    if (loading) return;
    loading = true;
    const voices = voicesOf(sport, options.names);
    unload((url) => url.startsWith(VOICES) && !voices.includes(url)); // only the latest race's voices are kept
    try {
      const found = await Promise.all([
        ...effects.map((url) => load(url)),
        ...voices.map((url) => load(url).catch(() => null)), // a missing line is simply not said
      ]);
      buffers = new Map([...effects, ...voices].flatMap((url, i) => (found[i] ? [[url, found[i]] as const] : [])));
      arrange();
    } catch (error) {
      console.warn('Race sound could not be loaded.', error); // the race is fine without it
    } finally {
      loading = false;
    }
  }

  const watch = watchSound(() => !muted, arrange);
  arrange();

  return {
    setRace(lines, finish, last) {
      race = { lines, finish, last };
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
      master.disconnect();
      watch.stop();
    },
  };
}
