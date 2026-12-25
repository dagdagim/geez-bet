// Odds that move with the money, as bookmakers do. Results never change: they stay as random as ever. Only the odds
// offered to new bets go down, and they show on the racecard and the ticket before the bet is placed. A ticket already
// sold keeps the odds printed on it, because a bet is paid at the odds kept with it.
//
// Two rules, both set by the admin:
// - A runner or a Spin number on which the house would lose a lot, after all the stakes on the race or spin, has its
//   odds cut for everyone. The cut grows with the loss.
// - A shop that has lost a lot today has the odds of its own new bets cut.
// A cut takes a share off what a bet wins on top of its stake, so odds never go below 1.01.
import type { Queries } from './db.ts';
import { startOfDay } from './format.ts';
import type { Race } from './racing.ts';
import { firstThrees } from './sports.ts';

/** Money in whole cents, cuts in percent. */
export type OddsRules = {
  on: boolean;
  /** A runner's or number's odds start to go down once the house would lose more than this on it. */
  runnerLoss: number;
  /** The most they go down, reached when the house would lose three times runnerLoss. */
  runnerCut: number;
  /** A shop's odds go down once its customers have won more than this today, above what they staked. */
  shopLoss: number;
  shopCut: number;
};
export const DEFAULT_ODDS_RULES: OddsRules = { on: true, runnerLoss: 500_000, runnerCut: 50, shopLoss: 1_000_000, shopCut: 20 };

export async function getOddsRules(db: Queries): Promise<OddsRules> {
  const row = await db.get("SELECT value FROM settings WHERE key = 'odds'");
  return { ...DEFAULT_ODDS_RULES, ...(row ? JSON.parse(String(row.value)) : {}) };
}

export async function saveOddsRules(db: Queries, rules: OddsRules) {
  await db.run("INSERT INTO settings VALUES ('odds', $1) ON CONFLICT (key) DO UPDATE SET value = $1", JSON.stringify(rules));
}

// ------------------------------------------------------------------ the sums, with no database

/** How much a runner's or number's odds go down, in percent, when the house would lose `loss` on it. */
export function runnerCut(loss: number, rules: OddsRules) {
  if (!rules.on || rules.runnerLoss <= 0 || loss <= rules.runnerLoss) return 0;
  return Math.min(rules.runnerCut, (rules.runnerCut * (loss - rules.runnerLoss)) / (2 * rules.runnerLoss));
}

/** The same for a shop whose takings today are `net`: what it took in stakes less what it paid out. */
export function shopCut(net: number, rules: OddsRules) {
  return rules.on && rules.shopLoss > 0 && -net > rules.shopLoss ? rules.shopCut : 0;
}

/** Two cuts one after the other. */
export const both = (a: number, b: number) => 100 - ((100 - a) * (100 - b)) / 100;

/** Odds in hundredths after a cut: never higher than they were, and never below 1.01 if they were above it. */
export function lowered(odds: number, cut: number) {
  if (cut <= 0 || odds <= 101) return odds;
  return Math.min(odds, Math.max(101, 100 + Math.floor(((odds - 100) * (100 - cut)) / 100)));
}

type Placed = { type: string; first: number | null; second: number | null; stake: number; odds: number };

/** The runners whose win makes a bet pay. A place or show bet is counted as if only first paid. */
const winsWith = (bet: { type: string; first: number | null; second: number | null }) =>
  bet.type === 'QUINELLA' ? [bet.first!, bet.second!] : [bet.first!];

/** What the house would lose, after every stake on the race, if each runner won. By trap. */
export function raceLosses(traps: number[], bets: Placed[]) {
  const staked = bets.reduce((sum, bet) => sum + bet.stake, 0);
  return new Map(traps.map((trap) => [
    trap,
    bets.filter((bet) => winsWith(bet).includes(trap)).reduce((sum, bet) => sum + (bet.stake * bet.odds) / 100, 0) - staked,
  ]));
}

