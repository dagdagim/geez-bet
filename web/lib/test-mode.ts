// Test mode picks the lowest-stake outcomes only for events explicitly marked when test tickets are sold.
import { randomInt } from 'node:crypto';
import type { Db, Queries } from './db.ts';
import { act, AdminError } from './admin.ts';
import { bingoSchedule, cardOf, DRAWN as BINGO_DRAWN, isBingo } from './bingo-rules.ts';
import { drawSchedule, DRAWN as KENO_DRAWN, NUMBERS } from './keno-rules.ts';
import type { Race } from './racing.ts';
import { numberOf, raceName } from './sports.ts';
import { scheduleOf } from './schedule.ts';
import { isSpin, spinSchedule } from './spin-rules.ts';
import { testModeLock, testModeOn, testSandboxOn, type TestModeEnv } from './test-mode-state.ts';
import { listTestPicks, type Kind, type TestPick } from './test-picks.ts';

export { listTestPicks, type Kind, type TestPick, testModeLock, testModeOn, testSandboxOn };

type Admin = { id: number; name: string };

export async function setTestMode(db: Db, admin: Admin, now: number, on: boolean, env: TestModeEnv = process.env) {
  const lock = testModeLock(env);
  if (lock) throw new AdminError(lock);
  return act(db, admin, now, async (db) => {
    await db.run(
      "INSERT INTO settings VALUES ('test_mode', $1) ON CONFLICT (key) DO UPDATE SET value = $1", on ? 'on' : 'off',
    );
    return on ? 'TEST MODE: turned on.' : 'TEST MODE: turned off.';
  });
}

/** Turns the isolated sandbox switch on or off, without changing production settings. */
export async function setSandboxTestMode(db: Db, admin: Admin, now: number, on: boolean) {
  return act(db, admin, now, async (db) => {
    await db.run(
      "INSERT INTO settings VALUES ('test_mode', $1) ON CONFLICT (key) DO UPDATE SET value = $1", on ? 'on' : 'off',
    );
    return on ? 'TEST SANDBOX: turned on.' : 'TEST SANDBOX: turned off.';
  });
}

/** Picks the least-staked outcomes; ties, including zero-stake outcomes, are random. */
export function pickLeastStaked(
  outcomes: number[], stakes: Map<number, number>, count = 1, randomIndex: (max: number) => number = randomInt,
) {
  if (!Number.isInteger(count) || count < 1 || count > outcomes.length) throw new RangeError('Pick count is out of range.');
  const ranked = outcomes.map((outcome) => ({ outcome, stake: stakes.get(outcome) ?? 0 }));
  const cutoff = ranked.toSorted((a, b) => a.stake - b.stake)[count - 1].stake;
  const below = ranked.filter((item) => item.stake < cutoff).map((item) => item.outcome);
  const tied = ranked.filter((item) => item.stake === cutoff).map((item) => item.outcome);
  for (let i = tied.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [tied[i], tied[j]] = [tied[j], tied[i]];
  }
  return [...below, ...tied.slice(0, count - below.length)];
}

function addStake(stakes: Map<number, number>, outcome: number, stake: number) {
  stakes.set(outcome, (stakes.get(outcome) ?? 0) + stake);
}

function raceStakes(bets: Record<string, unknown>[]) {
  const stakes = new Map<number, number>();
  for (const bet of bets) {
    const stake = Number(bet.stake);
    const selected = new Set([bet.first, bet.second, bet.third].filter((n): n is number => typeof n === 'number').map(Number));
    for (const trap of selected) addStake(stakes, trap, stake);
  }
  return stakes;
}

function numberStakes(bets: Record<string, unknown>[], bingo: boolean) {
  const stakes = new Map<number, number>();
  for (const bet of bets) {
    const picks = bet.picks as number[];
    const numbers = bingo ? cardOf(Number(picks[0])).filter((n) => n > 0) : picks;
    for (const number of new Set(numbers)) addStake(stakes, number, Number(bet.stake));
  }
  return stakes;
}

