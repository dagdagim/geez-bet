import type { Metadata } from 'next';
import { RaceRules } from '@/components/RaceRules';

export const metadata: Metadata = { title: 'Horse races' };

export default function HorseRacesPage() {
  return <RaceRules sport="horses" />;
}
