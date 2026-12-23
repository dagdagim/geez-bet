import type { Metadata } from 'next';
import { Animals } from '@/components/Animals';

export const metadata: Metadata = { title: 'Riders' };

export default function RidersPage() {
  return <Animals sport="motorbikes" />;
}
