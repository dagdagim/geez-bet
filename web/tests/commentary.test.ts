import assert from 'node:assert/strict';
import { test } from 'node:test';
import clips from '../lib/commentary-clips.json' with { type: 'json' };
import { callRace, voiceOf } from '../lib/commentary.ts';
import { DOG_NAMES } from '../lib/dogs.ts';
import { distance, orderAt, planRace, START_DELAY } from '../lib/race-plan.ts';
import { createRace, DEFAULT_RULES, RACE_SECONDS, scheduleFrom } from '../lib/racing.ts';

const calls = Array.from({ length: 3000 }, (_, i) => {
  const { result, runners } = createRace(i, 'call-secret');
  const race = planRace(result, RACE_SECONDS);
  // Every other race has only dogs whose names are not recorded, as when an admin adds them.
  const voices = runners.map((r) => voiceOf(i % 2 ? r : { ...r, name: `New ${r.trap}` }, clips));
  const names = new Map(runners.map((r, j) => [r.trap, voices[j]]));
  const trapOf = new Map(runners.map((r, j) => [voices[j], r.trap]));
  return { race, trapOf, lines: callRace(race, names, clips) };
});

test('dogs cross the line in the official order, each at its own time', () => {
  for (const { race } of calls) {
    for (const trap of race.order) {
      const { finish } = race.plans.get(trap)!;
      assert.ok(Math.abs(distance(race, trap, finish) - race.total) < 0.01);
    }
    assert.deepEqual(orderAt(race, race.last), race.order);
  }
});

test('every dog has every recorded line', () => {
  for (const name of [...DOG_NAMES, ...['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map((n) => `Trap ${n}`)]) {
    const spans: Record<string, number[]> = clips.dogs[name as keyof typeof clips.dogs];
    for (const key of Object.keys(clips.dogs['Copper Lane'])) assert.ok(spans[key][1] > 0.4, `${name} ${key}`);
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
    assert.ok(race.last < 15);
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
      if (key === 'last') assert.equal(trap, order[5]);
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
  const { startsAt, settlesAt, endsAt } = scheduleFrom(0, DEFAULT_RULES);
  for (const { race, lines } of calls) {
    const opens = startsAt + START_DELAY * 1000;
    assert.ok(opens + race.last * 1000 < settlesAt);
    const end = lines[lines.length - 1];
    assert.ok(opens + (end.at + end.seconds) * 1000 < endsAt);
  }
});
