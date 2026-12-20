// Which race is on now, and by which rules. Worked out from the clock, so no background job is needed.
//
// Each row of `programmes` holds the rules from one race onwards. Changing the rules adds a row that takes
// over after the race now running, so a race never changes once players have seen it, and old races can
// always be worked out again.
import type { DatabaseSync } from 'node:sqlite';
import { DEFAULT_RULES, raceLength, scheduleFrom, type Rules, type Schedule } from './racing.ts';

type Programme = { firstId: number; startsAt: number; betting: number; results: number; paused: boolean; card: string };

const read = (row: Record<string, unknown>): Programme => ({
  firstId: Number(row.first_id),
  startsAt: Number(row.starts_at),
  betting: Number(row.betting),
  results: Number(row.results),
  paused: row.paused === 1,
  card: String(row.card),
});

const programmeOf = (db: DatabaseSync, raceId: number) =>
  read(db.prepare('SELECT * FROM programmes WHERE first_id <= ? ORDER BY first_id DESC LIMIT 1').get(raceId)!);
const programmeAt = (db: DatabaseSync, now: number) =>
  read(db.prepare('SELECT * FROM programmes WHERE starts_at <= ? ORDER BY first_id DESC LIMIT 1').get(now)!);
/** The newest rules. They may not have taken over yet. */
const latest = (db: DatabaseSync) =>
  read(db.prepare('SELECT * FROM programmes ORDER BY first_id DESC LIMIT 1').get()!);

const raceIn = (p: Programme, now: number) => p.firstId + Math.floor((now - p.startsAt) / raceLength(p));
function rulesIn({ betting, results, card }: Programme): Rules {
  const { dogs, margins } = JSON.parse(card);
  // Rules saved before a kind of bet existed have no margin for it.
  return { betting, results, dogs, margins: { ...DEFAULT_RULES.margins, ...margins } };
}

/** The race on now, or null while racing is paused. */
export function raceIdAt(db: DatabaseSync, now: number) {
  const programme = programmeAt(db, now);
  return programme.paused ? null : raceIn(programme, now);
}

/** A race that comes after a pause has no times yet: they are all Infinity. */
export function scheduleOf(db: DatabaseSync, raceId: number): Schedule {
  const programme = programmeOf(db, raceId);
  const opensAt = programme.paused ? Infinity : programme.startsAt + (raceId - programme.firstId) * raceLength(programme);
  return scheduleFrom(opensAt, programme);
}

export const rulesOf = (db: DatabaseSync, raceId: number) => rulesIn(programmeOf(db, raceId));

/** The latest race whose bets can be paid. */
export function lastFinished(db: DatabaseSync, now: number) {
  const current = raceIdAt(db, now);
  if (current === null) return programmeAt(db, now).firstId - 1;
  return now >= scheduleOf(db, current).settlesAt ? current : current - 1;
}

/** The rules for the next race, and whether there is to be one. */
export function nextRules(db: DatabaseSync) {
  const programme = latest(db);
  return { rules: rulesIn(programme), paused: programme.paused };
}

/** Changes the rules from the next race on. Call inside a transaction. */
export function changeRules(db: DatabaseSync, now: number, change: Partial<Rules> & { paused?: boolean }) {
  const last = latest(db);
  const { paused = last.paused, ...rules } = change;
  const { betting, results, ...card } = { ...rulesIn(last), ...rules };
  let { firstId, startsAt } = last;
  if (startsAt <= now && !last.paused) {
    // These rules are in use: the new ones follow the race now running.
    firstId = raceIn(last, now) + 1;
    startsAt = last.startsAt + (firstId - last.firstId) * raceLength(last);
  } else if (last.paused && !paused) {
    startsAt = Math.max(startsAt, now);
  }
  db.prepare('INSERT OR REPLACE INTO programmes VALUES (?, ?, ?, ?, ?, ?)').run(
    firstId, startsAt, betting, results, paused ? 1 : 0, JSON.stringify(card),
  );
}
