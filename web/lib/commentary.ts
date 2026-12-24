// Decides what the commentator says and when. Every line describes the run as it is at that moment.
import { distance, orderAt, type RacePlan } from './race-plan.ts';
import { numberOf, type Sport } from './sports.ts';

// As art/voice.py records them, for runners whose own names are not recorded.
const NUMBERS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen'];

/** Where each recorded line starts in its audio file and how long it lasts, in seconds. */
type Spans = Record<string, number[]>;
export type Clips = { words: Record<string, string>; any: Spans; names: Record<string, Spans> };
/** `name` is the runner the line is about, or null. `at` is in seconds from the traps opening. */
export type Line = { at: number; seconds: number; key: string; name: string | null; text: string };

const PAUSE = 0.14;
/** Seconds after which a line may be said again. A horse race is long enough to need it. */
const REPEAT = 8;

/** What the commentator calls a runner: its name if that has been recorded, or else its number. */
export function voiceOf(sport: Sport, runner: { trap: number; number?: number; name: string }, clips: Clips) {
  if (Object.hasOwn(clips.names, runner.name)) return runner.name;
  const number = NUMBERS[numberOf(runner) - 1];
  return `${sport === 'dogs' ? 'Trap' : 'Number'} ${number}`;
}

export function callRace(race: RacePlan, names: Map<number, string>, clips: Clips): Line[] {
  const lines: Line[] = [];
  const { length, speed } = race.pace;
  const spanOf = (key: string, trap: number | null) =>
    (trap === null ? clips.any : clips.names[names.get(trap)!])[key][1];
  const say = (at: number, key: string, trap: number | null = null) => {
    const name = trap === null ? null : names.get(trap)!;
    const seconds = spanOf(key, trap);
    lines.push({ at, seconds, key, name, text: clips.words[key].replace('{}', name ?? '') });
    return at + seconds + PAUSE;
  };

  say(-4.3, 'intraps');
  say(-2.2, 'ready');
  let t = say(0.12, 'off');

  // ---- the run, up to the line
  const line = race.plans.get(race.order[0])!.finish;
  const used = new Set<string>();
  const saidAt = new Map<string, number>();
  let called = 0; // the leader the listener last heard about
  let last = 0; // the runner just named
  let turn = 0;
  while (t < line) {
    const order = orderAt(race, t);
    const [first, second, third] = order;
    const gap = (distance(race, first, t) - distance(race, second, t)) / length;
    const before = orderAt(race, Math.max(0.5, t - 2.5));
    const mover = order.slice(1, 4).find((trap) => before.indexOf(trap) - order.indexOf(trap) >= 2);
    const late = t > line - 4.2;

    const wanted: [string, number | null][] = [];
    if (called === 0) {
      wanted.push([turn % 2 === race.order[0] % 2 ? 'break' : 'break2', first]);
    } else if (late && !used.has('late')) {
      // If that is too long to finish in time, what the second is doing.
      wanted.push(['late', first], gap < 0.5 ? ['close', null] : ['chase', second]);
    } else if (first !== called) {
      wanted.push(['front', first]);
    } else if (late) {
      if (gap < 0.5) wanted.push(['and', second], ['close', null]);
      else wanted.push(['chase', second]);
    } else if (turn === 1 && second !== last) {
      wanted.push(['from', second]);
    } else if (turn === 2 && used.has('from') && third !== last) {
      wanted.push(['then', third]);
    } else {
      if (mover && !used.has(`move${mover}`)) wanted.push(['move', mover]);
      if (gap > 1.2 && !used.has('clear')) wanted.push(['clear', null]);
      if (gap < 0.3 && !used.has('close')) wanted.push(['close', null]);
      if (!used.has('last')) wanted.push(['last', order[order.length - 1]]);
    }
    // Something true to say when none of the above fits.
    if (gap < 0.5) wanted.push(['close', null]);
    wanted.push(['lead3', first], ['from', second], ['lead2', first], ['then', third], ['lead', first], ['and', second]);
    // Take the first line that is new and is over before the winner gets there.
    const next = wanted.find(
      ([key, trap]) =>
        !(used.has(key + (trap ?? '')) && t - saidAt.get(key + (trap ?? ''))! < REPEAT) &&
        key !== lines[lines.length - 1].key && trap !== last &&
        t + spanOf(key, trap) < line - 0.1,
    );
    if (!next) {
      t += 0.25;
      continue;
    }
    const [key, trap] = next;
    used.add(key).add(key + (trap ?? ''));
    saidAt.set(key + (trap ?? ''), t);
    if (trap === first) called = first;
    last = trap ?? 0;
    t = say(t, key, trap);
    turn++;
  }

  // ---- the result
  const [winner, second, third] = race.order;
  const tight = (race.plans.get(second)!.finish - line) * speed < length * 0.35;
  t = say(line + 0.05, tight ? 'win2' : 'win', winner);
  t = say(Math.max(t, race.plans.get(second)!.finish), 'second', second);
  say(Math.max(t, race.plans.get(third)!.finish), 'third', third);
  return lines;
}
