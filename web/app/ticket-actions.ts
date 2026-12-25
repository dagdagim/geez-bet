'use server';

import { refresh } from 'next/cache';
import { after } from 'next/server';
import type { FormState } from '@/app/actions';
import { BetError, OddsMoved } from '@/lib/betting';
import { getDb, type Db } from '@/lib/db';
import { BET_TYPE, parseStake } from '@/lib/format';
import { askFor } from '@/lib/game-access';
import { requirePlayer } from '@/lib/session';
import type { Selection } from '@/lib/sports';
import { showRequest } from '@/lib/telegram';
import { isSpot, type Spot } from '@/lib/spin-rules';
import { cancelTicket, findTicket, payTicket, sellBingo, sellKeno, sellSpin, sellTicket, type Ticket } from '@/lib/tickets';

export type TicketReply = { ticket?: Ticket; error?: string };

async function reply(work: (db: Db, userId: number) => Promise<Ticket>): Promise<TicketReply> {
  const { id } = await requirePlayer();
  try {
    const ticket = await work(await getDb(), id);
    refresh();
    return { ticket };
  } catch (error) {
    if (error instanceof OddsMoved) refresh(); // so the ticket shows the new odds at once
    if (error instanceof BetError) return { error: error.message };
    throw error;
  }
}

function readStake(stake: unknown) {
  const cents = parseStake(String(stake));
  if (cents === null) throw new BetError('Enter each stake as a number, such as 10 or 2.50.');
  return cents;
}

/** The odds the ticket showed, so a bet is never sold at lower odds than the customer saw. The odds sold are always the server's own. */
const seenOdds = (odds: unknown) => (Number.isSafeInteger(odds) && (odds as number) > 0 ? (odds as number) : undefined);

/** `lines` comes from the browser, so nothing in it is trusted. The odds are always the server's own. */
export async function sell(raceId: number, lines: (Selection & { stake: string; odds?: number })[]) {
  return reply((db, userId) => {
    const bets = lines.map(({ type, first, second, third, stake, odds }) => {
      if (!Object.hasOwn(BET_TYPE, type)) throw new BetError('Pick a bet first.');
      const other = (n: unknown) => (n == null ? null : Number(n));
      return { type, first: Number(first), second: other(second), third: other(third), stake: readStake(stake), seen: seenOdds(odds) };
    });
    return sellTicket(db, userId, Number(raceId), bets, Date.now());
  });
}

/** The same for Keno. */
export async function sellNumbers(drawId: number, lines: { picks: number[]; stake: string }[]) {
  return reply((db, userId) => {
    const bets = lines.map(({ picks, stake }) => ({ picks: [...picks].map(Number), stake: readStake(stake) }));
    return sellKeno(db, userId, Number(drawId), bets, Date.now());
  });
}

/** The same for Spin. */
export async function sellSpots(spinId: number, lines: { spot: Spot; stake: string; odds?: number }[]) {
  return reply((db, userId) => {
    const bets = lines.map(({ spot, stake, odds }) => {
      if (!isSpot(spot)) throw new BetError('Pick a number or a group of numbers.');
      return { spot, stake: readStake(stake), seen: seenOdds(odds) };
    });
    return sellSpin(db, userId, Number(spinId), bets, Date.now());
  });
}

/** The same for Bingo: each line is a card by its number. */
export async function sellCards(drawId: number, lines: { card: number; stake: string }[]) {
  return reply((db, userId) => {
    const bets = lines.map(({ card, stake }) => ({ card: Number(card), stake: readStake(stake) }));
    return sellBingo(db, userId, Number(drawId), bets, Date.now());
  });
}

/** Asks the admin for leave to sell the games ticked on the form. */
export async function applyFor(_: FormState, form: FormData): Promise<FormState> {
  const { id } = await requirePlayer();
  const db = await getDb();
  try {
    const asked = await askFor(db, id, form.getAll('game'), Date.now());
    after(async () => { // the player doesn't wait for Telegram
      for (const game of asked) await showRequest(db, id, game);
    });
  } catch (error) {
    if (!(error instanceof BetError)) throw error;
  }
  refresh(); // the page itself says where the request stands
  return {};
}

export async function check(code: string) {
  return reply((db, userId) => findTicket(db, userId, String(code), Date.now()));
}

export async function pay(code: string) {
  return reply((db, userId) => payTicket(db, userId, String(code), Date.now()));
}

export async function cancel(code: string) {
  return reply((db, userId) => cancelTicket(db, userId, String(code), Date.now()));
}
