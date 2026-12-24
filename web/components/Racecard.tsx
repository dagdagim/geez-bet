'use client';

import { useState } from 'react';
import { age, BET_TYPE, decimal } from '@/lib/format';
import { oddsFor } from '@/lib/payout';
import type { Room } from '@/lib/room';
import { numberOf, runnersOf, SIZE, SPORTS, type BetType, type Selection } from '@/lib/sports';
import { Trap } from './Trap';

type Props = {
  room: Room;
  open: boolean;
  picked: Selection[];
  /** Called with a bet each time it is pressed. Without this the odds are only for reading. */
  onPick?: (bet: Selection) => void;
};

export const oddsOf = (room: Room, bet: Selection) => oddsFor(room, bet)!;

export const sameBet = (a: Selection, b: Selection) => a.type === b.type && runnersOf(a).join() === runnersOf(b).join();

const NTH = ['1st', '2nd', '3rd'];
const WORDS = ['first', 'second', 'third'];
/** Bets on one runner are side by side on the first tab. */
type Market = 'SINGLE' | BetType;

function nameOf(market: Market, singles: BetType[]) {
  if (market !== 'SINGLE') return BET_TYPE[market];
  const names = singles.map((type, i) => (i > 0 ? BET_TYPE[type].toLowerCase() : BET_TYPE[type]));
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

function ruleOf(market: Market, one: string, many: string, singles: BetType[]) {
  switch (market) {
    case 'QUINELLA': return `Two ${many}. They finish first and second, in any order.`;
    case 'EXACTA': return `Two ${many}. They finish first and second, in the order you pick.`;
    case 'TRIFECTA': return `Three ${many}. They finish first, second and third, in the order you pick.`;
    default: return `One ${one}. Win: it finishes first. Place: first or second.${singles.includes('SHOW') ? ' Show: first, second or third.' : ''}`;
  }
}

/** The runners and their odds. Give it the race id as its key, so that a half-made bet is not carried over. */
export function Racecard({ room, open, picked, onPick }: Props) {
  const { one, many, One, number, bets } = SPORTS[room.sport];
  const singles = bets.filter((type) => SIZE[type] === 1);
  const [market, setMarket] = useState<Market>('SINGLE');
  // For bets on several: who has been picked so far, by place. A quinella fills them from the left.
  const [chosen, setChosen] = useState<(number | null)[]>([]);
  const size = market === 'SINGLE' ? 0 : SIZE[market];
  const at = (place: number) => chosen[place] ?? null;

  const show = (next: Market) => {
    setMarket(next);
    setChosen([]);
  };
  const isPicked = (bet: Selection) => picked.some((other) => sameBet(other, bet));

  /** The whole bet, once every place is filled. In a quinella it makes no difference who was picked first. */
  const betOf = (runners: (number | null)[]): Selection | null => {
    if (market === 'SINGLE' || runners.includes(null)) return null;
    const [first, second, third] = market === 'QUINELLA' ? runners.toSorted((a, b) => a! - b!) : runners;
    return { type: market, first: first!, second, ...(size === 3 && { third }) };
  };

  /** Puts a runner in a place, and takes it out of any other. */
  const filled = (place: number, n: number) =>
    Array.from({ length: size }, (_, i) => (i === place ? n : at(i) === n ? null : at(i)));

  const choose = (place: number, n: number) => {
    const next = filled(place, n);
    if (at(place) === n) next[place] = null;
    const bet = betOf(next);
    setChosen(bet ? [] : next);
    if (bet) onPick?.(bet);
  };

  const placeButton = (column: number, { trap, name }: { trap: number; name: string }) => {
    const anyOrder = market === 'QUINELLA';
    const place = anyOrder && at(0) !== null && at(0) !== trap ? 1 : column;
    const here = at(place) === trap;
    const bet = here ? null : betOf(filled(place, trap));
    const odds = bet && decimal(oddsOf(room, bet));
    return (
      <td className="odds-cell" key={column}>
        <button
          type="button" className="odds" disabled={!open} aria-pressed={here || (bet !== null && isPicked(bet))}
          aria-label={`${name} to finish ${anyOrder ? 'in the first two' : WORDS[column]}${odds ? `, odds ${odds}` : ''}`}
          onClick={() => choose(place, trap)}
        >
          {odds ?? (anyOrder ? 'Pick' : NTH[column])}
        </button>
      </td>
    );
  };

  const columns = market === 'SINGLE' ? singles.map((type) => BET_TYPE[type])
    : market === 'QUINELLA' ? ['First two'] : NTH.slice(0, size);
  const markets: Market[] = ['SINGLE', ...bets.filter((type) => SIZE[type] > 1)];
  const soFar = chosen.filter((n) => n !== null).map((n) => room.runners[n - 1].name);

  return (
    <section className="panel" aria-labelledby="card-title">
      <div className="card-head">
        <h2 id="card-title">Racecard</h2>
        {onPick && (
          <div className="switch" role="group" aria-label="Bet type">
            {markets.map((key) => (
              <button key={key} type="button" aria-pressed={market === key} onClick={() => show(key)}>
                {nameOf(key, singles)}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="muted">
        {ruleOf(market, one, many, singles)}
        {soFar.length > 0 && ` Picked: ${soFar.join(', ')}.`}
      </p>
      <table>
        <thead>
          <tr>
            <th>{number === 'Trap' ? 'Trap' : 'No.'}</th>
            <th>{One}</th>
            {columns.map((title) => <th className="odds-cell" key={title}>{title}</th>)}
          </tr>
        </thead>
        <tbody>
          {room.runners.map((runner) => (
            <tr key={runner.trap}>
              <td><Trap n={numberOf(runner)} sport={room.sport} /></td>
              <td>
                <strong className="dog-name">{runner.name}</strong>
                <span className="sub">
                  Form {runner.form.join(' ')}
                  {runner.weight !== undefined && runner.born !== undefined && <> · {(runner.weight / 10).toFixed(1)} kg · {age(runner.born, room.startsAt)}</>}
                </span>
              </td>
              {market === 'SINGLE'
                ? singles.map((type) => {
                    const bet = { type, first: runner.trap, second: null };
                    const odds = decimal(oddsOf(room, bet));
                    return (
                      <td className="odds-cell" key={type}>
                        {onPick ? (
                          <button
                            type="button" className="odds" disabled={!open} aria-pressed={isPicked(bet)}
                            aria-label={`${runner.name} to ${BET_TYPE[type].toLowerCase()}, odds ${odds}`}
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
                : columns.map((_, column) => placeButton(column, runner))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
