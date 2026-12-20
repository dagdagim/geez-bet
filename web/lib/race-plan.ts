// Turns a result into a run: where every runner is at every moment. Pure functions, shared by the
// picture and the commentary so that they always agree.
// Distances are in units of 165 to a metre.
import type { Sport } from './sports.ts';

export const METRE = 165;
type Pace = {
  /** One animal, nose to rump. */
  length: number;
  /** Units per second. */
  speed: number;
  /** How many seconds behind one length is. */
  gap: number;
  /** The part of the race it takes to get up to speed. */
  ease: number;
};
export const PACE: Record<Sport, Pace> = {
  dogs: { length: 190, speed: 2100, gap: 0.07, ease: 0.05 },
  horses: { length: 400, speed: 2800, gap: 0.17, ease: 0.08 },
};
/** The broadcast runs this many seconds behind the real off, so the result is here before the traps open. */
export const START_DELAY = 1.6;

export type RunResult = { order: number[]; times: number[] };
type Plan = { finish: number; a: number; b: number; phase: number; cadence: number };
export type RacePlan = { pace: Pace; plans: Map<number, Plan>; order: number[]; total: number; last: number };

const mod = (v: number, n: number) => ((v % n) + n) % n;
/** A repeatable random number in [0, 1). */
export const noise = (n: number) => mod(Math.sin(n * 127.1 + 311.7) * 43758.5453, 1);

export function planRace(sport: Sport, result: RunResult, seconds: number): RacePlan {
  const pace = PACE[sport];
  // In lengths. Long gaps are squeezed so that the field stays in view.
  const gaps = result.times.map((time) => (time - result.times[0]) / pace.gap);
  const squeeze = Math.min(1, 4.2 / (gaps[gaps.length - 1] || 1));
  const plans = new Map<number, Plan>();
  result.order.forEach((trap, i) => {
    const seed = i * 17 + Math.round(result.times[i] * 100);
    plans.set(trap, {
      finish: seconds + (gaps[i] * squeeze * pace.length) / pace.speed,
      a: (noise(seed) - 0.5) * 0.028,
      b: (noise(seed + 1) - 0.5) * 0.013,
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
