import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthForm } from '@/components/AuthForm';
import { CodeForm } from '@/components/CodeForm';
import { getDb } from '@/lib/db';
import { credits } from '@/lib/format';
import { getHouse } from '@/lib/house';
import { currentUser, SIGN_UP_COOKIE } from '@/lib/session';
import { readSignUp, RESEND_AFTER } from '@/lib/sign-up';
import { smsIsOn } from '@/lib/sms';

export const metadata: Metadata = { title: 'Create an account' };

export default async function RegisterPage() {
  if (await currentUser()) redirect('/');
  const { registration, startBalance } = await getHouse(await getDb());
  const token = (await cookies()).get(SIGN_UP_COOKIE)?.value;
  const signUp = token ? await readSignUp(await getDb(), token, Date.now()) : null;
  if (!registration) {
    return (
      <section className="panel auth">
        <h1>New accounts are closed</h1>
        <p>We aren’t taking new players at the moment. If you have an account, you can still <Link href="/login">sign in</Link>.</p>
      </section>
    );
  }
  if (signUp) return <CodeForm phone={signUp.phone} wait={Math.max(0, signUp.sentAt + RESEND_AFTER - Date.now())} />;
  return <AuthForm mode="register" phone={smsIsOn()} credits={startBalance > 0 ? credits(startBalance) : undefined} />;
}
