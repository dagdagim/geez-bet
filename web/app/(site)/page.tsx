import { Desk } from '@/components/Desk';
import { RaceRoom } from '@/components/RaceRoom';
import { Waiting } from '@/components/Waiting';
import { getDb } from '@/lib/db';
import { startOfDay } from '@/lib/format';
import { buildRoom } from '@/lib/room';
import { currentUser } from '@/lib/session';
import { listTickets, tillOf } from '@/lib/tickets';

export default async function RacePage() {
  const user = await currentUser();
  const player = user?.role === 'player' ? user : null;
  const db = await getDb();
  const now = Date.now();
  const room = await buildRoom(db, player, now);
  if (player) {
    const recent = await listTickets(db, now, player.id, 20);
    return <Desk room={room} now={now} recent={recent} till={await tillOf(db, player.id, startOfDay(now))} />;
  }
  if (room) return <RaceRoom room={room} signedIn={user !== null} />;
  return (
    <Waiting>
      <section className="panel page">
        <h1>Racing is paused</h1>
        <p>The next race will show here as soon as racing starts again.</p>
      </section>
    </Waiting>
  );
}
