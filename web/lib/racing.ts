// Race rules, odds, draw and settlement. Pure functions, no database or network.
import { createHash, createHmac } from 'node:crypto';
import { DOG_NAMES } from './dogs.ts';
import { HORSE_NAMES } from './horses.ts';
import { DRIVER_NAMES } from './drivers.ts';
import { RIDER_NAMES } from './riders.ts';
import { firstThrees, numbersTo, SPORTS, sportOf, type Condition, type Sport } from './sports.ts';

// ------------------------------------------------------------------ rules

/** What an admin can change about the races. Times are in milliseconds, margins in whole percent. */
export type Rules = {
  /** How long betting stays open. */
  betting: number;
  /** How long the result stays up before the next race. */
  results: number;
  /** For every kind of bet, though not every sport has them all. */
  margins: Margins;
  /** The dogs, horses, riders or drivers that races are drawn from. */
  animals: Animal[];
  /** How many of them run in each race. */
  field: number;
  /** Motor races from the change on: each race draws `field` of this many bikes or cars, a different six each time. */
  pool?: number;
  /**
   * Dogs and horses: how fast they run on screen, in percent of the pace they first had. A race still takes the same
   * time, so the schedule and results stay as they are; faster runners cover more track in it. Left out, 100.
   */
  pace?: number;
};
/** The pace an admin can choose from, in percent. */
export const PACES = { least: 60, most: 160 };
/** Dogs and horses run this much faster than at first, a little quicker, unless the admin sets another pace. */
export const FASTER = 115;
export type Margins = { win: number; place: number; show: number; quinella: number; exacta: number; trifecta: number };
export type Animal = Attributes & { name: string; active: boolean };
type Attributes = {
  speed: number;
  acceleration: number;
  stamina: number;
  consistency: number;
  trapPreference: number;
};

/** Between betting closing and the off. */
const LOADING = 5_000;
/** From the off until bets are paid. */
const running = (sport: Sport) => SPORTS[sport].seconds * 1000 + 2_500;

/** A new animal's ability, worked out from its name so that it is varied but repeatable. */
export function newAnimal(sport: Sport, name: string): Animal {
  const bytes = createHash('sha256').update(name).digest();
  return {
    name,
    active: true,
    speed: 72 + (bytes[1] % 24),
    acceleration: 72 + (bytes[2] % 24),
    stamina: 72 + (bytes[3] % 24),
    consistency: 60 + (bytes[4] % 35),
    trapPreference: 1 + (bytes[5] % SPORTS[sport].field),
  };
}

const MARGINS: Margins = { win: 10, place: 6, show: 6, quinella: 18, exacta: 18, trifecta: 25 };
/** What each sport starts with. Four minutes of betting for dogs, and a horse race every 2 minutes. */
export const DEFAULT_RULES: Record<Sport, Rules> = {
  dogs: {
    betting: 240_000, results: 8_500, margins: MARGINS, animals: DOG_NAMES.map((name) => newAnimal('dogs', name)),
    field: SPORTS.dogs.field, pace: FASTER,
  },
  horses: {
    betting: 80_000, results: 12_500, margins: { ...MARGINS, win: 12, place: 8, show: 8 },
    animals: HORSE_NAMES.map((name) => newAnimal('horses', name)),
    field: SPORTS.horses.field, pace: FASTER,
  },
  motorbikes: {
    betting: 80_000, results: 12_500, margins: { ...MARGINS, win: 12, place: 8, show: 8 },
    animals: RIDER_NAMES.map((name) => newAnimal('motorbikes', name)),
    field: SPORTS.motorbikes.field, pool: SPORTS.motorbikes.pool,
  },
  cars: {
    betting: 80_000, results: 12_500, margins: { ...MARGINS, win: 12, place: 8, show: 8 },
    animals: DRIVER_NAMES.map((name) => newAnimal('cars', name)),
    field: SPORTS.cars.field, pool: SPORTS.cars.pool,
  },
};

// ------------------------------------------------------------------ schedule

export type Schedule = {
  opensAt: number;
  closesAt: number;
  startsAt: number;
  settlesAt: number;
  endsAt: number;
};

type Timing = Pick<Rules, 'betting' | 'results'>;

export const raceLength = (sport: Sport, { betting, results }: Timing) => betting + LOADING + running(sport) + results;

