// Which race is on now, and by which rules. Worked out from the clock, so no background job is needed.
//
// Each row of `programmes` holds the rules from one race onwards. Changing the rules adds a row that takes
// over after the race now running, so a race never changes once players have seen it, and old races can
// always be worked out again. Each sport has its own rows, told apart by the race's number.
import type { Queries } from './db.ts';
import { DEFAULT_RULES, raceLength, scheduleFrom, type Rules, type Schedule } from './racing.ts';
import { idsOf, sportOf, type Sport } from './sports.ts';

type Programme = { firstId: number; startsAt: number; betting: number; results: number; paused: boolean; card: string };

/** Those of one sport, or of all, newest first. There is one for each time the rules were changed. */
async function programmes(db: Queries, sport?: Sport): Promise<Programme[]> {
  const [from, to] = sport ? idsOf(sport) : [0, Number.MAX_SAFE_INTEGER];
  const rows = await db.all('SELECT * FROM programmes WHERE first_id BETWEEN $1 AND $2 ORDER BY first_id DESC', from, to);
  return rows.map((row) => ({
    firstId: Number(row.first_id),
    startsAt: Number(row.starts_at),
    betting: Number(row.betting),
    results: Number(row.results),
    paused: Boolean(row.paused),
    card: String(row.card),
  }));
}
const programmeOf = (all: Programme[], raceId: number) => all.find((p) => p.firstId <= raceId)!;
const programmeAt = (all: Programme[], now: number) => all.find((p) => p.startsAt <= now)!;

const lengthOf = (p: Programme) => raceLength(sportOf(p.firstId), p);
const raceIn = (p: Programme, now: number) => p.firstId + Math.floor((now - p.startsAt) / lengthOf(p));
function rulesIn({ firstId, betting, results, card }: Programme): Rules {
  const sport = sportOf(firstId);
  // Rules saved before there were horses call the animals dogs, and those saved before the field was in them ran 8 horses.
  const { dogs, animals = dogs, margins, field = sport === 'horses' ? 8 : 6, pool, pace } = JSON.parse(card);
  // Rules saved before a kind of bet existed have no margin for it.
  return {
    betting, results, animals, field, ...(pool && { pool }), ...(pace && { pace }),
    margins: { ...DEFAULT_RULES[sport].margins, ...margins },
  };
}
function scheduleIn(all: Programme[], raceId: number): Schedule {
  const programme = programmeOf(all, raceId);
  const opensAt = programme.paused ? Infinity : programme.startsAt + (raceId - programme.firstId) * lengthOf(programme);
  return scheduleFrom(sportOf(raceId), opensAt, programme);
}
function raceAt(all: Programme[], now: number) {
  const programme = programmeAt(all, now);
  return programme.paused ? null : raceIn(programme, now);
}

/** The race on now, or null while racing is paused. */
export const raceIdAt = async (db: Queries, sport: Sport, now: number) => raceAt(await programmes(db, sport), now);

/** When a race happens. A race that comes after a pause has no times yet: they are all Infinity. */
export const scheduleOf = async (db: Queries, raceId: number) => scheduleIn(await programmes(db), raceId);

/** The same for many races at once. */
export async function schedulesOf(db: Queries) {
  const all = await programmes(db);
  return (raceId: number) => scheduleIn(all, raceId);
}

/** The rules of any race. */
export async function rulesOf(db: Queries) {
  const all = await programmes(db);
  return (raceId: number) => rulesIn(programmeOf(all, raceId));
}

/** The latest race whose bets can be paid. */
export async function lastFinished(db: Queries, sport: Sport, now: number) {
  const all = await programmes(db, sport);
  const current = raceAt(all, now);
  if (current === null) return programmeAt(all, now).firstId - 1;
  return now >= scheduleIn(all, current).settlesAt ? current : current - 1;
}

/** The rules for the next race, and whether there is to be one. */
export async function nextRules(db: Queries, sport: Sport) {
  const [newest] = await programmes(db, sport); // it may not have taken over yet
  return { rules: rulesIn(newest), paused: newest.paused };
}

/** Changes the rules from the next race on. Call inside a transaction. */
export async function changeRules(db: Queries, sport: Sport, now: number, change: Partial<Rules> & { paused?: boolean }) {
  const [last] = await programmes(db, sport);
  const { paused = last.paused, ...rules } = change;
  const { betting, results, ...card } = { ...rulesIn(last), ...rules };
  let { firstId, startsAt } = last;
  if (startsAt <= now && !last.paused) {
    // These rules are in use: the new ones follow the race now running.
    firstId = raceIn(last, now) + 1;
    startsAt = last.startsAt + (firstId - last.firstId) * lengthOf(last);
  } else if (last.paused && !paused) {
    startsAt = Math.max(startsAt, now);
  }
  await db.run(
    `INSERT INTO programmes VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (first_id) DO UPDATE SET
       starts_at = excluded.starts_at, betting = excluded.betting, results = excluded.results,
       paused = excluded.paused, card = excluded.card`,
    firstId, startsAt, betting, results, paused, JSON.stringify(card),
  );
}
