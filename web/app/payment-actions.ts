'use server';

import { refresh } from 'next/cache';
import { after } from 'next/server';
import type { FormState } from '@/app/actions';
import { getDb } from '@/lib/db';
import { DepositError, sendDeposit } from '@/lib/deposits';
import { parseStake } from '@/lib/format';
import { requirePlayer } from '@/lib/session';
import { showDeposit } from '@/lib/telegram';

export async function sendPayment(_: FormState, form: FormData): Promise<FormState> {
  const { id } = await requirePlayer();
  const text = (key: string) => String(form.get(key) ?? '');
  const file = form.get('screenshot');
  const screenshot = file instanceof File && file.size > 0 ? new Uint8Array(await file.arrayBuffer()) : null;
  const report = { account: Number(text('account') || NaN), amount: parseStake(text('amount')) ?? NaN, reference: text('reference'), screenshot };
  try {
    const db = await getDb();
    const payment = await sendDeposit(db, id, report, Date.now());
    after(() => showDeposit(db, payment)); // the player doesn't wait for Telegram
  } catch (error) {
    if (error instanceof DepositError) return { error: error.message };
    throw error;
  }
  refresh();
  return { message: 'Sent. Your credits will be added once the admin has checked the payment.', at: Date.now() };
}