export function scheduleFrom(sport: Sport, opensAt: number, timing: Timing): Schedule {
  const closesAt = opensAt + timing.betting;
  const startsAt = closesAt + LOADING;
  const settlesAt = startsAt + running(sport);
  return { opensAt, closesAt, startsAt, settlesAt, endsAt: settlesAt + timing.results };
}

// ------------------------------------------------------------------ types

/** Odds are whole hundredths: 450 means 4.50. Money is whole cents. */
export type Runner = {
  /** The trap of a dog, or the number of a horse. */
  trap: number;
  /** Races drawn from a pool of bikes or cars: the number of the one this runner rides or drives. See numberOf. */
  number?: number;
  name: string;
  form: number[];
  chance: number;
  win: number;
  place: number;
  /** Races with a show bet only. */
  show?: number;
  /** Dogs only: weight on the day in tenths of a kilo, and birthday. Races kept from before they were shown have none. */
  weight?: number;
  born?: number;
};

/** A dog's usual weight in tenths of a kilo, 25.5 to 36.4 kg, and its birthday, from its name. */
export function dogBody(name: string) {
  const bytes = createHash('sha256').update(`body:${name}`).digest();
  return { weight: 255 + (bytes.readUInt16BE(0) % 110), born: Date.UTC(2022, 0, 1) + (bytes.readUInt32BE(2) % 1096) * 86_400_000 };
}

export type PairPrice = { first: number; second: number; odds: number };
export type RaceResult = { order: number[]; times: number[] };
export type Race = {
  id: number;
  condition: Condition;
  runners: Runner[];
  quinella: PairPrice[];
  exacta: PairPrice[];
  /** Races with a trifecta only: the odds for every first three, in the order of firstThrees. */
  trifecta?: number[];
  seed: string;
  /** Set when the system picked the result in test mode, on a copy of the site that is not the live one. */
  test?: boolean;
  /** SHA-256 of the seed. Shown before the race; the seed is shown once it starts. */
  hash: string;
  result: RaceResult;
};

// ------------------------------------------------------------------ randomness

export function sha256(text: string) {
  return createHash('sha256').update(text).digest('hex');
}

/** Repeatable random numbers in [0, 1) from a key. The nth is sha256(key:n). */
export function randomFrom(key: string) {
  let n = 0;
  return () => parseInt(sha256(`${key}:${n++}`).slice(0, 12), 16) / 2 ** 48;
}

// ------------------------------------------------------------------ odds

/** The same rating formula as js/odds-engine.js. */
function rate(sport: Sport, field: number, a: Attributes, trap: number, form: number[], condition: Condition) {
  const speedWeight = { NORMAL: 0.35, FAST: 0.4, WET: 0.3, HEAVY: 0.25 }[condition];
  const staminaWeight = { NORMAL: 0.25, FAST: 0.2, WET: 0.3, HEAVY: 0.35 }[condition];
  const base =
    a.speed * speedWeight + a.acceleration * 0.25 + a.stamina * staminaWeight + a.consistency * 0.15;
  const rail = sport !== 'dogs' ? 0 : trap === 1 ? 1.5 : trap === 2 ? 0.8 : 0; // the inside helps dogs
  const middle = (field + 1) / 2;
  const average = form.reduce((sum, f) => sum + f, 0) / form.length;
  return base * (1 - Math.abs(trap - a.trapPreference) * 0.015) + rail + Math.max(-2, (middle - average) * 0.8);
}

function winChances(ratings: number[]) {
  const best = Math.max(...ratings);
  const weights = ratings.map((r) => Math.exp((r - best) / 8.5));
  const total = weights.reduce((sum, w) => sum + w, 0);
  return weights.map((w) => w / total);
}

/** Chance of each runner finishing in the first two. */
export function placeChances(win: number[]) {
  return win.map((p, i) =>
    win.reduce((sum, q, j) => (j === i ? sum : sum + (q * p) / (1 - q)), p),
  );
}

/** Chance of runner i winning with runner j second. */
const exactaChance = (win: number[], i: number, j: number) => (win[i] * win[j]) / (1 - win[i]);
const trifectaChance = (win: number[], i: number, j: number, k: number) =>
  (exactaChance(win, i, j) * win[k]) / (1 - win[i] - win[j]);

/** Chance of each runner finishing in the first three. */
export function showChances(win: number[]) {
  const chances = win.map(() => 0);
  for (const three of firstThrees(win.length)) {
    const [i, j, k] = three.map((n) => n - 1);
    const chance = trifectaChance(win, i, j, k);
    for (const at of [i, j, k]) chances[at] += chance;
  }
  return chances;
}

