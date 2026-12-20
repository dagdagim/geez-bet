'use client';

import { useState } from 'react';
import { decimal } from '@/lib/format';
import type { Selection } from '@/lib/racing';
import type { Room } from '@/lib/room';
import { Trap } from './Trap';

type Props = {
  room: Room;
  open: boolean;
  picked: Selection[];
  /** Called with a bet each time it is pressed. Without this the odds are only for reading. */
  onPick?: (bet: Selection) => void;
};

export const oddsOf = (room: Room, s: Selection) =>
  s.type === 'EXACTA' || s.type === 'QUINELLA'
    ? room[s.type === 'EXACTA' ? 'exacta' : 'quinella'].find((e) => e.first === s.first && e.second === s.second)!.odds
    : room.runners[s.first - 1][s.type === 'WIN' ? 'win' : 'place'];

export const sameBet = (a: Selection, b: Selection) =>
  a.type === b.type && a.first === b.first && a.second === b.second;

type Pair = { first: number | null; second: number | null };
type Market = 'single' | 'quinella' | 'exacta';

const MARKETS: Record<Market, { name: string; rule: string }> = {
  single: {
    name: 'Win and place', rule: 'One dog. Win: your dog finishes first. Place: your dog finishes first or second.',
  },
  quinella: { name: 'Quinella', rule: 'Two dogs. They finish first and second, in any order.' },
  exacta: { name: 'Exacta', rule: 'Two dogs. They finish first and second, in the order you pick.' },
};

/** The dogs and their odds. Give it the race id as its key, so that a half-made pair is not carried over. */
export function Racecard({ room, open, picked, onPick }: Props) {
  const [market, setMarket] = useState<Market>('single');
  const [pair, setPair] = useState<Pair>({ first: null, second: null });

  const show = (next: Market) => {
    setMarket(next);
    setPair({ first: null, second: null });
  };

  /** In a quinella it makes no difference which dog was picked first. */
  const bothOf = (a: number, b: number): Selection =>
    market === 'exacta'
      ? { type: 'EXACTA', first: a, second: b }
      : { type: 'QUINELLA', first: Math.min(a, b), second: Math.max(a, b) };

  const choosePair = (slot: 'first' | 'second', trap: number) => {
    const other = slot === 'first' ? 'second' : 'first';
    const next = { ...pair, [slot]: pair[slot] === trap ? null : trap };
    if (next[other] === trap) next[other] = null;
    const { first, second } = next;
    const whole = first !== null && second !== null;
    setPair(whole ? { first: null, second: null } : next);
    if (whole) onPick?.(bothOf(first, second));
  };

  /** One button for a quinella, as the order doesn't matter. Once a dog is picked, the others show the odds with it. */
  const pairButton = (slot: 'first' | 'second', { trap, name }: { trap: number; name: string }) => {
    const other = market === 'quinella' ? pair.first : pair[slot === 'first' ? 'second' : 'first'];
    const chosen = pair[slot] === trap;
    const bet = other === null || other === trap ? null : slot === 'first' && market === 'exacta' ? bothOf(trap, other) : bothOf(other, trap);
    const odds = bet && decimal(oddsOf(room, bet));
    const place = market === 'quinella' ? 'in the first two' : slot;
    return (
      <td className="odds-cell" key={slot}>
        <button
          type="button" className="odds" disabled={!open}
          aria-pressed={chosen || (bet !== null && picked.some((line) => sameBet(line, bet)))}
          aria-label={`${name} to finish ${place}${odds ? `, odds ${odds}` : ''}`}
          onClick={() => choosePair(market === 'quinella' && pair.first !== null && !chosen ? 'second' : slot, trap)}
        >
          {odds ?? (market === 'quinella' ? 'Pick' : slot === 'first' ? '1st' : '2nd')}
        </button>
      </td>
    );
  };

  return (
    <section className="panel" aria-labelledby="card-title">
      <div className="card-head">
        <h2 id="card-title">Racecard</h2>
        {onPick && (
          <div className="switch" role="group" aria-label="Bet type">
            {(Object.keys(MARKETS) as Market[]).map((key) => (
              <button key={key} type="button" aria-pressed={market === key} onClick={() => show(key)}>
                {MARKETS[key].name}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="muted">{MARKETS[market].rule}</p>
      <table>
        <thead>
          <tr>
            <th>Trap</th>
            <th>Dog</th>
            {{ single: ['Win', 'Place'], quinella: ['First two'], exacta: ['1st', '2nd'] }[market].map((title) => (
              <th className="odds-cell" key={title}>{title}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {room.runners.map((runner) => (
            <tr key={runner.trap}>
              <td><Trap n={runner.trap} /></td>
              <td>
                <strong className="dog-name">{runner.name}</strong>
                <span className="sub">Form {runner.form.join(' ')}</span>
              </td>
              {market === 'single'
                ? (['WIN', 'PLACE'] as const).map((type) => {
                    const bet = { type, first: runner.trap, second: null };
                    const odds = decimal(oddsOf(room, bet));
                    return (
                      <td className="odds-cell" key={type}>
                        {onPick ? (
                          <button
                            type="button" className="odds" disabled={!open}
                            aria-pressed={picked.some((other) => sameBet(other, bet))}
                            aria-label={`${runner.name} to ${type === 'WIN' ? 'win' : 'place'}, odds ${odds}`}
                            onClick={() => onPick(bet)}
                          >
                            {odds}
                          </button>
                        ) : (
                          <strong className="odds">{odds}</strong>
                        )}
                      </td>
                    );
                  })
                : (market === 'quinella' ? (['first'] as const) : (['first', 'second'] as const)).map((slot) => pairButton(slot, runner))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
