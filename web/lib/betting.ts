import { getBingoRules, getBingos, type BingoDraw } from './bingo.ts';
import { bingoIdAt, bingoSchedule, FIRST_BINGO, isBingo, isCard, cardOf, lastBingo, linesDone, paysFor } from './bingo-rules.ts';
import { byTicket, logCredits } from './credit-log.ts';
import { raceSecret, type Db, type Queries } from './db.ts';
import { credits, decimal } from './format.ts';
import { getHouse } from './house.ts';
import { getDraws, getKenoRules, voidDraws, type Draw } from './keno.ts';
import { drawIdAt, drawSchedule, hitsOf, lastDrawn, MAX_PICKS, NUMBERS } from './keno-rules.ts';
import { lowered, offerRace, spinCuts } from './odds-cut.ts';
import { isWinner, oddsFor, payout } from './payout.ts';
import { createRace, quinellaPrices, type Race } from './racing.ts';
import { lastFinished, raceIdAt, rulesOf, scheduleOf } from './schedule.ts';
import { getSpinRules, getSpins, type Spin } from './spin.ts';
import { FIRST_SPIN, isSpin, isSpot, lastSpun, numbersOf, spinIdAt, spinOdds, spinSchedule, spotOf, type Spot } from './spin-rules.ts';
import { ALL_SPORTS, idsOf, numberOf, runnersOf, sportOf, SPORTS, type BetType, type Selection } from './sports.ts';
import { applyAutomaticTestPicks } from './test-mode.ts';

type AnyBet = {
  id: number;
  stake: number;
  /** For Keno, what it pays when every number comes up. */
  odds: number;
  status: 'OPEN' | 'WON' | 'LOST' | 'VOID';
  paid: number;
  placedAt: number;
};
/** `names` are those of the runners, in the order they were picked, and `numbers` the numbers they wear (see numberOf). */
export type RaceBet = AnyBet & Selection & { raceId: number; names: string[]; numbers: number[] };
export type KenoBet = AnyBet & {
  type: 'KENO';
  drawId: number;
  /** Lowest first. */
  picks: number[];
  /** The picks that came up. Null until the bet is finished. */
  hits: number[] | null;
  /** Odds in hundredths for 0 hits, 1 hit, and so on. */
  pays: number[];
};
export type SpinBet = AnyBet & {
  type: 'SPIN';
  drawId: number;
  /** What it is on, and the numbers that win it. */
  spot: Spot;
  picks: number[];
  /** Where the ball stopped. Null until the bet is finished. */
  number: number | null;
};
export type BingoBet = AnyBet & {
  type: 'BINGO';
  drawId: number;
  /** The card's number, and its 25 squares row by row with 0 for the free middle. */
  card: number;
  grid: number[];
  /** Lines completed. Null until the bet is finished. */
  lines: number | null;
  /** Odds in hundredths by lines completed. See bingoPays. */
  pays: number[];
};
export type Bet = RaceBet | KenoBet | SpinBet | BingoBet;

export class BetError extends Error {}

/** The odds went down after the ticket was shown, because of bets placed meanwhile. Nothing was sold. */
export class OddsMoved extends BetError {
  constructor(odds: number, seen: number) {
    super(`The odds went down from ${decimal(seen)} to ${decimal(odds)} because of other bets. Check the ticket and print again.`);
  }
}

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
  db: Queries, raceId: number, bets: (Selection & { stake: number; seen?: number })[], now: number, shopId: number | null = null,
) {
  const house = await getHouse(db);
  if (raceId !== (await raceIdAt(db, sportOf(raceId), now)) || now >= (await scheduleOf(db, raceId)).closesAt) {
    throw new BetError('Betting has closed for this race.');
  }
  if (!house.betting) throw new BetError('Betting is switched off at the moment.');
  if (await isVoid(db, raceId)) throw new BetError('This race is void.');
  const race = await getRace(db, raceId);
  // The odds now, which may be lower than the racecard's where much is staked. See odds-cut.ts.
  const offered = await offerRace(db, race, shopId, now);
  return {
    race,
    bets: bets.map(({ seen, ...bet }) => {
      const odds = oddsFor(offered, bet);
      if (odds === null) throw new BetError(`Pick a ${SPORTS[sportOf(raceId)].one} first.`);
      if (seen !== undefined && odds < seen) throw new OddsMoved(odds, seen);
      if (!Number.isSafeInteger(bet.stake) || bet.stake < house.minStake || bet.stake > house.maxStake) {
        throw new BetError(`Stake must be between ${credits(house.minStake)} and ${credits(house.maxStake)}.`);
      }
      return { ...bet, odds };
    }),
  };
}

