import { getDb } from '@/lib/db';
import { rightsOf } from '@/lib/game-access';
import { startOfDay } from '@/lib/format';
import { buildRoom } from '@/lib/room';
import { currentUser } from '@/lib/session';
import { SPORTS, type Sport } from '@/lib/sports';
import { listTickets, tillOf } from '@/lib/tickets';
import { Desk } from './Desk';
import { GameCards } from './GameCard';
import { RaceRoom } from './RaceRoom';
import { Waiting } from './Waiting';

/** The race on now: to sell tickets for, or only to watch. */
export async function RacePage({ sport }: { sport: Sport }) {
  const user = await currentUser();
  const player = user?.role === 'player' ? user : null;
  const db = await getDb();
  const now = Date.now();
  const room = await buildRoom(db, sport, player, now);
  if (player) {
    const recent = await listTickets(db, now, player.id, 20);
    const rights = await rightsOf(db, player.id);
    return (
      <Desk
        game={{ sport, race: room }} rights={rights} now={now} recent={recent}
        till={await tillOf(db, player.id, startOfDay(now))}
      />
    );
  }
  if (room) return <RaceRoom room={room} signedIn={user !== null} />;
  return (
    <Waiting>
      <section className="panel page">
        <h1>{SPORTS[sport].One} racing is paused</h1>
        <p>The next race will show here as soon as racing starts again.</p>
      </section>
      <GameCards here={sport} />
    </Waiting>
  );
}
