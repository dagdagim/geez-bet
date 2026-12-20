// Race schedule, odds, draw and settlement. Pure functions, no database or network.
import { createHash, createHmac } from 'node:crypto';
import { DOG_NAMES } from './dogs.ts';

// ------------------------------------------------------------------ schedule

// A new race every 90 seconds, worked out from the clock, so no background job is needed.
const CYCLE = 90_000;
const BETTING = 60_000;
const OFF = 65_000;
const SETTLE = 81_500;
/** Seconds the winner takes to reach the line on screen. */
export const RACE_SECONDS = 14;

export type Schedule = {
  opensAt: number;
  closesAt: number;
  startsAt: number;
  settlesAt: number;
  endsAt: number;
};

export function raceIdAt(now: number) {
  return Math.floor(now / CYCLE);
}

export function scheduleOf(raceId: number): Schedule {
  const opensAt = raceId * CYCLE;
  return {
    opensAt,
    closesAt: opensAt + BETTING,
    startsAt: opensAt + OFF,
    settlesAt: opensAt + SETTLE,
    endsAt: opensAt + CYCLE,
  };
}

/** Race number within the day (UTC), starting at 1. */
export function raceNumber(raceId: number) {
  return (raceId % (86_400_000 / CYCLE)) + 1;
}

// ------------------------------------------------------------------ types

export type Condition = 'FAST' | 'NORMAL' | 'WET' | 'HEAVY';
export type BetType = 'WIN' | 'PLACE' | 'EXACTA';
export type Selection = { type: BetType; first: number; second: number | null };

/** Odds are whole hundredths: 450 means 4.50. Money is whole cents. */
export type Runner = {
  trap: number;
  name: string;
  form: number[];
  chance: number;
  win: number;
  place: number;
};
export type ExactaPrice = { first: number; second: number; odds: number };
export type RaceResult = { order: number[]; times: number[] };
export type Race = {
  id: number;
  condition: Condition;
  runners: Runner[];
  exacta: ExactaPrice[];
  seed: string;
  /** SHA-256 of the seed. Shown before the race; the seed is shown once it starts. */
  hash: string;
  result: RaceResult;
};

// ------------------------------------------------------------------ randomness

export function sha256(text: string) {
  return createHash('sha256').update(text).digest('hex');
}

/** Repeatable random numbers in [0, 1) from a key. The nth is sha256(key:n). */
function randomFrom(key: string) {
  let n = 0;
  return () => parseInt(sha256(`${key}:${n++}`).slice(0, 12), 16) / 2 ** 48;
}

// ------------------------------------------------------------------ odds

type Attributes = {
  speed: number;
  acceleration: number;
  stamina: number;
  consistency: number;
  trapPreference: number;
};

/** The same rating formula as js/odds-engine.js. */
function rate(a: Attributes, trap: number, form: number[], condition: Condition) {
  const speedWeight = { NORMAL: 0.35, FAST: 0.4, WET: 0.3, HEAVY: 0.25 }[condition];
  const staminaWeight = { NORMAL: 0.25, FAST: 0.2, WET: 0.3, HEAVY: 0.35 }[condition];
  const base =
    a.speed * speedWeight + a.acceleration * 0.25 + a.stamina * staminaWeight + a.consistency * 0.15;
  const rail = trap === 1 ? 1.5 : trap === 2 ? 0.8 : 0;
  const average = form.reduce((sum, f) => sum + f, 0) / form.length;
  return base * (1 - Math.abs(trap - a.trapPreference) * 0.015) + rail + Math.max(-2, (3.5 - average) * 0.8);
}

function winChances(ratings: number[]) {
  const best = Math.max(...ratings);
  const weights = ratings.map((r) => Math.exp((r - best) / 8.5));
  const total = weights.reduce((sum, w) => sum + w, 0);
  return weights.map((w) => w / total);
}

/** Chance of each dog finishing in the first two. */
export function placeChances(win: number[]) {
  return win.map((p, i) =>
    win.reduce((sum, q, j) => (j === i ? sum : sum + (q * p) / (1 - q)), p),
  );
}