export type KenoLine = { picks: number[]; stake: number };

/** The same for Keno. The picks come back lowest first. */
export async function checkKeno(db: Queries, drawId: number, lines: KenoLine[], now: number) {
  const house = await getHouse(db);
  const rules = await getKenoRules(db);
  if (drawId !== drawIdAt(now) || now >= drawSchedule(drawId).closesAt) throw new BetError('Betting has closed for this draw.');
  if (!house.betting || !rules.open) throw new BetError('Betting is switched off at the moment.');
  if ((await voidDraws(db, [drawId])).has(drawId)) throw new BetError('This draw is void.');
  const draw = (await getDraws(db, [drawId])).get(drawId)!;
  return {
    draw,
    lines: lines.map(({ picks, stake }) => {
      const good = picks.every((n) => Number.isInteger(n) && n >= 1 && n <= NUMBERS);
      if (!good || picks.length < 1 || picks.length > MAX_PICKS || new Set(picks).size < picks.length) {
        throw new BetError(`Pick 1 to ${MAX_PICKS} different numbers.`);
      }
      if (!Number.isSafeInteger(stake) || stake < house.minStake || stake > rules.maxStake) {
        throw new BetError(`Stake must be between ${credits(house.minStake)} and ${credits(rules.maxStake)}.`);
      }
      return { picks: picks.toSorted((a, b) => a - b), stake, odds: draw.pays[picks.length][picks.length] };
    }),
  };
}

export async function recordKeno(
  db: Queries, userId: number, drawId: number, ticketId: number, now: number, lines: (KenoLine & { odds: number })[],
) {
  for (const { picks, stake, odds } of lines) {
    await db.run(
      `INSERT INTO bets (user_id, draw_id, type, picks, stake, odds, placed_at, ticket_id)
       VALUES ($1, $2, 'KENO', $3, $4, $5, $6, $7)`,
      userId, drawId, picks, stake, odds, now, ticketId,
    );
  }
}

export type SpinLine = { spot: Spot; stake: number };

/** The same for Spin. */
export async function checkSpin(
  db: Queries, spinId: number, lines: (SpinLine & { seen?: number })[], now: number, shopId: number | null = null,
) {
  const house = await getHouse(db);
  const rules = await getSpinRules(db);
  if (spinId !== spinIdAt(now) || now >= spinSchedule(spinId).closesAt) throw new BetError('Betting has closed for this spin.');
  if (!house.betting || !rules.open) throw new BetError('Betting is switched off at the moment.');
  if ((await voidDraws(db, [spinId])).has(spinId)) throw new BetError('This spin is void.');
  const spin = (await getSpins(db, [spinId])).get(spinId)!;
  const cut = await spinCuts(db, spinId, shopId, now);
  return {
    spin,
    lines: lines.map(({ spot, stake, seen }) => {
      if (!isSpot(spot)) throw new BetError('Pick a number or a group of numbers.');
      if (!Number.isSafeInteger(stake) || stake < house.minStake || stake > rules.maxStake) {
        throw new BetError(`Stake must be between ${credits(house.minStake)} and ${credits(rules.maxStake)}.`);
      }
      const picks = numbersOf(spot);
      const odds = lowered(spinOdds(picks), cut(picks));
      if (seen !== undefined && odds < seen) throw new OddsMoved(odds, seen);
      return { picks, stake, odds };
    }),
  };
}

