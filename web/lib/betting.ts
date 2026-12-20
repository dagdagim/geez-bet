import { raceSecret, type Db, type Queries } from './db.ts';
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

/** Races by their ids, as they were offered. */
export async function getRaces(db: Queries, ids: number[]): Promise<Map<number, Race>> {
  const kept = new Map(
    (await db.all('SELECT id, data FROM races WHERE id = ANY($1)', ids)).map((row) => [Number(row.id), String(row.data)]),
  );
  const rules = await rulesOf(db);
  const secret = await raceSecret(db);
  return new Map(ids.map((id) => {
    const data = kept.get(id);
    if (!data) return [id, createRace(id, secret, rules(id))];
    const race: Race = JSON.parse(data);
    // Races kept before there were quinellas.
    race.quinella ??= quinellaPrices(race.runners.map((r) => r.chance), rules(id).margins.quinella);
    return [id, race];
  }));
}

export const getRace = async (db: Queries, raceId: number) => (await getRaces(db, [raceId])).get(raceId)!;

/** Which of these races an admin cancelled, with every stake returned. */
export async function voidRaces(db: Queries, ids: number[]) {
  return new Set((await db.all('SELECT id FROM races WHERE id = ANY($1) AND void', ids)).map((row) => Number(row.id)));
}
export const isVoid = async (db: Queries, raceId: number) => (await voidRaces(db, [raceId])).has(raceId);

/** Saves the race as it was offered, the first time that matters. */
export async function keepRace(db: Queries, race: Race) {
  await db.run('INSERT INTO races (id, data) VALUES ($1, $2) ON CONFLICT DO NOTHING', race.id, JSON.stringify(race));
}

/** The race and the bets with their odds, or a BetError if any of them can't be taken. */
export async function checkBets(
  db: Queries, raceId: number, bets: (Selection & { stake: number })[], now: number,
) {
  const house = await getHouse(db);
  if (raceId !== (await raceIdAt(db, now)) || now >= (await scheduleOf(db, raceId)).closesAt) {
    throw new BetError('Betting has closed for this race.');
  }
  if (!house.betting) throw new BetError('Betting is switched off at the moment.');
  if (await isVoid(db, raceId)) throw new BetError('This race is void.');
  const race = await getRace(db, raceId);
  return {
    race,
    bets: bets.map((bet) => {
      const odds = oddsFor(race, bet);
      if (odds === null) throw new BetError('Pick a dog first.');
      if (!Number.isSafeInteger(bet.stake) || bet.stake < house.minStake || bet.stake > house.maxStake) {
        throw new BetError(`Stake must be between ${credits(house.minStake)} and ${credits(house.maxStake)}.`);
      }
      return { ...bet, odds };
    }),
  };
}

/** Writes down bets that checkBets has allowed. Call inside a transaction that has taken the stakes. */
export async function recordBets(
  db: Queries, userId: number, raceId: number, ticketId: number, now: number, bets: (Selection & { stake: number; odds: number })[],
) {
  for (const { type, first, second, stake, odds } of bets) {
    await db.run(
      `INSERT INTO bets (user_id, race_id, type, first, second, stake, odds, placed_at, ticket_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      userId, raceId, type, first, second, stake, odds, now, ticketId,
    );
  }
}

/** Pays open bets on finished races into their accounts, for one player or for everyone. Safe to repeat. */
export async function settleBets(db: Db, now: number, userId: number | null = null) {
  const finished = await lastFinished(db, now);
  const due = (db: Queries) => db.all(
    "SELECT * FROM bets WHERE status = 'OPEN' AND race_id <= $1 AND ($2::bigint IS NULL OR user_id = $2) ORDER BY id",
    finished, userId,
  );
  if ((await due(db)).length === 0) return;
  await db.transaction(async (db) => {
    // Read again inside the transaction, in case another request has just paid them.
    const bets = await due(db);
    const races = await getRaces(db, [...new Set(bets.map((bet) => Number(bet.race_id)))]);
    for (const bet of bets) {
      const selection = {
        type: bet.type as BetType,
        first: Number(bet.first),
        second: bet.second === null ? null : Number(bet.second),
      };
      const won = isWinner(selection, races.get(Number(bet.race_id))!.result.order);
      const paid = won ? payout(Number(bet.stake), Number(bet.odds)) : 0;
      await db.run('UPDATE bets SET status = $1, paid = $2 WHERE id = $3', won ? 'WON' : 'LOST', paid, bet.id);
      if (paid > 0) await db.run('UPDATE users SET balance = balance + $1 WHERE id = $2', paid, bet.user_id);
    }
  });
}

export type OpenBet = { id: number; user_id: number; stake: number };

export const openBets = async (db: Queries, where: 'id' | 'race_id' | 'ticket_id', value: number) =>
  await db.all(`SELECT id, user_id, stake FROM bets WHERE status = 'OPEN' AND ${where} = $1`, value) as OpenBet[];

/** Cancels open bets and gives the stakes back. Call inside a transaction. Returns what was refunded. */
export async function refund(db: Queries, bets: OpenBet[]) {
  for (const bet of bets) {
    await db.run("UPDATE bets SET status = 'VOID', paid = stake WHERE id = $1 AND status = 'OPEN'", bet.id);
    await db.run('UPDATE users SET balance = balance + $1 WHERE id = $2', bet.stake, bet.user_id);
  }
  return bets.reduce((sum, bet) => sum + bet.stake, 0);
}

export async function listBets(db: Queries, userId: number, raceId?: number): Promise<Bet[]> {
  return await readBets(
    db,
    raceId === undefined
      ? await db.all('SELECT * FROM bets WHERE user_id = $1 ORDER BY id DESC LIMIT 100', userId)
      : await db.all('SELECT * FROM bets WHERE user_id = $1 AND race_id = $2 ORDER BY id DESC', userId, raceId),
  );
}

/** Turns rows of the bets table into bets with the dogs' names. */
export async function readBets(db: Queries, rows: Record<string, unknown>[]): Promise<Bet[]> {
  if (rows.length === 0) return [];
  const races = await getRaces(db, [...new Set(rows.map((row) => Number(row.race_id)))]);
  return rows.map((row) => {
    const id = Number(row.race_id);
    const race = races.get(id)!;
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
