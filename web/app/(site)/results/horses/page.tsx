import type { Metadata } from 'next';
import { RaceResults } from '@/components/RaceResults';

export const metadata: Metadata = { title: 'Horse results' };

export default function HorseResultsPage() {
  return <RaceResults sport="horses" />;
}