/** Decimal odds in hundredths, rounded down to the step so the margin is never lost. */
function price(chance: number, margin: number, step: number, max: number) {
  const fair = 100 / (chance * (1 + margin / 100));
  return Math.max(101, Math.min(max, Math.floor(fair / step) * step));
}

export function quinellaPrices(win: number[], margin: number): PairPrice[] {
  return win.flatMap((_, i) =>
    win.slice(i + 1).map((_, k) => {
      const j = i + 1 + k;
      const chance = exactaChance(win, i, j) + exactaChance(win, j, i);
      return { first: i + 1, second: j + 1, odds: price(chance, margin, 5, 7500) };
    }),
  );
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

export function createRace(raceId: number, secret: string, rules: Rules = DEFAULT_RULES[sportOf(raceId)]): Race {
  const sport = sportOf(raceId);
  const { field } = rules;
  // Two separate keys, so nothing on the racecard gives the result away.
  const card = randomFrom(createHmac('sha256', secret).update(`card:${raceId}`).digest('hex'));
  const seed = createHmac('sha256', secret).update(`result:${raceId}`).digest('hex');

  const condition = (['NORMAL', 'NORMAL', 'FAST', 'WET', 'HEAVY'] as const)[Math.floor(card() * 5)];
  const stable = rules.animals.filter((animal) => animal.active);
  const entries = Array.from({ length: field }, (_, i) => {
    const animal = stable.splice(Math.floor(card() * stable.length), 1)[0];
    const form = Array.from({ length: 5 }, () => 1 + Math.floor(card() * field));
    return { trap: i + 1, animal, form };
  });

  const win = winChances(entries.map((e) => rate(sport, field, e.animal, e.trap, e.form, condition)));
  const place = placeChances(win);
  const { margins } = rules;
  const show = SPORTS[sport].bets.includes('SHOW') ? showChances(win) : null;
  // Its own numbers, so the rest of the card is the same as before weights were shown.
  const scales = randomFrom(createHmac('sha256', secret).update(`weights:${raceId}`).digest('hex'));
  const body = (name: string) => {
    const { weight, born } = dogBody(name);
    return { weight: weight + Math.round((scales() - 0.5) * 8), born }; // up to 0.4 kg either way on the day
  };
  // A race from a pool of bikes or cars draws its six with its own numbers, so the rest of the card is the same as without.
  // They line up in the order of their numbers.
  let bikes: number[] | null = null;
  if (rules.pool) {
    const draw = randomFrom(createHmac('sha256', secret).update(`bikes:${raceId}`).digest('hex'));
    const pool = numbersTo(rules.pool);
    bikes = Array.from({ length: field }, () => pool.splice(Math.floor(draw() * pool.length), 1)[0]).sort((a, b) => a - b);
  }
  const runners = entries.map((e, i) => ({
    trap: e.trap,
    ...(bikes && { number: bikes[i] }),
    name: e.animal.name,
    form: e.form,
    chance: win[i],
    win: price(win[i], margins.win, 5, 5100),
    place: price(place[i], margins.place, 5, 2500),
    ...(show && { show: price(show[i], margins.show, 5, 1500) }),
    ...(sport === 'dogs' && body(e.animal.name)),
  }));
  const exacta = runners.flatMap((a, i) =>
    runners.flatMap((b, j) =>
      i === j
        ? []
        : [{ first: a.trap, second: b.trap, odds: price(exactaChance(win, i, j), margins.exacta, 10, 15000) }],
    ),
  );

  const random = randomFrom(seed);
  const order = drawOrder(win, random);
  const [least, spread] = SPORTS[sport].gaps;
  let time = SPORTS[sport].time[condition] + (random() - 0.5) * 0.4;
  const times = order.map((_, i) => {
    if (i > 0) time += least + random() * spread;
    return Math.round(time * 100) / 100;
  });

  return {
    id: raceId, condition, runners, quinella: quinellaPrices(win, margins.quinella), exacta,
    ...(SPORTS[sport].bets.includes('TRIFECTA') && {
      trifecta: firstThrees(field).map(([i, j, k]) => price(trifectaChance(win, i - 1, j - 1, k - 1), margins.trifecta, 50, 50_000)),
    }),
    seed, hash: sha256(seed),
    result: { order, times },
  };
}
