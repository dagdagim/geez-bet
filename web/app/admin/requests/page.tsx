import type { Metadata } from 'next';
import Link from 'next/link';
import { decideGame } from '@/app/admin/actions';
import { ActionForm } from '@/components/ActionForm';
import { Waiting } from '@/components/Waiting';
import { getDb } from '@/lib/db';
import { localTime } from '@/lib/format';
import { allowedFor, waitingRequests } from '@/lib/game-access';
import { ALL_GAMES, GAMES, type Game } from '@/lib/games';
import { requireAdmin } from '@/lib/session';

export const metadata: Metadata = { title: 'Requests' };

type Choice = { id: number; game: Game; allowed?: boolean; button: string };
const Answer = ({ id, game, allowed, button }: Choice) => (
  <ActionForm action={decideGame} button={button} look={allowed ? 'button' : 'secondary'}>
    <input type="hidden" name="id" value={id} />
    <input type="hidden" name="game" value={game} />
    <input type="hidden" name="allowed" value={allowed ? 'yes' : 'no'} />
    <input type="hidden" name="asked" value="yes" />
  </ActionForm>
);

/** Places that want to sell horse races or Keno. Dog races need nobody's leave. */
export default async function RequestsPage() {
  await requireAdmin();
  const db = await getDb();
  const waiting = await waitingRequests(db);
  const allowed = await Promise.all(ALL_GAMES.map(async (game) => [game, await allowedFor(db, game)] as const));
  return (
    <Waiting>
      <h1>Requests</h1>
      <section className="panel">
        <h2>Places that want to start a game</h2>
        {waiting.length === 0 ? (
          <p className="muted">
            Nobody is waiting. A place can only sell horse races or Keno after you approve it here, in the Telegram group,
            or on its account page.
          </p>
        ) : (
          <ul className="requests">
            {waiting.map(({ id, name, phone, game, askedAt }) => (
              <li key={`${id}-${game}`}>
                <div>
                  <strong><Link href={`/admin/players/${id}`}>{name}</Link> wants {GAMES[game].inText}</strong>
                  <span className="sub">Asked {localTime(askedAt)}{phone && `, phone ${phone}`}</span>
                </div>
                <div className="switches">
                  <Answer id={id} game={game} allowed button="Approve" />
                  <Answer id={id} game={game} button="Refuse" />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {allowed.map(([game, places]) => (
        <section key={game} className="panel">
          <h2>Selling {GAMES[game].inText}</h2>
          <p className="muted">
            {places.length === 0 ? 'No place yet.' : (
              <>
                {places.map(({ id, name }, i) => <span key={id}>{i > 0 && ', '}<Link href={`/admin/players/${id}`}>{name}</Link></span>)}.
                To stop one, open its account.
              </>
            )}
          </p>
        </section>
      ))}
    </Waiting>
  );
}