/** Decimal odds in hundredths, rounded down to the step so the margin is never lost. */
function price(chance: number, margin: number, step: number, max: number) {
  const fair = 100 / (chance * (1 + margin));
  return Math.max(101, Math.min(max, Math.floor(fair / step) * step));
}

// ------------------------------------------------------------------ race

/** Picks the finishing order one place at a time, using the chances the odds came from. */
export function drawOrder(chances: number[], random: () => number) {
  const left = chances.map((chance, i) => ({ trap: i + 1, chance }));
  const order: number[] = [];
  while (left.length > 0) {
    let mark = random() * left.reduce((sum, d) => sum + d.chance, 0);
    let pick = 0;
    while (pick < left.length - 1 && mark >= left[pick].chance) {
      mark -= left[pick].chance;
      pick++;
    }
    order.push(left.splice(pick, 1)[0].trap);
  }
  return order;
}

export function createRace(raceId: number, secret: string): Race {
  // Two separate keys, so nothing on the racecard gives the result away.
  const card = randomFrom(createHmac('sha256', secret).update(`card:${raceId}`).digest('hex'));
  const seed = createHmac('sha256', secret).update(`result:${raceId}`).digest('hex');

  const condition = (['NORMAL', 'NORMAL', 'FAST', 'WET', 'HEAVY'] as const)[Math.floor(card() * 5)];
  const names = [...DOG_NAMES];
  const entries = Array.from({ length: 6 }, (_, i) => {
    const name = names.splice(Math.floor(card() * names.length), 1)[0];
    const form = Array.from({ length: 5 }, () => 1 + Math.floor(card() * 6));
    return { trap: i + 1, name, form };
  });

  const win = winChances(entries.map((e) => rate(attributesOf(e.name), e.trap, e.form, condition)));
  const place = placeChances(win);
  const runners = entries.map((e, i) => ({
    ...e,
    chance: win[i],
    win: price(win[i], 0.1, 5, 5100),
    place: price(place[i], 0.06, 5, 2500),
  }));
  const exacta = runners.flatMap((a, i) =>
    runners.flatMap((b, j) =>
      i === j
        ? []
        : [{ first: a.trap, second: b.trap, odds: price((win[i] * win[j]) / (1 - win[i]), 0.18, 10, 15000) }],
    ),
  );

  const random = randomFrom(seed);
  const order = drawOrder(win, random);
  const base = { FAST: 28.1, NORMAL: 28.4, WET: 28.85, HEAVY: 29.3 }[condition];
  let time = base + (random() - 0.5) * 0.4;
  const times = order.map((_, i) => {
    if (i > 0) time += 0.02 + random() * 0.16;
    return Math.round(time * 100) / 100;
  });

  return { id: raceId, condition, runners, exacta, seed, hash: sha256(seed), result: { order, times } };
}

/** Each dog keeps the same ability in every race it runs. */
function attributesOf(name: string): Attributes {
  const bytes = createHash('sha256').update(name).digest();
  return {
    speed: 72 + (bytes[1] % 24),
    acceleration: 72 + (bytes[2] % 24),
    stamina: 72 + (bytes[3] % 24),
    consistency: 60 + (bytes[4] % 35),
    trapPreference: 1 + (bytes[5] % 6),
  };
}

// ------------------------------------------------------------------ bets

/** Current odds for a selection, or null if it is not a valid one. */
export function oddsFor(race: Race, s: Selection) {
  if (s.type === 'EXACTA') {
    return race.exacta.find((e) => e.first === s.first && e.second === s.second)?.odds ?? null;
  }
  const runner = race.runners.find((r) => r.trap === s.first);
  if (!runner || s.second !== null) return null;
  return s.type === 'WIN' ? runner.win : runner.place;
}

export function isWinner(s: Selection, order: number[]) {
  if (s.type === 'WIN') return order[0] === s.first;
  if (s.type === 'PLACE') return order[0] === s.first || order[1] === s.first;
  return order[0] === s.first && order[1] === s.second;
}

export function payout(stake: number, odds: number) {
  return Math.floor((stake * odds) / 100);
}
