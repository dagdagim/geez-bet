import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createRace, isWinner, oddsFor, payout, placeChances, raceIdAt, scheduleOf, sha256,
  type Selection,
} from '../lib/racing.ts';

const races = Array.from({ length: 20_000 }, (_, i) => createRace(i, 'test-secret'));

test('the same race id and secret always give the same race', () => {
  assert.deepEqual(createRace(7, 'test-secret'), races[7]);
  assert.notEqual(createRace(7, 'other').seed, races[7].seed);
});

test('every race has six different dogs and a full finishing order', () => {
  for (const race of races) {
    assert.equal(new Set(race.runners.map((r) => r.name)).size, 6);
    assert.deepEqual([...race.result.order].sort(), [1, 2, 3, 4, 5, 6]);
    assert.equal(race.hash, sha256(race.seed));
    for (let i = 1; i < 6; i++) assert.ok(race.result.times[i] > race.result.times[i - 1]);
  }
});

test('no bet on offer favours the player', () => {
  for (const race of races) {
    const win = race.runners.map((r) => r.chance);
    const place = placeChances(win);
    race.runners.forEach((r, i) => {
      assert.ok((win[i] * r.win) / 100 < 1, `win ${race.id}`);
      assert.ok((place[i] * r.place) / 100 < 1, `place ${race.id}`);
    });
    for (const e of race.exacta) {
      const chance = (win[e.first - 1] * win[e.second - 1]) / (1 - win[e.first - 1]);
      assert.ok((chance * e.odds) / 100 < 1, `exacta ${race.id}`);
    }
  }
});

test('dogs win as often as their odds say', () => {
  let expected = 0, actual = 0, place = 0, actualPlace = 0, exacta = 0, actualExacta = 0;
  for (const race of races) {
    const win = race.runners.map((r) => r.chance);
    const favourite = win.indexOf(Math.max(...win));
    expected += win[favourite];
    place += placeChances(win)[favourite];
    const next = favourite === 0 ? 1 : 0;
    exacta += (win[favourite] * win[next]) / (1 - win[favourite]);
    if (isWinner({ type: 'WIN', first: favourite + 1, second: null }, race.result.order)) actual++;
    if (isWinner({ type: 'PLACE', first: favourite + 1, second: null }, race.result.order)) actualPlace++;
    if (isWinner({ type: 'EXACTA', first: favourite + 1, second: next + 1 }, race.result.order)) actualExacta++;
  }
  const n = races.length;
  assert.ok(Math.abs(expected - actual) / n < 0.015, `win ${expected / n} vs ${actual / n}`);
  assert.ok(Math.abs(place - actualPlace) / n < 0.015, `place ${place / n} vs ${actualPlace / n}`);
  assert.ok(Math.abs(exacta - actualExacta) / n < 0.01, `exacta ${exacta / n} vs ${actualExacta / n}`);
});

test('bets settle correctly', () => {
  const order = [4, 2, 6, 1, 3, 5];
  const cases: [Selection, boolean][] = [
    [{ type: 'WIN', first: 4, second: null }, true],
    [{ type: 'WIN', first: 2, second: null }, false],
    [{ type: 'PLACE', first: 4, second: null }, true],
    [{ type: 'PLACE', first: 2, second: null }, true],
    [{ type: 'PLACE', first: 6, second: null }, false],
    [{ type: 'EXACTA', first: 4, second: 2 }, true],
    [{ type: 'EXACTA', first: 2, second: 4 }, false],
  ];
  for (const [selection, won] of cases) assert.equal(isWinner(selection, order), won);
  assert.equal(payout(1000, 455), 4550);
  assert.equal(payout(333, 115), 382);
});

test('invalid selections have no odds', () => {
  const bad: Selection[] = [
    { type: 'WIN', first: 7, second: null },
    { type: 'WIN', first: 1, second: 2 },
    { type: 'EXACTA', first: 3, second: 3 },
    { type: 'EXACTA', first: 3, second: null },
  ];
  for (const s of bad) assert.equal(oddsFor(races[0], s), null);
});

test('schedule runs in order and lines up with race ids', () => {
  const s = scheduleOf(1000);
  assert.ok(s.opensAt < s.closesAt && s.closesAt < s.startsAt && s.startsAt < s.settlesAt && s.settlesAt < s.endsAt);
  assert.equal(raceIdAt(s.opensAt), 1000);
  assert.equal(raceIdAt(s.endsAt), 1001);
});
