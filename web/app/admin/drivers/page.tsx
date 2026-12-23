import type { Metadata } from 'next';
import { Animals } from '@/components/Animals';

export const metadata: Metadata = { title: 'Drivers' };

export default function DriversPage() {
  return <Animals sport="cars" />;
}
