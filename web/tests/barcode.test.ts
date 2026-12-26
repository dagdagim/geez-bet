import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readBarcodes } from 'zxing-wasm/reader';
import { createUser } from '../lib/accounts.ts';
import { barcode } from '../lib/barcode.ts';
import { MODULE, PRINTABLE, QUIET_ZONE, slipWidth } from '../lib/paper-width.ts';
import { scheduleOf } from '../lib/schedule.ts';
import { isTicketCode } from '../lib/ticket-code.ts';
import { findTicket, sellTicket } from '../lib/tickets.ts';
import { testDatabase } from './helpers.ts';

/** Ticket printers put 8 dots in a millimetre (203 dpi). */
const DOTS_PER_MM = 8;

/**
 * Prints a barcode the way a thermal printer does: in whole dots, with each bar edge on the nearest dot. `offset` is
 * where the first bar falls between two dots, and `thin` takes dots off every bar, as a light print does.
 */
function print(code: string, dots: number, { offset = 0, thin = 0 } = {}) {
  const { bars, width } = barcode(code);
  const across = Math.ceil((width + 2 * QUIET_ZONE) * dots) + 2;
  const row = new Uint8Array(across).fill(255);
  for (const [at, wide] of bars) {
    const from = Math.round(offset + (QUIET_ZONE + at) * dots);
    const to = Math.max(from + 1, Math.round(offset + (QUIET_ZONE + at + wide) * dots) - thin);
    row.fill(0, from, to);
  }
  const height = 24;
  const data = new Uint8ClampedArray(across * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < across; x++) data.set([row[x], row[x], row[x], 255], (y * across + x) * 4);
  }
  return { data, width: across, height, colorSpace: 'srgb' as const };
}

/** What an ordinary scanner reads: the ticket number, or null. */
async function scan(picture: ReturnType<typeof print>) {
  const found = await readBarcodes(picture, { formats: ['Code128'], tryHarder: true });
  return found.find((barcode) => barcode.isValid)?.text ?? null;
}

const pairs = (...values: number[]) => values.map((value) => String(value).padStart(2, '0')).join('');

test('every pair of digits, in every place, and every check symbol, scans as itself', async () => {
  const checks = new Set<number>();
  for (let value = 0; value < 100; value++) {
    for (let place = 0; place < 6; place++) {
      const code = pairs(...Array.from({ length: 6 }, (_, i) => (i === place ? value : (value * 7 + i * 13) % 100)));
      const values = code.match(/\d\d/g)!.map(Number);
      checks.add(values.reduce((sum, v, i) => sum + v * (i + 1), 105) % 103);
      assert.equal(await scan(print(code, 4)), code);
    }
  }
  // The check symbol can be any of 103 values: print one for each that is still missing.
  for (let check = 0; check < 103; check++) {
    if (checks.has(check)) continue;
    const a = Array.from({ length: 100 }, (_, i) => i).find((v) => (105 + v * 6) % 103 === check)!;
    const code = pairs(0, 0, 0, 0, 0, a);
    assert.equal(await scan(print(code, 4)), code);
    checks.add(check);
  }
  assert.equal(checks.size, 103);
});

test('a ticket fits what the printer prints, so its bars are whole dots and every ticket scans', async () => {
  for (const paper of [58, 80] as const) {
    // A slip as wide as the printer prints: its width plus the 1 mm sides of .paper.
    assert.equal(parseFloat(slipWidth(paper)) + 2, PRINTABLE[paper]);
    const dots = MODULE[paper] * DOTS_PER_MM;
    assert.ok(Number.isInteger(dots), `${paper} mm: a bar of ${dots} dots`);
    const { width } = barcode('000000000000');
    assert.ok((width + 2 * QUIET_ZONE) * MODULE[paper] <= parseFloat(slipWidth(paper)), `${paper} mm: the barcode and its white fit`);
    // Wherever the barcode falls on the dots, and even when the print is light, every ticket scans.
    for (let i = 0; i < 60; i++) {
      const code = String((i * 16_661_591_843 + 999_923_776_198) % 1e12).padStart(12, '0');
      for (const thin of [0, 1]) {
        assert.equal(await scan(print(code, dots, { offset: (i % 10) / 10, thin })), code, `${paper} mm, ${code}, thin ${thin}`);
      }
    }
  }
});

test('a slip shrunk to fit the printer, as it was before, loses tickets: the reason some were refused', async () => {
  // A 58 mm slip laid out on the whole paper and shrunk to the 48 mm the printer prints.
  const dots = MODULE[58] * DOTS_PER_MM * (48 / 58);
  let unread = 0;
  for (let i = 0; i < 40; i++) {
    const code = String((i * 16_661_591_843 + 999_923_776_198) % 1e12).padStart(12, '0');
    if ((await scan(print(code, dots, { offset: (i % 10) / 10, thin: 1 }))) === null) unread++;
  }
  assert.ok(unread >= 10, `only ${unread} of 40 were unreadable`);
});

test('the scanned number finds the whole ticket, with all its bets, whatever its digits', async () => {
  const db = await testDatabase();
  const race = 20_000_000;
  const now = (await scheduleOf(db, race)).opensAt + 1000;
  const shop = (await createUser(db, 'Corner_Shop', 'correct horse', now))!;
  // Like the ticket that would not scan: three quinellas, any order.
  const sold = await sellTicket(db, shop, race, [
    { type: 'QUINELLA', first: 1, second: 2, stake: 100_00 },
    { type: 'QUINELLA', first: 5, second: 6, stake: 10_00 },
    { type: 'QUINELLA', first: 2, second: 4, stake: 100_00 },
  ], now);
  // Its number from the photo. Nothing about 9999 at the front is special.
  await db.run('UPDATE tickets SET code = $1 WHERE code = $2', '999923776198', sold.code);
  const scanned = await scan(print('999923776198', MODULE[58] * DOTS_PER_MM, { thin: 1 }));
  assert.equal(scanned, '999923776198');
  assert.ok(isTicketCode(scanned!));
  const found = await findTicket(db, shop, scanned!, now);
  assert.deepEqual(found.bets.map((bet) => 'first' in bet && [bet.type, bet.first, bet.second, bet.stake]), [
    ['QUINELLA', 1, 2, 100_00], ['QUINELLA', 5, 6, 10_00], ['QUINELLA', 2, 4, 100_00],
  ]);
  assert.equal(found.staked, 210_00);
});
