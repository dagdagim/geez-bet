import type { Metadata } from 'next';
import { PhoneScanner } from '@/components/PhoneScanner';
import { requirePlayer } from '@/lib/session';

export const metadata: Metadata = { title: 'Scan a ticket' };

export default async function ScanPage() {
  await requirePlayer();
  return (
    <section className="panel page scan-page">
      <h1>Scan a ticket</h1>
      <p>See if a ticket has won. You can check tickets sold from this account.</p>
      <PhoneScanner securePort={process.env.CAMERA_PORT} />
    </section>
  );
}
