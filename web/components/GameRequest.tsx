import { applyFor } from '@/app/ticket-actions';
import { ALL_GAMES, GAMES, type Game, type Rights } from '@/lib/games';
import { ActionForm } from './ActionForm';

/** For a place that can't sell this game yet: asks the admin, then says where the request stands. */
export function GameRequest({ game, rights }: { game: Game; rights: Rights }) {
  const { inText: name } = GAMES[game];
  const access = rights[game];
  // Another game the place could ask for at the same time.
  const other = ALL_GAMES.find((g) => g !== game && (rights[g] === 'NONE' || rights[g] === 'REFUSED'));
  if (access === 'ASKED') {
    return (
      <section className="panel game-request" role="status">
        <div>
          <h2>Waiting for the admin</h2>
          <p>
            You asked to sell {GAMES[game].selling}. When the admin approves your place, this page opens for tickets
            by itself. Until then you can watch.
          </p>
        </div>
      </section>
    );
  }
  return (
    <section className="panel game-request">
      <div>
        <h2>{access === 'REFUSED' ? `Your place can’t sell ${name} now` : `Start ${name} at your place`}</h2>
        <p>
          {access === 'REFUSED'
            ? 'The admin said no, or has stopped it here. You can ask again. Tickets you have already sold are still paid.'
            : 'The admin has to approve your place first. Until then you can watch.'}
        </p>
      </div>
      <ActionForm action={applyFor} button={access === 'REFUSED' ? 'Ask again' : 'Ask the admin'} className="game-ask">
        <input type="hidden" name="game" value={game} />
        {other && (
          <label className="check">
            <input type="checkbox" name="game" value={other} /> Ask for {GAMES[other].inText} too
          </label>
        )}
      </ActionForm>
    </section>
  );
}