/** What the house would lose, after every stake on the spin, if the ball stopped on each number. */
export function spinLosses(bets: { picks: number[]; stake: number; odds: number }[]) {
  const staked = bets.reduce((sum, bet) => sum + bet.stake, 0);
  return Array.from({ length: 37 }, (_, n) =>
    bets.filter((bet) => bet.picks.includes(n)).reduce((sum, bet) => sum + (bet.stake * bet.odds) / 100, 0) - staked);
}

/** The race with lower odds where `cut` says, for the runners whose win would make each bet pay. */
export function cutRace<R extends Pick<Race, 'runners' | 'quinella' | 'exacta' | 'trifecta'>>(
  race: R, cut: (traps: number[]) => number,
): R {
  const field = race.runners.length;
  return {
    ...race,
    runners: race.runners.map((runner) => {
      const c = cut([runner.trap]);
      return {
        ...runner, win: lowered(runner.win, c), place: lowered(runner.place, c),
        ...(runner.show !== undefined && { show: lowered(runner.show, c) }),
      };
    }),
    quinella: race.quinella.map((p) => ({ ...p, odds: lowered(p.odds, cut([p.first, p.second])) })),
    exacta: race.exacta.map((p) => ({ ...p, odds: lowered(p.odds, cut([p.first])) })),
    ...(race.trifecta && { trifecta: race.trifecta.map((odds, i) => lowered(odds, cut([firstThrees(field)[i][0]]))) }),
  };
}

// ------------------------------------------------------------------ from the database

/** What a shop took in stakes today less what it paid out. Open bets count as stakes only; void ones not at all. */
export async function shopNet(db: Queries, shopId: number, now: number) {
  const row = await db.get(
    `SELECT coalesce(sum(stake), 0) - coalesce(sum(paid), 0) AS net FROM bets
     WHERE user_id = $1 AND placed_at >= $2 AND status <> 'VOID'`,
    shopId, startOfDay(now),
  );
  return Number(row!.net);
}

/** The cut for a shop: 0 for nobody, such as someone only looking. */
async function cutOfShop(db: Queries, rules: OddsRules, shopId: number | null, now: number) {
  return shopId === null ? 0 : shopCut(await shopNet(db, shopId, now), rules);
}

/** The race as it is offered now to this shop, with the odds of new bets lowered where the rules say. */
export async function offerRace<R extends Pick<Race, 'id' | 'runners' | 'quinella' | 'exacta' | 'trifecta'>>(
  db: Queries, race: R, shopId: number | null, now: number,
): Promise<R> {
  const rules = await getOddsRules(db);
  if (!rules.on) return race;
  const bets = (await db.all(
    "SELECT type, first, second, stake, odds FROM bets WHERE race_id = $1 AND status = 'OPEN'", race.id,
  )).map((row) => ({
    type: String(row.type), first: Number(row.first), second: row.second === null ? null : Number(row.second),
    stake: Number(row.stake), odds: Number(row.odds),
  }));
  const losses = raceLosses(race.runners.map((r) => r.trap), bets);
  const shop = await cutOfShop(db, rules, shopId, now);
  if (shop === 0 && ![...losses.values()].some((loss) => runnerCut(loss, rules) > 0)) return race;
  return cutRace(race, (traps) => both(Math.max(...traps.map((t) => runnerCut(losses.get(t) ?? 0, rules))), shop));
}

/** How much each Spin bet's odds go down for this shop now: for a bet on several numbers, by the worst of them. */
export async function spinCuts(db: Queries, spinId: number, shopId: number | null, now: number) {
  const rules = await getOddsRules(db);
  if (!rules.on) return () => 0;
  const bets = (await db.all("SELECT picks, stake, odds FROM bets WHERE draw_id = $1 AND status = 'OPEN'", spinId))
    .map((row) => ({ picks: (row.picks as unknown[]).map(Number), stake: Number(row.stake), odds: Number(row.odds) }));
  const cuts = spinLosses(bets).map((loss) => runnerCut(loss, rules));
  const shop = await cutOfShop(db, rules, shopId, now);
  return (picks: number[]) => both(Math.max(...picks.map((n) => cuts[n] ?? 0)), shop);
}

