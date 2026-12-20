import type { Metadata } from 'next';
import { Animals } from '@/components/Animals';

export const metadata: Metadata = { title: 'Horses' };

export default function HorsesPage() {
  return <Animals sport="horses" />;
}
