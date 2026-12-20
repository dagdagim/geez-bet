import type { DatabaseSync } from 'node:sqlite';
import { raceSecret, transaction } from './db.ts';
import {
  createRace, isWinner, oddsFor, payout, raceIdAt, scheduleOf,
  type BetType, type Race, type Selection,
} from './racing.ts';

export const START_BALANCE = 100_000;
export const MIN_STAKE = 100;
export const MAX_STAKE = 50_000;
/** Below this, with no open bets, a player can top back up to the starting balance. */
export const TOP_UP_BELOW = 1_000;

export type Bet = Selection & {
  id: number;
  raceId: number;
  stake: number;
  odds: number;
  status: 'OPEN' | 'WON' | 'LOST';
  paid: number;
  placedAt: number;
  firstName: string;
  secondName: string | null;
};

export class BetError extends Error {}

export function getRace(db: DatabaseSync, raceId: number): Race {
  const row = db.prepare('SELECT data FROM races WHERE id = ?').get(raceId);
  return row ? JSON.parse(String(row.data)) : createRace(raceId, raceSecret(db));
}

export function placeBet(
  db: DatabaseSync, userId: number, raceId: number, selection: Selection, stake: number, now: number,
) {
  if (raceId !== raceIdAt(now) || now >= scheduleOf(raceId).closesAt) {
    throw new BetError('Betting has closed for this race.');
  }
  const race = getRace(db, raceId);
  const odds = oddsFor(race, selection);
  if (odds === null) throw new BetError('Pick a dog first.');
  if (!Number.isSafeInteger(stake) || stake < MIN_STAKE || stake > MAX_STAKE) {
    throw new BetError(`Stake must be between ${MIN_STAKE / 100} and ${MAX_STAKE / 100}.`);
  }
  return transaction(db, () => {
    const taken = db
      .prepare('UPDATE users SET balance = balance - ? WHERE id = ? AND balance >= ?')
      .run(stake, userId, stake);
    if (taken.changes !== 1) throw new BetError('You don’t have enough credits for that stake.');
    db.prepare('INSERT OR IGNORE INTO races VALUES (?, ?)').run(raceId, JSON.stringify(race));
    db.prepare(
      'INSERT INTO bets (user_id, race_id, type, first, second, stake, odds, placed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(userId, raceId, selection.type, selection.first, selection.second, stake, odds, now);
    return { odds };
  });
}

/** Pays out a player's open bets on finished races. Safe to call any number of times. */
export function settleBets(db: DatabaseSync, userId: number, now: number) {
  const find = db.prepare("SELECT * FROM bets WHERE user_id = ? AND status = 'OPEN'");
  const due = () => find.all(userId).filter((b) => scheduleOf(Number(b.race_id)).settlesAt <= now);
  if (due().length === 0) return;
  transaction(db, () => {
    // Read again inside the transaction, in case another request has just paid them.
    for (const bet of due()) {
      const selection = {
        type: bet.type as BetType,
        first: Number(bet.first),
        second: bet.second === null ? null : Number(bet.second),
      };
      const won = isWinner(selection, getRace(db, Number(bet.race_id)).result.order);
      const paid = won ? payout(Number(bet.stake), Number(bet.odds)) : 0;
      db.prepare('UPDATE bets SET status = ?, paid = ? WHERE id = ?').run(won ? 'WON' : 'LOST', paid, bet.id);
      if (paid > 0) db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(paid, userId);
    }
  });
}

export function canTopUp(db: DatabaseSync, userId: number) {
  return Boolean(
    db.prepare(
      `SELECT 1 FROM users WHERE id = ? AND balance < ?
       AND NOT EXISTS (SELECT 1 FROM bets WHERE user_id = users.id AND status = 'OPEN')`,
    ).get(userId, TOP_UP_BELOW),
  );
}

export function topUp(db: DatabaseSync, userId: number) {
  transaction(db, () => {
    if (canTopUp(db, userId)) {
      db.prepare('UPDATE users SET balance = ? WHERE id = ?').run(START_BALANCE, userId);
    }
  });
}

export function listBets(db: DatabaseSync, userId: number, raceId?: number): Bet[] {
  const rows =
    raceId === undefined
      ? db.prepare('SELECT * FROM bets WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(userId)
      : db.prepare('SELECT * FROM bets WHERE user_id = ? AND race_id = ? ORDER BY id DESC').all(userId, raceId);
  const races = new Map<number, Race>();
  return rows.map((row) => {
    const id = Number(row.race_id);
    const race = races.get(id) ?? getRace(db, id);
    races.set(id, race);
    const nameOf = (trap: unknown) => race.runners[Number(trap) - 1].name;
    return {
      id: Number(row.id),
      raceId: id,
      type: row.type as BetType,
      first: Number(row.first),
      second: row.second === null ? null : Number(row.second),
      stake: Number(row.stake),
      odds: Number(row.odds),
      status: row.status as Bet['status'],
      paid: Number(row.paid),
      placedAt: Number(row.placed_at),
      firstName: nameOf(row.first),
      secondName: row.second === null ? null : nameOf(row.second),
    };
  });
}
