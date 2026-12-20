import { decimal } from '@/lib/format';
import type { Room } from '@/lib/room';
import { oddsOf } from './Racecard';
import { Trap } from './Trap';

const TRAPS = [1, 2, 3, 4, 5, 6];

/** Odds for every pair of dogs, for customers to read from a screen on the wall. */
export function PairOdds({ room }: { room: Room }) {
  return (
    <div className="pair-odds">
      {(['QUINELLA', 'EXACTA'] as const).map((type) => (
        <section key={type} className="panel">
          <h2>{type === 'QUINELLA' ? 'Quinella' : 'Exacta'}</h2>
          <p className="muted">
            {type === 'QUINELLA' ? 'First two dogs, in any order.' : 'First two dogs, in order. The winner is on the left.'}
          </p>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <td />
                  {TRAPS.map((trap) => <th key={trap} scope="col"><Trap n={trap} small /></th>)}
                </tr>
              </thead>
              <tbody>
                {TRAPS.map((first) => (
                  <tr key={first}>
                    <th scope="row"><Trap n={first} small /></th>
                    {TRAPS.map((second) => (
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
    </div>
  );
}
