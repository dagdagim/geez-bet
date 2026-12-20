import { RaceRoom } from '@/components/RaceRoom';
import { getDb } from '@/lib/db';
import { buildRoom } from '@/lib/room';
import { currentUser } from '@/lib/session';

export default async function RacePage() {
  const user = await currentUser();
  return <RaceRoom room={buildRoom(getDb(), user, Date.now())} />;
}