export async function recordSpin(
  db: Queries, userId: number, spinId: number, ticketId: number, now: number, lines: { picks: number[]; stake: number; odds: number }[],
) {
  for (const { picks, stake, odds } of lines) {
    await db.run(
      `INSERT INTO bets (user_id, draw_id, type, picks, stake, odds, placed_at, ticket_id)
       VALUES ($1, $2, 'SPIN', $3, $4, $5, $6, $7)`,
      userId, spinId, picks, stake, odds, now, ticketId,
    );
  }
}

export type BingoLine = { card: number; stake: number };

/** The same for Bingo. Each line is one card. */
export async function checkBingo(db: Queries, drawId: number, lines: BingoLine[], now: number) {
  const house = await getHouse(db);
  const rules = await getBingoRules(db);
  if (drawId !== bingoIdAt(now) || now >= bingoSchedule(drawId).closesAt) throw new BetError('Betting has closed for this draw.');
  if (!house.betting || !rules.open) throw new BetError('Betting is switched off at the moment.');
  if ((await voidDraws(db, [drawId])).has(drawId)) throw new BetError('This draw is void.');
  if (new Set(lines.map((line) => line.card)).size < lines.length) throw new BetError('Each card can only be on a ticket once.');
  const draw = (await getBingos(db, [drawId])).get(drawId)!;
  return {
    draw,
    lines: lines.map(({ card, stake }) => {
      if (!isCard(card)) throw new BetError('Pick a card from 1 to 1000.');
      if (!Number.isSafeInteger(stake) || stake < house.minStake || stake > rules.maxStake) {
        throw new BetError(`Stake must be between ${credits(house.minStake)} and ${credits(rules.maxStake)}.`);
      }
      return { picks: [card, ...cardOf(card)], stake, odds: draw.pays.at(-1)! };
    }),
  };
}

export async function recordBingo(
  db: Queries, userId: number, drawId: number, ticketId: number, now: number, lines: { picks: number[]; stake: number; odds: number }[],
) {
  for (const { picks, stake, odds } of lines) {
    await db.run(
      `INSERT INTO bets (user_id, draw_id, type, picks, stake, odds, placed_at, ticket_id)
       VALUES ($1, $2, 'BINGO', $3, $4, $5, $6, $7)`,
      userId, drawId, picks, stake, odds, now, ticketId,
    );
  }
}

/** Keno draws, spins and Bingo draws by their ids, each from its own kind. */
async function drawsAndSpins(db: Queries, ids: number[]) {
  return {
    draws: await getDraws(db, ids.filter((id) => !isSpin(id) && !isBingo(id))),
    spins: await getSpins(db, ids.filter(isSpin)),
    bingos: await getBingos(db, ids.filter(isBingo)),
  };
}

const bingoOdds = (draw: BingoDraw, picks: number[]) => paysFor(draw.pays, linesDone(picks.slice(1), draw.numbers).length);

const kenoOdds = (draw: Draw, picks: number[]) => draw.pays[picks.length][hitsOf(picks, draw.numbers).length];

