import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthForm } from '@/components/AuthForm';
import { currentUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Create an account' };

export default async function RegisterPage() {
  if (await currentUser()) redirect('/');
  return <AuthForm mode="register" />;
}
