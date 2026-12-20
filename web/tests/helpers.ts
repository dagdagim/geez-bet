import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../lib/db.ts';
import { saveHouse } from '../lib/house.ts';
import type { Selection } from '../lib/racing.ts';
import { sellTicket } from '../lib/tickets.ts';

export const START_BALANCE = 100_000;

/** An empty database where new accounts get credits to play with. */
export function testDatabase() {
  const db = openDatabase(':memory:');
  saveHouse(db, { startBalance: START_BALANCE });
  return db;
}

/** Sells a ticket with one bet on it. */
export function placeBet(
  db: DatabaseSync, userId: number, raceId: number, selection: Selection, stake: number, now: number,
) {
  return sellTicket(db, userId, raceId, [{ ...selection, stake }], now);
}