/** Writes down bets that checkBets has allowed. Call inside a transaction that has taken the stakes. */
export async function recordBets(
  db: Queries, userId: number, raceId: number, ticketId: number, now: number, bets: (Selection & { stake: number; odds: number })[],
) {
  for (const { type, first, second, third, stake, odds } of bets) {
    await db.run(
      `INSERT INTO bets (user_id, race_id, type, first, second, third, stake, odds, placed_at, ticket_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      userId, raceId, type, first, second, third ?? null, stake, odds, now, ticketId,
    );
  }
}

const idsIn = (rows: Record<string, unknown>[], column: 'race_id' | 'draw_id') =>
  [...new Set(rows.flatMap((row) => (row[column] === null ? [] : [Number(row[column])])))];

const selectionOf = (row: Record<string, unknown>): Selection => ({
  type: row.type as BetType,
  first: Number(row.first),
  second: row.second === null ? null : Number(row.second),
  third: row.third === null ? null : Number(row.third),
});

/** Pays open bets on finished races and draws into their accounts, for one player or for everyone. Safe to repeat. */
export async function settleBets(db: Db, now: number, userId: number | null = null) {
  await applyAutomaticTestPicks(db, now);
  // For each sport, from its first race to the last one finished, as pairs of ids.
  const finished = await Promise.all(ALL_SPORTS.map(async (sport) => [idsOf(sport)[0], await lastFinished(db, sport, now)]));
  const due = (db: Queries) => db.all(
    `SELECT * FROM bets WHERE status = 'OPEN'
     AND (EXISTS (SELECT 1 FROM unnest($1::bigint[], $2::bigint[]) AS done(first, last) WHERE race_id BETWEEN first AND last)
       OR draw_id <= $3 OR draw_id BETWEEN $5 AND $6 OR draw_id BETWEEN $7 AND $8)
     AND ($4::bigint IS NULL OR user_id = $4) ORDER BY id`,
    finished.map(([first]) => first), finished.map(([, last]) => last), lastDrawn(now), userId, FIRST_SPIN, lastSpun(now),
    FIRST_BINGO, lastBingo(now),
  );
  if ((await due(db)).length === 0) return;
  await db.transaction(async (db) => {
    // Read again inside the transaction, in case another request has just paid them.
    const bets = await due(db);
    const races = await getRaces(db, idsIn(bets, 'race_id'));
    const { draws, spins, bingos } = await drawsAndSpins(db, idsIn(bets, 'draw_id'));
    /** What a bet pays, as odds in hundredths. */
    const earned = (bet: Record<string, unknown>) => {
      if (bet.type === 'BINGO') return bingoOdds(bingos.get(Number(bet.draw_id))!, bet.picks as number[]);
      if (bet.type === 'KENO') return kenoOdds(draws.get(Number(bet.draw_id))!, bet.picks as number[]);
      if (bet.type === 'SPIN') return (bet.picks as number[]).includes(spins.get(Number(bet.draw_id))!.number) ? Number(bet.odds) : 0;
      return isWinner(selectionOf(bet), races.get(Number(bet.race_id))!.result.order) ? Number(bet.odds) : 0;
    };
    const won = [];
    for (const bet of bets) {
      const odds = earned(bet);
      const paid = payout(Number(bet.stake), odds);
      await db.run('UPDATE bets SET status = $1, paid = $2 WHERE id = $3', odds > 0 ? 'WON' : 'LOST', paid, bet.id);
      if (paid > 0) await db.run('UPDATE users SET balance = balance + $1 WHERE id = $2', paid, bet.user_id);
      if (paid > 0) won.push({ user_id: Number(bet.user_id), ticket_id: bet.ticket_id === null ? null : Number(bet.ticket_id), amount: paid });
    }
    for (const line of byTicket(won)) await logCredits(db, line.userId, now, line.amount, 'WIN', line.ticketId);
  });
}

export type OpenBet = { id: number; user_id: number; ticket_id: number | null; stake: number };

export const openBets = async (db: Queries, where: 'id' | 'race_id' | 'draw_id' | 'ticket_id', value: number) =>
  await db.all(`SELECT id, user_id, ticket_id, stake FROM bets WHERE status = 'OPEN' AND ${where} = $1`, value) as OpenBet[];

/** Cancels open bets and gives the stakes back. Call inside a transaction. Returns what was refunded. */
export async function refund(db: Queries, bets: OpenBet[], now: number, why: string) {
  for (const bet of bets) {
    await db.run("UPDATE bets SET status = 'VOID', paid = stake WHERE id = $1 AND status = 'OPEN'", bet.id);
    await db.run('UPDATE users SET balance = balance + $1 WHERE id = $2', bet.stake, bet.user_id);
  }
  for (const line of byTicket(bets.map((bet) => ({ ...bet, amount: Number(bet.stake) })))) {
    await logCredits(db, line.userId, now, line.amount, 'REFUND', line.ticketId, why);
  }
  return bets.reduce((sum, bet) => sum + bet.stake, 0);
}

/** A player's latest bets on everything. */
export const listBets = async (db: Queries, userId: number) =>
  readBets(db, await db.all('SELECT * FROM bets WHERE user_id = $1 ORDER BY id DESC LIMIT 100', userId));

export const raceBets = async (db: Queries, userId: number, raceId: number) =>
  (await readBets(
    db, await db.all('SELECT * FROM bets WHERE user_id = $1 AND race_id = $2 ORDER BY id DESC', userId, raceId),
  )) as RaceBet[];

export const drawBets = async (db: Queries, userId: number, drawId: number) =>
  (await readBets(
    db, await db.all('SELECT * FROM bets WHERE user_id = $1 AND draw_id = $2 ORDER BY id DESC', userId, drawId),
  )) as KenoBet[];

export const spinBets = async (db: Queries, userId: number, spinId: number) =>
  (await readBets(
    db, await db.all('SELECT * FROM bets WHERE user_id = $1 AND draw_id = $2 ORDER BY id DESC', userId, spinId),
  )) as SpinBet[];

export const bingoBets = async (db: Queries, userId: number, drawId: number) =>
  (await readBets(
    db, await db.all('SELECT * FROM bets WHERE user_id = $1 AND draw_id = $2 ORDER BY id DESC', userId, drawId),
  )) as BingoBet[];

/** Turns rows of the bets table into bets with the runners' names, or with the numbers that came up. */
export async function readBets(db: Queries, rows: Record<string, unknown>[]): Promise<Bet[]> {
  if (rows.length === 0) return [];
  const raceIds = idsIn(rows, 'race_id');
  const races = raceIds.length > 0 ? await getRaces(db, raceIds) : new Map<number, Race>();
  const { draws, spins, bingos } = await drawsAndSpins(db, idsIn(rows, 'draw_id'));
  return rows.map((row): Bet => {
    const common = {
      id: Number(row.id),
      stake: Number(row.stake),
      odds: Number(row.odds),
      status: row.status as Bet['status'],
      paid: Number(row.paid),
      placedAt: Number(row.placed_at),
    };
    if (row.type === 'BINGO') {
      const draw = bingos.get(Number(row.draw_id))!;
      const [card, ...grid] = row.picks as number[];
      const finished = common.status === 'WON' || common.status === 'LOST';
      return {
        ...common, type: 'BINGO', drawId: draw.id, card, grid,
        lines: finished ? linesDone(grid, draw.numbers).length : null, pays: draw.pays,
      };
    }
    if (row.type === 'SPIN') {
      const spin: Spin = spins.get(Number(row.draw_id))!;
      const picks = row.picks as number[];
      const finished = common.status === 'WON' || common.status === 'LOST';
      return { ...common, type: 'SPIN', drawId: spin.id, spot: spotOf(picks)!, picks, number: finished ? spin.number : null };
    }
    if (row.type === 'KENO') {
      const draw = draws.get(Number(row.draw_id))!;
      const picks = row.picks as number[];
      const finished = common.status === 'WON' || common.status === 'LOST';
      return {
        ...common, type: 'KENO', drawId: draw.id, picks,
        hits: finished ? hitsOf(picks, draw.numbers) : null, pays: draw.pays[picks.length],
      };
    }
    const id = Number(row.race_id);
    const race = races.get(id)!;
    const selection = selectionOf(row);
    const runners = runnersOf(selection).map((n) => race.runners[n - 1]);
    return { ...common, ...selection, raceId: id, names: runners.map((r) => r.name), numbers: runners.map(numberOf) };
  });
}
