import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createRace, oddsFor, placeChances, sha256,
  type Selection,
} from '../lib/racing.ts';
import { isWinner, mostPaid, payout } from '../lib/payout.ts';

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
    assert.equal(race.quinella.length, 15);
    for (const q of race.quinella) {
      const [a, b] = [win[q.first - 1], win[q.second - 1]];
      assert.ok((((a * b) / (1 - a) + (a * b) / (1 - b)) * q.odds) / 100 < 1, `quinella ${race.id}`);
      // Naming the order is harder, so it always pays more.
      for (const [first, second] of [[q.first, q.second], [q.second, q.first]]) {
        assert.ok(oddsFor(race, { type: 'EXACTA', first, second })! > q.odds, `pair ${race.id}`);
      }
    }
  }
});

test('dogs win as often as their odds say', () => {
  let expected = 0, actual = 0, place = 0, actualPlace = 0, exacta = 0, actualExacta = 0, quinella = 0, actualQuinella = 0;
  for (const race of races) {
    const win = race.runners.map((r) => r.chance);
    const favourite = win.indexOf(Math.max(...win));
    expected += win[favourite];
    place += placeChances(win)[favourite];
    const next = favourite === 0 ? 1 : 0;
    exacta += (win[favourite] * win[next]) / (1 - win[favourite]);
    quinella += (win[favourite] * win[next]) / (1 - win[favourite]) + (win[favourite] * win[next]) / (1 - win[next]);
    if (isWinner({ type: 'QUINELLA', first: 1, second: Math.max(favourite, next) + 1 }, race.result.order)) actualQuinella++;
    if (isWinner({ type: 'WIN', first: favourite + 1, second: null }, race.result.order)) actual++;
    if (isWinner({ type: 'PLACE', first: favourite + 1, second: null }, race.result.order)) actualPlace++;
    if (isWinner({ type: 'EXACTA', first: favourite + 1, second: next + 1 }, race.result.order)) actualExacta++;
  }
  const n = races.length;
  assert.ok(Math.abs(expected - actual) / n < 0.015, `win ${expected / n} vs ${actual / n}`);
  assert.ok(Math.abs(place - actualPlace) / n < 0.015, `place ${place / n} vs ${actualPlace / n}`);
  assert.ok(Math.abs(exacta - actualExacta) / n < 0.01, `exacta ${exacta / n} vs ${actualExacta / n}`);
  assert.ok(Math.abs(quinella - actualQuinella) / n < 0.01, `quinella ${quinella / n} vs ${actualQuinella / n}`);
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
    [{ type: 'QUINELLA', first: 2, second: 4 }, true],
    [{ type: 'QUINELLA', first: 4, second: 6 }, false],
    [{ type: 'QUINELLA', first: 2, second: 6 }, false],
  ];
  for (const [selection, won] of cases) assert.equal(isWinner(selection, order), won);
  for (const order of [[2, 4, 6, 1, 3, 5], [4, 2, 6, 1, 3, 5]]) {
    assert.ok(isWinner({ type: 'QUINELLA', first: 2, second: 4 }, order));
  }
  assert.equal(payout(1000, 455), 4550);
  assert.equal(payout(333, 115), 382);
});

test('invalid selections have no odds', () => {
  const bad: Selection[] = [
    { type: 'WIN', first: 7, second: null },
    { type: 'WIN', first: 1, second: 2 },
    { type: 'EXACTA', first: 3, second: 3 },
    { type: 'EXACTA', first: 3, second: null },
    { type: 'QUINELLA', first: 3, second: 3 },
    { type: 'QUINELLA', first: 4, second: 2 },
    { type: 'QUINELLA', first: 2, second: null },
  ];
  for (const s of bad) assert.equal(oddsFor(races[0], s), null);
});

test('the most a ticket can win counts only bets that can win together', () => {
  const bet = (type: Selection['type'], traps: number[], stake: number, odds: number) => ({ type, first: traps[0], second: traps[1] ?? null, stake, odds });
  assert.equal(mostPaid([bet('WIN', [3], 1000, 945)]), 9450);
  // Only one dog can win the race.
  assert.equal(mostPaid([bet('WIN', [1], 1000, 300), bet('WIN', [2], 1000, 500)]), 5000);
  // Trap 1 first and trap 2 second wins all four.
  assert.equal(
    mostPaid([bet('WIN', [1], 1000, 300), bet('PLACE', [1], 1000, 150), bet('QUINELLA', [1, 2], 1000, 800), bet('EXACTA', [1, 2], 1000, 1500)]),
    3000 + 1500 + 8000 + 15000,
  );
  assert.equal(mostPaid([bet('EXACTA', [1, 2], 1000, 1500), bet('EXACTA', [2, 1], 1000, 1600)]), 16000);
});
