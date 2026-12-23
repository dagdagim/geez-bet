import type { Metadata } from 'next';
import { RacePage } from '@/components/RacePage';

export const metadata: Metadata = { title: 'Cars' };

export default function CarsPage() {
  return <RacePage sport="cars" />;
}
