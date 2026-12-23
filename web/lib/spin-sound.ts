// The sound of a spin: the ball whirring round the rim and slowing, its clacks on the diamonds and frets, and the number
// called when it stops. Timed from the spin's own clock, so it can be started, silenced or joined at any moment.
import amharic from './keno-clips-am.json';
import english from './keno-clips.json';
import { audioContext, languageChoice, load, watchSound, type Language } from './sound';
import type { SpinPath } from './spin-view';

/** The Keno callers say the numbers 1 to 80, so they call the wheel's too. Zero is left unsaid. */
const CALLERS: Record<Language, { url: string; spans: Record<string, number[]> }> = {
  am: { url: '/keno/numbers-am.mp3', spans: amharic },
  en: { url: '/keno/numbers.mp3', spans: english },
};

export type SpinSound = {
  setSpin(spin: { path: SpinPath; result: number } | null): void;
  setMuted(muted: boolean): void;
  setLanguage(language: Language): void;
  destroy(): void;
};

export const preloadSpin = () => void load(CALLERS[languageChoice.read()].url).catch(() => {});

let noise: AudioBuffer | null = null;
/** Two seconds of hiss, made once, for the rolling and the clacks. */
function hiss(ctx: AudioContext) {
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  return noise;
}

export function createSpinSound(options: {
  muted: boolean;
  language: Language;
  /** Seconds since the ball was thrown. Negative before that. */
  clock: () => number;
  onAudible: (audible: boolean) => void;
}): SpinSound {
  const ctx = audioContext();
  let { muted, language } = options;
  let spin: { path: SpinPath; result: number } | null = null;
  let voice: AudioBuffer | null = null;
  let loading: Language | null = null;
  let gone = false;
  let playing: { out: GainNode; nodes: AudioScheduledSourceNode[] } | null = null;

  function stop() {
    if (!playing) return;
    const now = ctx.currentTime;
    playing.out.gain.setValueAtTime(playing.out.gain.value, now);
    playing.out.gain.linearRampToValueAtTime(0, now + 0.05);
    for (const node of playing.nodes) node.stop(now + 0.06);
    playing = null;
  }

  function arrange() {
    stop();
    if (gone) return;
    const audible = !muted && ctx.state === 'running' && !document.hidden;
    options.onAudible(audible);
    if (!audible || !spin) return;
    if (!voice) void fetchVoice(); // the ball is heard meanwhile; the number once it has loaded

    const { path, result } = spin;
    const now = ctx.currentTime;
    const zero = now - options.clock(); // when the ball was thrown, on the audio clock
    const from = Math.max(0, options.clock());
    const out = ctx.createGain();
    out.connect(ctx.destination);
    const nodes: AudioScheduledSourceNode[] = [];
    playing = { out, nodes };

    // Rolling: hiss through a filter that drops as the ball slows, loud on the rim and softer on the rotor.
    if (from < path.rest) {
      const roll = ctx.createBufferSource();
      roll.buffer = hiss(ctx);
      roll.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.Q.value = 1.4;
      const low = ctx.createBiquadFilter();
      low.type = 'lowpass';
      low.frequency.value = 5200;
      const level = ctx.createGain();
      level.gain.value = 0;
      roll.connect(band).connect(low).connect(level).connect(out);
      for (let t = from; t <= path.rest + 0.2; t += 0.1) {
        const { speed, r, up } = path.at(t);
        const fast = Math.min(1, Math.abs(speed) / 14);
        const onRim = t < path.drop ? 1 : t < path.land ? 0.8 : 0.45;
        const at = zero + t;
        band.frequency.linearRampToValueAtTime(380 + 2600 * fast * (r / 0.39), at);
        level.gain.linearRampToValueAtTime(t >= path.rest ? 0 : (0.05 + 0.3 * fast) * onRim * (up > 0.004 ? 0.4 : 1), at);
      }
      roll.start(zero + from);
      roll.stop(zero + path.rest + 0.3);
      nodes.push(roll);
    }

    // A clack: a click of hiss through a ringing filter, like ivory on wood and metal.
    for (const { at, hard } of path.knocks) {
      if (at < from - 0.02) continue;
      const start = zero + at;
      const click = ctx.createBufferSource();
      click.buffer = hiss(ctx);
      const ring = ctx.createBiquadFilter();
      ring.type = 'bandpass';
      ring.frequency.value = 2400 + hard * 1400;
      ring.Q.value = 7;
      const level = ctx.createGain();
      level.gain.setValueAtTime(0.0001, start);
      level.gain.exponentialRampToValueAtTime(0.9 * hard + 0.1, start + 0.003);
      level.gain.exponentialRampToValueAtTime(0.0001, start + 0.07 + hard * 0.05);
      click.connect(ring).connect(level).connect(out);
      click.start(start, Math.random() * 1.5);
      click.stop(start + 0.15);
      nodes.push(click);
    }

    // The number, half a second after the ball stops.
    const line = voice && result > 0 ? CALLERS[language].spans[String(result)] : null;
    const sayAt = path.rest + 0.5;
    if (line && from <= sayAt + 0.05) {
      const node = ctx.createBufferSource();
      node.buffer = voice;
      node.connect(out);
      node.start(zero + sayAt, line[0], line[1]);
      nodes.push(node);
    }
  }

  async function fetchVoice() {
    const asked = language;
    if (loading === asked) return;
    loading = asked;
    try {
      const recording = await load(CALLERS[asked].url);
      if (language !== asked) return;
      voice = recording;
      arrange();
    } catch (error) {
      console.warn('The voice for Spin could not be loaded.', error); // the spin is fine without it
    } finally {
      if (loading === asked) loading = null;
    }
  }

  const watch = watchSound(() => !muted, arrange);
  arrange();

  return {
    setSpin(next) {
      if (next?.path === spin?.path && next?.result === spin?.result) return;
      spin = next;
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
