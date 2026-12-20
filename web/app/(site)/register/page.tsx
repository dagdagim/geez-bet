import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthForm } from '@/components/AuthForm';
import { getDb } from '@/lib/db';
import { credits } from '@/lib/format';
import { getHouse } from '@/lib/house';
import { currentUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Create an account' };

export default async function RegisterPage() {
  if (await currentUser()) redirect('/');
  const { registration, startBalance } = await getHouse(await getDb());
  if (!registration) {
    return (
      <section className="panel auth">
        <h1>New accounts are closed</h1>
        <p>We aren’t taking new players at the moment. If you have an account, you can still <Link href="/login">sign in</Link>.</p>
      </section>
    );
  }
  return <AuthForm mode="register" credits={startBalance > 0 ? credits(startBalance) : undefined} />;
}
