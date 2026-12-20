import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { localTime, startOfDay } from '../lib/format.ts';

after(() => delete process.env.TIME_ZONE);

test('times and days follow TIME_ZONE, wherever the server is', () => {
  process.env.TIME_ZONE = 'Africa/Addis_Ababa'; // UTC+3
  const evening = Date.UTC(2026, 11, 20, 22, 30);
  assert.equal(localTime(evening), '21 Dec, 01:30');
  assert.equal(startOfDay(evening), Date.UTC(2026, 11, 20, 21));
  assert.equal(startOfDay(Date.UTC(2026, 11, 20, 21)), Date.UTC(2026, 11, 20, 21));
  assert.equal(startOfDay(Date.UTC(2026, 11, 20, 21) - 1), Date.UTC(2026, 11, 19, 21));

  process.env.TIME_ZONE = 'Europe/Paris'; // clocks went forward at 02:00 that night
  assert.equal(startOfDay(Date.UTC(2026, 2, 29, 12)), Date.UTC(2026, 2, 28, 23));

  delete process.env.TIME_ZONE;
  assert.equal(startOfDay(evening), new Date(evening).setHours(0, 0, 0, 0));
});
