import type { Metadata } from 'next';
import { Animals } from '@/components/Animals';

export const metadata: Metadata = { title: 'Dogs' };

export default function DogsPage() {
  return <Animals sport="dogs" />;
}
