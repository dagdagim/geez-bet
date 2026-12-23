import type { Metadata } from 'next';
import { RacePage } from '@/components/RacePage';

export const metadata: Metadata = { title: 'Motorbikes' };

export default function MotorbikesPage() {
  return <RacePage sport="motorbikes" />;
}
