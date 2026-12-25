'use server';

import { refresh } from 'next/cache';
import { after } from 'next/server';
import type { FormState } from '@/app/actions';
import { getDb } from '@/lib/db';
import { credits, parseStake } from '@/lib/format';
import { requirePlayer } from '@/lib/session';
import { closeWithdrawal, showWithdrawal } from '@/lib/telegram';
import { birrFor, cancelWithdrawal, requestWithdrawal, WithdrawalError } from '@/lib/withdrawals';

const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();

export async function askWithdrawal(_: FormState, form: FormData): Promise<FormState> {
  const { id } = await requirePlayer();
  const amount = parseStake(text(form, 'credits').replace(/,/g, '')) ?? NaN;
  try {
    const db = await getDb();
    const withdrawal = await requestWithdrawal(db, id, { method: text(form, 'method'), account: text(form, 'account'), credits: amount }, Date.now());
    after(() => showWithdrawal(db, withdrawal)); // the player doesn't wait for Telegram
  } catch (error) {
    if (error instanceof WithdrawalError) return { error: error.message };
    throw error;
  }
  refresh();
  return {
    message: `Sent. ${credits(amount)} credits were taken from your account. The admin will send you ${credits(birrFor(amount))} birr.`,
    at: Date.now(),
  };
}

export async function takeBackWithdrawal(_: FormState, form: FormData): Promise<FormState> {
  const { id } = await requirePlayer();
  const withdrawal = Number(text(form, 'id'));
  try {
    const db = await getDb();
    await cancelWithdrawal(db, id, Number.isSafeInteger(withdrawal) ? withdrawal : 0, Date.now());
    after(() => closeWithdrawal(db, withdrawal));
  } catch (error) {
    if (error instanceof WithdrawalError) return { error: error.message };
    throw error;
  }
  refresh();
  return { message: 'Cancelled. The credits are back in your account.', at: Date.now() };
}
