import type { DatabaseSync } from 'node:sqlite';
import { raceSecret, transaction } from './db.ts';
import { credits } from './format.ts';
import { getHouse } from './house.ts';
import { isWinner, payout } from './payout.ts';
import { createRace, oddsFor, quinellaPrices, type BetType, type Race, type Selection } from './racing.ts';
import { lastFinished, raceIdAt, rulesOf, scheduleOf } from './schedule.ts';

export type Bet = Selection & {
  id: number;
  raceId: number;
  stake: number;
  odds: number;
  status: 'OPEN' | 'WON' | 'LOST' | 'VOID';
  paid: number;
  placedAt: number;
  firstName: string;
  secondName: string | null;
};

export class BetError extends Error {}

export function getRace(db: DatabaseSync, raceId: number): Race {
  const row = db.prepare('SELECT data FROM races WHERE id = ?').get(raceId);
  if (!row) return createRace(raceId, raceSecret(db), rulesOf(db, raceId));
  const race: Race = JSON.parse(String(row.data));
  // Races kept before there were quinellas.
  race.quinella ??= quinellaPrices(race.runners.map((r) => r.chance), rulesOf(db, raceId).margins.quinella);
  return race;
}

/** Cancelled by an admin, with every stake returned. */
export function isVoid(db: DatabaseSync, raceId: number) {
  return db.prepare('SELECT 1 FROM races WHERE id = ? AND void = 1').get(raceId) !== undefined;
}

/** Saves the race as it was offered, the first time that matters. */
export function keepRace(db: DatabaseSync, race: Race) {
  db.prepare('INSERT OR IGNORE INTO races (id, data) VALUES (?, ?)').run(race.id, JSON.stringify(race));
}

/** The race and the odds for a bet, or a BetError if it can't be taken. */
export function checkBet(db: DatabaseSync, raceId: number, selection: Selection, stake: number, now: number) {
  const house = getHouse(db);
  if (raceId !== raceIdAt(db, now) || now >= scheduleOf(db, raceId).closesAt) {
    throw new BetError('Betting has closed for this race.');
  }
  if (!house.betting) throw new BetError('Betting is switched off at the moment.');
  if (isVoid(db, raceId)) throw new BetError('This race is void.');
  const race = getRace(db, raceId);
  const odds = oddsFor(race, selection);
  if (odds === null) throw new BetError('Pick a dog first.');
  if (!Number.isSafeInteger(stake) || stake < house.minStake || stake > house.maxStake) {
    throw new BetError(`Stake must be between ${credits(house.minStake)} and ${credits(house.maxStake)}.`);
  }
  return { race, odds };
}

/** Writes one bet down. Call inside a transaction that has taken the stake. */
export function recordBet(
  db: DatabaseSync, userId: number, raceId: number, selection: Selection, stake: number, now: number, ticketId: number,
) {
  const { odds } = checkBet(db, raceId, selection, stake, now);
  db.prepare(
    'INSERT INTO bets (user_id, race_id, type, first, second, stake, odds, placed_at, ticket_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(userId, raceId, selection.type, selection.first, selection.second, stake, odds, now, ticketId);
}

/** Pays open bets on finished races into their accounts, for one player or for everyone. Safe to repeat. */
export function settleBets(db: DatabaseSync, now: number, userId: number | null = null) {
  const find = db.prepare("SELECT * FROM bets WHERE status = 'OPEN' AND race_id <= ? AND (? IS NULL OR user_id = ?)");
  const finished = lastFinished(db, now);
  const due = () => find.all(finished, userId, userId);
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
      if (paid > 0) db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(paid, bet.user_id);
    }
  });
}

export type OpenBet = { id: number; user_id: number; stake: number };

export const openBets = (db: DatabaseSync, where: 'id' | 'race_id' | 'ticket_id', value: number) =>
  db.prepare(`SELECT id, user_id, stake FROM bets WHERE status = 'OPEN' AND ${where} = ?`).all(value) as OpenBet[];

/** Cancels open bets and gives the stakes back. Call inside a transaction. Returns what was refunded. */
export function refund(db: DatabaseSync, bets: OpenBet[]) {
  for (const bet of bets) {
    db.prepare("UPDATE bets SET status = 'VOID', paid = stake WHERE id = ? AND status = 'OPEN'").run(bet.id);
    db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(bet.stake, bet.user_id);
  }
  return bets.reduce((sum, bet) => sum + bet.stake, 0);
}

export function listBets(db: DatabaseSync, userId: number, raceId?: number): Bet[] {
  return readBets(
    db,
    raceId === undefined
      ? db.prepare('SELECT * FROM bets WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(userId)
      : db.prepare('SELECT * FROM bets WHERE user_id = ? AND race_id = ? ORDER BY id DESC').all(userId, raceId),
  );
}

/** Turns rows of the bets table into bets with the dogs' names. */
export function readBets(db: DatabaseSync, rows: Record<string, unknown>[]): Bet[] {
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
