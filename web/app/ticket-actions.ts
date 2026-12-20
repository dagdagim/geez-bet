'use server';

import { refresh } from 'next/cache';
import { BetError } from '@/lib/betting';
import { getDb, type Db } from '@/lib/db';
import { BET_TYPE, parseStake } from '@/lib/format';
import type { Selection } from '@/lib/racing';
import { requirePlayer } from '@/lib/session';
import { cancelTicket, findTicket, payTicket, sellTicket, type Ticket } from '@/lib/tickets';

export type TicketReply = { ticket?: Ticket; error?: string };

async function reply(work: (db: Db, userId: number) => Promise<Ticket>): Promise<TicketReply> {
  const { id } = await requirePlayer();
  try {
    const ticket = await work(await getDb(), id);
    refresh();
    return { ticket };
  } catch (error) {
    if (error instanceof BetError) return { error: error.message };
    throw error;
  }
}

/** `lines` comes from the browser, so nothing in it is trusted. The odds are always the server's own. */
export async function sell(raceId: number, lines: (Selection & { stake: string })[]) {
  return reply((db, userId) => {
    const bets = lines.map(({ type, first, second, stake }) => {
      const cents = parseStake(String(stake));
      if (cents === null) throw new BetError('Enter each stake as a number, such as 10 or 2.50.');
      if (!Object.hasOwn(BET_TYPE, type)) throw new BetError('Pick a dog first.');
      return { type, first: Number(first), second: second === null ? null : Number(second), stake: cents };
    });
    return sellTicket(db, userId, Number(raceId), bets, Date.now());
  });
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
