'use server';

import { refresh } from 'next/cache';
import { BetError } from '@/lib/betting';
import { cashOut, type Cashout } from '@/lib/cashier';
import { getDb } from '@/lib/db';
import { requirePlayer } from '@/lib/session';

/** Hands the turnover over to the owner. */
export async function cashOutNow(): Promise<{ cashout?: Cashout; error?: string }> {
  const { id } = await requirePlayer();
  try {
    const cashout = await cashOut(await getDb(), id, Date.now());
    refresh();
    return { cashout };
  } catch (error) {
    if (error instanceof BetError) return { error: error.message };
    throw error;
  }
}
