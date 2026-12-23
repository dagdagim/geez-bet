// Who may sell horse races, motorbike and car races, Keno and Spin. A place asks for a game, and an admin approves or refuses it.
import { BetError } from './betting.ts';
import type { Queries } from './db.ts';
import { ALL_GAMES, GAMES, isGame, type Access, type Game, type Rights } from './games.ts';

export type GameRequest = { id: number; name: string; phone: string | null; game: Game; access: Access; askedAt: number };

const read = (row: Record<string, unknown>): GameRequest => ({
  id: Number(row.id),
  name: String(row.name),
  phone: row.phone == null ? null : String(row.phone),
  game: row.game as Game,
  access: (row.access ?? 'NONE') as Access,
  askedAt: Number(row.asked_at ?? 0),
});

/** Where one place stands with one game. Undefined if there is no such account. */
export async function requestOf(db: Queries, userId: number, game: Game) {
  const row = await db.get(
    `SELECT users.id, users.name, users.phone, $2::text AS game, game_access.access, game_access.asked_at
     FROM users LEFT JOIN game_access ON game_access.user_id = users.id AND game_access.game = $2
     WHERE users.id = $1`,
    userId, game,
  );
  return row && read(row);
}

export const accessTo = async (db: Queries, userId: number, game: Game): Promise<Access> =>
  (await requestOf(db, userId, game))?.access ?? 'NONE';

/** Where one place stands with every game. */
export async function rightsOf(db: Queries, userId: number): Promise<Rights> {
  const rows = await db.all('SELECT game, access FROM game_access WHERE user_id = $1', userId);
  return Object.fromEntries(
    ALL_GAMES.map((game) => [game, (rows.find((row) => row.game === game)?.access ?? 'NONE') as Access]),
  ) as Rights;
}

/** Asks for each game the place can't sell and isn't already waiting for. Returns the games asked for. */
export async function askFor(db: Queries, userId: number, games: unknown[], now: number) {
  const asked: Game[] = [];
  for (const game of new Set(games)) {
    if (!isGame(game)) continue;
    const count = await db.run(
      `INSERT INTO game_access (user_id, game, access, asked_at)
       SELECT id, $2, 'ASKED', $3 FROM users WHERE id = $1 AND role = 'player' AND NOT blocked
       ON CONFLICT (user_id, game) DO UPDATE SET access = 'ASKED', asked_at = excluded.asked_at
       WHERE game_access.access = 'REFUSED'`,
      userId, game, now,
    );
    if (count === 1) asked.push(game);
  }
  if (asked.length === 0) throw new BetError('You have already asked for that.');
  return asked;
}

/** Stops a ticket for a game the place has not been approved for. */
export async function mustBeAllowed(db: Queries, userId: number, game: Game) {
  if (await accessTo(db, userId, game) !== 'ALLOWED') {
    throw new BetError(`The admin has not approved your place for ${GAMES[game].inText}.`);
  }
}

const REQUESTS = `SELECT users.id, users.name, users.phone, game, access, asked_at
  FROM game_access JOIN users ON users.id = game_access.user_id`;
const WAITING = "access = 'ASKED' AND role = 'player' AND NOT blocked";

/** Requests waiting for an answer, longest first. */
export const waitingRequests = async (db: Queries) =>
  (await db.all(`${REQUESTS} WHERE ${WAITING} ORDER BY asked_at, users.id, game`)).map(read);

export const countRequests = async (db: Queries) =>
  Number((await db.get(`SELECT count(*) AS n FROM game_access JOIN users ON users.id = user_id WHERE ${WAITING}`))!.n);

/** Places that may sell a game, by name. */
export const allowedFor = async (db: Queries, game: Game) =>
  (await db.all(`${REQUESTS} WHERE game = $1 AND access = 'ALLOWED' AND role = 'player' ORDER BY lower(users.name)`, game)).map(read);
