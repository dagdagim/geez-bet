import { decimal } from '@/lib/format';
import type { Room } from '@/lib/room';
import { numbersTo, SPORTS } from '@/lib/sports';
import { oddsOf } from './Racecard';
import { Trap } from './Trap';

/** Odds for every pair of runners, for customers to read from a screen on the wall. */
export function PairOdds({ room }: { room: Room }) {
  const { sport } = room;
  const { many, bets } = SPORTS[sport];
  const numbers = numbersTo(room.runners.length);
  return (
    <div className="pair-odds">
      {(['QUINELLA', 'EXACTA'] as const).map((type) => (
        <section key={type} className="panel">
          <h2>{type === 'QUINELLA' ? 'Quinella' : 'Exacta'}</h2>
          <p className="muted">
            First two {many}, {type === 'QUINELLA' ? 'in any order.' : 'in order. The winner is on the left.'}
          </p>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <td />
                  {numbers.map((trap) => <th key={trap} scope="col"><Trap n={trap} sport={sport} small /></th>)}
                </tr>
              </thead>
              <tbody>
                {numbers.map((first) => (
                  <tr key={first}>
                    <th scope="row"><Trap n={first} sport={sport} small /></th>
                    {numbers.map((second) => (
                      <td key={second}>
                        {first !== second && decimal(oddsOf(room, type === 'EXACTA'
                          ? { type, first, second }
                          : { type, first: Math.min(first, second), second: Math.max(first, second) }))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      {bets.includes('TRIFECTA') && (
        <p className="muted">Trifecta: the first three {many}, in order. Ask at the counter for the odds.</p>
      )}
    </div>
  );
}
