import type { Metadata } from 'next';
import { RaceRules } from '@/components/RaceRules';

export const metadata: Metadata = { title: 'Dog races' };

export default function DogRacesPage() {
  return <RaceRules sport="dogs" />;
}
