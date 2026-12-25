'use server';

import { refresh } from 'next/cache';
import type { FormState } from '@/app/actions';
import { AdminError } from '@/lib/admin';
import { getDb } from '@/lib/db';
import { requireAdmin } from '@/lib/session';
import { markWithdrawalPaid, refuseWithdrawal } from '@/lib/withdrawals';

const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
const id = (form: FormData) => (Number.isSafeInteger(Number(text(form, 'id'))) ? Number(text(form, 'id')) : 0);

async function run(work: (admin: { id: number; name: string }) => Promise<string>): Promise<FormState> {
  const admin = await requireAdmin();
  try {
    const message = await work(admin);
    refresh();
    return { message, at: Date.now() };
  } catch (error) {
    if (error instanceof AdminError) return { error: error.message };
    throw error;
  }
}

export async function payWithdrawal(_: FormState, form: FormData) {
  return run(async (admin) => markWithdrawalPaid(await getDb(), admin, Date.now(), id(form), text(form, 'reference')));
}

export async function refuseWithdrawalRequest(_: FormState, form: FormData) {
  return run(async (admin) => refuseWithdrawal(await getDb(), admin, Date.now(), id(form), text(form, 'reason').slice(0, 200)));
}
