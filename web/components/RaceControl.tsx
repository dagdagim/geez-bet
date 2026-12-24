import { Fragment } from 'react';
import { cancelRace, pauseRacing } from '@/app/admin/actions';
import { raceBook } from '@/lib/admin';
import { getDb } from '@/lib/db';
import { BET_TYPE, credits, decimal } from '@/lib/format';
import { nextRules } from '@/lib/schedule';
import { numberOf, SPORTS, type Sport } from '@/lib/sports';
import { ActionForm } from './ActionForm';
import { Trap } from './Trap';

/** The race on now, what is riding on each runner, and the two big switches. */
export async function RaceControl({ sport }: { sport: Sport }) {
  const { one, One, number, race } = SPORTS[sport];
  const db = await getDb();
  const now = Date.now();
  const book = await raceBook(db, sport, now);
  const { paused } = await nextRules(db, sport);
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
        <h2>{book ? book.name : `No ${race.toLowerCase()}`}</h2>
        <span className="status">{phase()}</span>
      </div>
      {book && (
        <>
          <p className="muted">
            {book.bets} {book.bets === 1 ? 'bet' : 'bets'}, {credits(book.staked)} staked. Of that,{' '}
            {book.exotic.map(({ type, staked }) => `${credits(staked)} on ${BET_TYPE[type].toLowerCase()}`).join(', ')}.
            “Pays” is what the house hands over if those bets win.
          </p>
          <div className="scroll">
            <table className="results">
              <thead>
                <tr>
                  <th>{number === 'Trap' ? 'Trap' : 'No.'}</th><th>{One}</th>
                  {book.runners[0].bets.map(({ type }) => (
                    <Fragment key={type}>
                      <th className="num">{BET_TYPE[type]} odds</th><th className="num">Staked</th><th className="num">Pays</th>
                    </Fragment>
                  ))}
                </tr>
              </thead>
              <tbody>
                {book.runners.map((r) => (
                  <tr key={r.trap}>
                    <td><Trap n={numberOf(r)} sport={sport} small /></td>
                    <td>{r.name}</td>
                    {r.bets.map(({ type, odds, staked, pays }) => (
                      <Fragment key={type}>
                        <td className="num">{decimal(odds)}</td>
                        <td className="num">{credits(staked)}</td>
                        <td className="num">{credits(pays)}</td>
                      </Fragment>
                    ))}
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
          button={paused ? `Start ${one} racing` : 'Pause after this race'}
        >
          <input type="hidden" name="sport" value={sport} />
          <input type="hidden" name="paused" value={paused ? 'no' : 'yes'} />
        </ActionForm>
        {book && !book.void && now < book.schedule.settlesAt && (
          <ActionForm
            key={book.id} action={cancelRace} look="danger" button="Make this race void"
            confirm={`Make ${book.name.toLowerCase()} void and return all stakes? This can’t be undone.`}
          >
            <input type="hidden" name="id" value={book.id} />
          </ActionForm>
        )}
      </div>
      {paused && book && <p className="notice bad">{One} racing stops when this race is over.</p>}
    </section>
  );
}
