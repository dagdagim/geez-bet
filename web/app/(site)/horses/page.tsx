import type { Metadata } from 'next';
import { RacePage } from '@/components/RacePage';

export const metadata: Metadata = { title: 'Horses' };

export default function HorsesPage() {
  return <RacePage sport="horses" />;
}