async function savePick(db: Queries, kind: Kind, id: number, chosen: string, now: number) {
  await db.run(
    'INSERT INTO test_picks (kind, id, chosen, admin, at) VALUES ($1, $2, $3, $4, $5)',
    kind, id, chosen, 'System', now,
  );
  await db.run(
    'INSERT INTO admin_log (at, admin, action) VALUES ($1, $2, $3)',
    now, 'System', `TEST MODE: automatically picked ${chosen}.`,
  );
}

async function pickRace(db: Queries, id: number, data: Record<string, unknown>, now: number) {
  const race = data as Race;
  const bets = await db.all("SELECT first, second, third, stake FROM bets WHERE race_id = $1 AND status <> 'VOID'", id);
  const stakes = raceStakes(bets);
  const winner = pickLeastStaked(race.runners.map((runner) => runner.trap), stakes)[0];
  race.result.order = [winner, ...race.result.order.filter((trap) => trap !== winner)];
  race.test = true;
  const runner = race.runners.find((candidate) => candidate.trap === winner)!;
  const chosen = `${raceName(id)}: ${numberOf(runner)} ${runner.name} (stake ${stakes.get(winner) ?? 0})`;
  await db.run('UPDATE races SET data = $1 WHERE id = $2', JSON.stringify(race), id);
  await savePick(db, 'race', id, chosen, now);
}

async function pickDraw(db: Queries, id: number, data: Record<string, unknown>, now: number) {
  if (isSpin(id)) {
    const bets = await db.all("SELECT picks, stake FROM bets WHERE draw_id = $1 AND status <> 'VOID'", id);
    const stakes = numberStakes(bets, false);
    const number = pickLeastStaked(Array.from({ length: 37 }, (_, n) => n), stakes)[0];
    data.number = number;
    data.test = true;
    await db.run('UPDATE draws SET data = $1 WHERE id = $2', JSON.stringify(data), id);
    await savePick(db, 'draw', id, `Spin ${id}: the ball on ${number} (stake ${stakes.get(number) ?? 0})`, now);
    return;
  }

  const bingo = isBingo(id);
  const betRows = await db.all("SELECT picks, stake FROM bets WHERE draw_id = $1 AND status <> 'VOID'", id);
  const stakes = numberStakes(betRows, bingo);
  const count = bingo ? BINGO_DRAWN : KENO_DRAWN;
  const options = Array.from({ length: bingo ? 75 : NUMBERS }, (_, i) => i + 1);
  const chosen = pickLeastStaked(options, stakes, count);
  const numbers = data.numbers as number[];
  data.numbers = [...chosen, ...numbers.filter((number) => !chosen.includes(number))].slice(0, count);
  data.test = true;
  await db.run('UPDATE draws SET data = $1 WHERE id = $2', JSON.stringify(data), id);
  await savePick(
    db, 'draw', id,
    `${bingo ? `Bingo ${id}` : `Keno ${id}`}: numbers ${chosen.join(', ')}`,
    now,
  );
}

/**
 * Fixes each marked event's result immediately before it can first be shown or settled. The event marker is written with
 * the first test ticket, so ordinary shop events are never candidates, even if test mode is later switched off.
 */
export async function applyAutomaticTestPicks(db: Db, now: number, env: TestModeEnv = process.env, sandbox = false) {
  if (!sandbox && testModeLock(env)) return;
  await db.transaction(async (tx) => {
    const events = await tx.all(
      `SELECT e.kind, e.id FROM test_events e
       WHERE NOT EXISTS (SELECT 1 FROM test_picks p WHERE p.kind = e.kind AND p.id = e.id)
       ORDER BY e.at, e.kind, e.id`,
    );
    for (const event of events) {
      const kind = String(event.kind) as Kind;
      const id = Number(event.id);
      const table = kind === 'race' ? 'races' : 'draws';
      const row = await tx.get(`SELECT data, void FROM ${table} WHERE id = $1`, id);
      if (!row || row.void) continue;
      const schedule = kind === 'race'
        ? await scheduleOf(tx, id)
        : isBingo(id) ? bingoSchedule(id) : isSpin(id) ? spinSchedule(id) : drawSchedule(id);
      if (now < schedule.startsAt) continue;

      if (kind === 'race') await pickRace(tx, id, JSON.parse(String(row.data)) as Race, now);
      else await pickDraw(tx, id, JSON.parse(String(row.data)) as Record<string, unknown>, now);
    }
  });
}
