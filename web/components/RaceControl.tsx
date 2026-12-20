import { cancelRace, pauseRacing } from '@/app/admin/actions';
import { raceBook } from '@/lib/admin';
import { getDb } from '@/lib/db';
import { credits, decimal } from '@/lib/format';
import { nextRules } from '@/lib/schedule';
import { ActionForm } from './ActionForm';
import { Trap } from './Trap';

/** The race on now, what is riding on each dog, and the two big switches. */
export async function RaceControl() {
  const db = await getDb();
  const now = Date.now();
  const book = await raceBook(db, now);
  const { paused } = await nextRules(db);
  const phase = () => {
    if (!book) return 'Racing is paused';
    if (book.void) return 'Void';
    if (now < book.schedule.closesAt) return 'Betting open';
    if (now < book.schedule.settlesAt) return 'Running';
    return 'Finished';
  };
  return (
    <section className="panel">
      <div className="card-head">
        <h2>{book ? `Race ${book.number}` : 'No race'}</h2>
        <span className="status">{phase()}</span>
      </div>
      {book && (
        <>
          <p className="muted">
            {book.bets} {book.bets === 1 ? 'bet' : 'bets'}, {credits(book.staked)} staked,{' '}
            {credits(book.quinella.staked)} of it on quinellas and {credits(book.exacta.staked)} on exactas. “Pays” is what the house hands over if those bets win.
          </p>
          <div className="scroll">
            <table className="results">
              <thead>
                <tr>
                  <th>Trap</th><th>Dog</th>
                  <th className="num">Win odds</th><th className="num">Staked</th><th className="num">Pays</th>
                  <th className="num">Place odds</th><th className="num">Staked</th><th className="num">Pays</th>
                </tr>
              </thead>
              <tbody>
                {book.runners.map((r) => (
                  <tr key={r.trap}>
                    <td><Trap n={r.trap} small /></td>
                    <td>{r.name}</td>
                    <td className="num">{decimal(r.winOdds)}</td>
                    <td className="num">{credits(r.win.staked)}</td>
                    <td className="num">{credits(r.win.pays)}</td>
                    <td className="num">{decimal(r.placeOdds)}</td>
                    <td className="num">{credits(r.place.staked)}</td>
                    <td className="num">{credits(r.place.pays)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <div className="switches">
        <ActionForm
          action={pauseRacing} look={paused ? 'button' : 'secondary'}
          button={paused ? 'Start racing' : 'Pause after this race'}
        >
          <input type="hidden" name="paused" value={paused ? 'no' : 'yes'} />
        </ActionForm>
        {book && !book.void && now < book.schedule.settlesAt && (
          <ActionForm
            key={book.id} action={cancelRace} look="danger" button="Make this race void"
            confirm={`Make race ${book.number} void and return all stakes? This can’t be undone.`}
          >
            <input type="hidden" name="id" value={book.id} />
          </ActionForm>
        )}
      </div>
      {paused && book && <p className="notice bad">Racing stops when this race is over.</p>}
    </section>
  );
}
