import type { Metadata } from 'next';
import { RaceRules } from '@/components/RaceRules';

export const metadata: Metadata = { title: 'Car races' };

export default function CarRacesPage() {
  return <RaceRules sport="cars" />;
}
