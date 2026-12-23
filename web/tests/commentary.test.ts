import assert from 'node:assert/strict';
import { test } from 'node:test';
import dogClips from '../lib/commentary-clips.json' with { type: 'json' };
import horseClips from '../lib/commentary-horses.json' with { type: 'json' };
import carClips from '../lib/commentary-cars.json' with { type: 'json' };
import bikeClips from '../lib/commentary-motorbikes.json' with { type: 'json' };
import { callRace, voiceOf, type Clips } from '../lib/commentary.ts';
import { DOG_NAMES } from '../lib/dogs.ts';
import { DRIVER_NAMES } from '../lib/drivers.ts';
import { HORSE_NAMES } from '../lib/horses.ts';
import { RIDER_NAMES } from '../lib/riders.ts';
import { distance, orderAt, planRace, START_DELAY } from '../lib/race-plan.ts';
import { createRace, DEFAULT_RULES, scheduleFrom } from '../lib/racing.ts';
import { ALL_SPORTS, SPORTS, type Sport } from '../lib/sports.ts';

const CLIPS: Record<Sport, Clips> = { dogs: dogClips, horses: horseClips, motorbikes: bikeClips, cars: carClips };
const calls = ALL_SPORTS.flatMap((sport) => Array.from({ length: 3000 }, (_, i) => {
  const clips = CLIPS[sport];
  const { result, runners } = createRace(i + SPORTS[sport].firstId, 'call-secret');
  const race = planRace(sport, result, SPORTS[sport].seconds);
  // Every other race has only runners whose names are not recorded, as when an admin adds them.
  const voices = runners.map((r) => voiceOf(sport, i % 2 ? r : { ...r, name: `New ${r.trap}` }, clips));
  const names = new Map(runners.map((r, j) => [r.trap, voices[j]]));
  const trapOf = new Map(runners.map((r, j) => [voices[j], r.trap]));
  return { sport, race, trapOf, lines: callRace(race, names, clips) };
}));

test('they cross the line in the official order, each at its own time', () => {
  for (const { race } of calls) {
    for (const trap of race.order) {
      const { finish } = race.plans.get(trap)!;
      assert.ok(Math.abs(distance(race, trap, finish) - race.total) < 0.01);
    }
    assert.deepEqual(orderAt(race, race.last), race.order);
  }
});

test('every runner has every recorded line', () => {
  const numbers = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
  const voices = {
    dogs: [...DOG_NAMES, ...numbers.slice(0, 6).map((n) => `Trap ${n}`)],
    horses: [...HORSE_NAMES, ...numbers.map((n) => `Number ${n}`)],
    motorbikes: [...RIDER_NAMES, ...numbers.map((n) => `Number ${n}`)],
    cars: [...DRIVER_NAMES, ...numbers.map((n) => `Number ${n}`)],
  };
  for (const sport of ALL_SPORTS) {
    const { names, words, any } = CLIPS[sport];
    for (const name of voices[sport]) {
      for (const key of Object.keys(words)) assert.ok(key in any || names[name][key][1] > 0.4, `${name} ${key}`);
    }
  }
});

test('the commentator never talks over himself and never leaves a long gap', () => {
  for (const [n, { lines, race }] of calls.entries()) {
    const longest = n % 2 ? 2.5 : 3.1; // trap numbers leave him a little less to choose from
    lines.forEach((line, i) => {
      if (i === 0) return;
      const gap = line.at - (lines[i - 1].at + lines[i - 1].seconds);
      assert.ok(gap >= 0.04, `overlap before "${line.text}"`);
      if (line.at > 0.2) assert.ok(gap < longest, `${gap}s of silence before "${line.text}"`);
    });
    lines.forEach((line, i) => {
      // Naming a dog twice running sounds wrong, except for the winner on the line.
      if (line.name && !line.key.startsWith('win')) assert.notEqual(line.name, lines[i - 1].name);
    });
    assert.ok(lines.length >= 10);
    assert.ok(race.last < race.plans.get(race.order[0])!.finish + 1.5);
  }
});

test('what he says is true when he says it, and the winner is not given away', () => {
  for (const { lines, race, trapOf } of calls) {
    const line = race.plans.get(race.order[0])!.finish;
    for (const { at, key, name } of lines) {
      const trap = name === null ? 0 : trapOf.get(name)!;
      const order = orderAt(race, at);
      if (['break', 'break2', 'lead', 'lead2', 'lead3', 'front', 'late'].includes(key)) assert.equal(trap, order[0], key);
      if (['from', 'and', 'chase'].includes(key)) assert.equal(trap, order[1], key);
      if (key === 'then') assert.equal(trap, order[2]);
      if (key === 'last') assert.equal(trap, order.at(-1));
      if (key.startsWith('win')) {
        assert.equal(trap, race.order[0]);
        assert.ok(at >= line);
      }
      if (key === 'second' || key === 'third') {
        assert.equal(trap, race.order[key === 'second' ? 1 : 2]);
        assert.ok(at >= race.plans.get(trap)!.finish);
      }
    }
  }
});

test('the race is over on screen before it is settled, and the call before the next race', () => {
  for (const { sport, race, lines } of calls) {
    const { startsAt, settlesAt, endsAt } = scheduleFrom(sport, 0, DEFAULT_RULES[sport]);
    const opens = startsAt + START_DELAY * 1000;
    assert.ok(opens + race.last * 1000 < settlesAt);
    const end = lines[lines.length - 1];
    assert.ok(opens + (end.at + end.seconds) * 1000 < endsAt);
  }
});
