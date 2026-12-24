// Turns a result into a run: where every runner is at every moment. Pure functions, shared by the
// picture and the commentary so that they always agree.
// Distances are in units of 165 to a metre.
import type { Sport } from './sports.ts';

export const METRE = 165;
type Pace = {
  /** One runner, nose to tail. */
  length: number;
  /** Units per second. */
  speed: number;
  /** How many seconds behind one length is. */
  gap: number;
  /** The part of the race it takes to get up to speed. */
  ease: number;
  /** How much each one surges and fades on the way, as a part of what a dog does. */
  wobble: number;
  /** The most lengths from the first to the last at the line, as shown. */
  spread: number;
};
export const PACE: Record<Sport, Pace> = {
  dogs: { length: 190, speed: 2100, gap: 0.07, ease: 0.05, wobble: 1, spread: 4.2 },
  horses: { length: 400, speed: 2800, gap: 0.17, ease: 0.08, wobble: 1, spread: 4.2 },
  // 2.1 m and 4.6 m long, at about 180 and 195 km/h, from a standing start. They cover far more ground than a dog, so
  // the same share of it would scatter them; they run nose to tail and swap places by a length or so.
  motorbikes: { length: 350, speed: 8400, gap: 0.042, ease: 0.14, wobble: 0.2, spread: 4 },
  cars: { length: 760, speed: 9000, gap: 0.084, ease: 0.15, wobble: 0.18, spread: 2.6 },
};
/** The broadcast runs this many seconds behind the real off, so the result is here before the traps open. */
export const START_DELAY = 1.6;

export type RunResult = { order: number[]; times: number[] };
type Plan = { finish: number; a: number; b: number; phase: number; cadence: number };
export type RacePlan = { pace: Pace; plans: Map<number, Plan>; order: number[]; total: number; last: number };

const mod = (v: number, n: number) => ((v % n) + n) % n;
/** A repeatable random number in [0, 1). */
export const noise = (n: number) => mod(Math.sin(n * 127.1 + 311.7) * 43758.5453, 1);

/** `faster` is the race's running speed in percent: at 115 they cover 15% more ground in the same time. */
export function planRace(sport: Sport, result: RunResult, seconds: number, faster = 100): RacePlan {
  const pace = { ...PACE[sport], speed: (PACE[sport].speed * faster) / 100 };
  // In lengths. Long gaps are squeezed so that the field stays in view.
  const gaps = result.times.map((time) => (time - result.times[0]) / pace.gap);
  const squeeze = Math.min(1, pace.spread / (gaps[gaps.length - 1] || 1));
  const plans = new Map<number, Plan>();
  result.order.forEach((trap, i) => {
    const seed = i * 17 + Math.round(result.times[i] * 100);
    plans.set(trap, {
      finish: seconds + (gaps[i] * squeeze * pace.length) / pace.speed,
      a: (noise(seed) - 0.5) * 0.028 * pace.wobble,
      b: (noise(seed + 1) - 0.5) * 0.013 * pace.wobble,
      phase: noise(seed + 2),
      cadence: 0.96 + noise(seed + 3) * 0.08,
    });
  });
  const last = Math.max(...[...plans.values()].map((p) => p.finish));
  return { pace, plans, order: result.order, total: pace.speed * seconds, last };
}

/** How far a runner's nose has come at time t. It reaches `total` exactly at its finish time. */
export function distance(race: RacePlan, trap: number, t: number) {
  const plan = race.plans.get(trap)!;
  if (t <= 0) return 0;
  const { ease } = race.pace;
  const u = t / plan.finish;
  if (u >= 1) {
    // Past the line they ease down to just over half speed.
    const after = t - plan.finish;
    const speed = race.total / (plan.finish * (1 - ease / 2));
    return race.total + speed * (0.55 * after + 0.54 * (1 - Math.exp(-after / 1.2)));
  }
  const run = (u < ease ? (u * u) / (2 * ease) : u - ease / 2) / (1 - ease / 2);
  const settle = Math.min(1, u / 0.15) * (1 - u);
  return race.total * (run + (plan.a * Math.sin(Math.PI * u) + plan.b * Math.sin(3 * Math.PI * u)) * settle);
}

/** Numbers from first to last. Before the line runners are ranked by distance; after it, by finish time. */
export function orderAt(race: RacePlan, t: number) {
  const at = new Map(race.order.map((trap) => [trap, distance(race, trap, t)]));
  return [...race.order].sort((p, q) => {
    const a = race.plans.get(p)!.finish, b = race.plans.get(q)!.finish;
    return t >= a || t >= b ? a - b : at.get(q)! - at.get(p)!;
  });
}
