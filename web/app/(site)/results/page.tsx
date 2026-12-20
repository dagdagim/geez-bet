import type { Metadata } from 'next';
import { RaceResults } from '@/components/RaceResults';

export const metadata: Metadata = { title: 'Results' };

export default function ResultsPage() {
  return <RaceResults sport="dogs" />;
}
