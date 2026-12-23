import type { Metadata } from 'next';
import { RaceResults } from '@/components/RaceResults';

export const metadata: Metadata = { title: 'Motorbike results' };

export default function MotorbikeResultsPage() {
  return <RaceResults sport="motorbikes" />;
}
