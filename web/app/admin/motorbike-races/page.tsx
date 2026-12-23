import type { Metadata } from 'next';
import { RaceRules } from '@/components/RaceRules';

export const metadata: Metadata = { title: 'Motorbike races' };

export default function MotorbikeRacesPage() {
  return <RaceRules sport="motorbikes" />;
}
