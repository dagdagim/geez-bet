import type { Metadata } from 'next';
import { RaceResults } from '@/components/RaceResults';

export const metadata: Metadata = { title: 'Car results' };

export default function CarResultsPage() {
  return <RaceResults sport="cars" />;
}
