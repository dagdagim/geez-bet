import type { Metadata } from 'next';
import { Desk } from '@/components/Desk';
import { SpinTable } from '@/components/SpinTable';
import { getDb } from '@/lib/db';
import { startOfDay } from '@/lib/format';
import { rightsOf } from '@/lib/game-access';
import { buildSpin } from '@/lib/room';
import { currentUser } from '@/lib/session';
import { listTickets, tillOf } from '@/lib/tickets';

export const metadata: Metadata = { title: 'Spin' };

export default async function SpinPage() {
  const user = await currentUser();
  const player = user?.role === 'player' ? user : null;
  const db = await getDb();
  const now = Date.now();
  const room = await buildSpin(db, player, now);
  if (!player) return <SpinTable room={room} signedIn={user !== null} />;
  const recent = await listTickets(db, now, player.id, 20);
  const rights = await rightsOf(db, player.id);
  return <Desk game={{ spin: room }} rights={rights} now={now} recent={recent} till={await tillOf(db, player.id, startOfDay(now))} />;
}
