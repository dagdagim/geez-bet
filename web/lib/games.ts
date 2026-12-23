// The games a place has to ask the admin for. Dog races are open to every place. No database, so the browser can use it.

export type Game = 'horses' | 'keno' | 'spin' | 'bingo' | 'motorbikes' | 'cars';
/** Where a place stands with one game. */
export type Access = 'NONE' | 'ASKED' | 'ALLOWED' | 'REFUSED';
/** Where a place stands with each game. */
export type Rights = Record<Game, Access>;

/** `inText` is the name in the middle of a sentence. */
export const GAMES: Record<Game, { name: string; inText: string; page: string; selling: string }> = {
  horses: { name: 'Horse racing', inText: 'horse racing', page: '/horses', selling: 'tickets for horse races' },
  keno: { name: 'Keno', inText: 'Keno', page: '/keno', selling: 'Keno tickets' },
  spin: { name: 'Spin', inText: 'Spin', page: '/spin', selling: 'tickets for the Spin wheel' },
  bingo: { name: 'Bingo', inText: 'Bingo', page: '/bingo', selling: 'Bingo cards' },
  motorbikes: { name: 'Motorbike racing', inText: 'motorbike racing', page: '/motorbikes', selling: 'tickets for motorbike races' },
  cars: { name: 'Car racing', inText: 'car racing', page: '/cars', selling: 'tickets for car races' },
};
export const ALL_GAMES = Object.keys(GAMES) as Game[];
export const isGame = (game: unknown): game is Game => typeof game === 'string' && Object.hasOwn(GAMES, game);
