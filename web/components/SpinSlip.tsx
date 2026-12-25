'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { sellSpots } from '@/app/ticket-actions';
import { credits, decimal, parseStake } from '@/lib/format';
import { payout } from '@/lib/payout';
import type { SpinRoom } from '@/lib/room';
import { mostSpin, numbersOf, spinOdds, spotName, type Spot } from '@/lib/spin-rules';
import type { Ticket } from '@/lib/tickets';
import { SpotChip } from './BetPick';
import { STAKE, stakeKeys } from './useShortcuts';

const MAX_LINES = 8; // as lib/tickets.ts allows

/** One bet on the ticket being made. The stake is as it was typed. */
export type SpinLine = { spot: Spot; stake: string };

type Props = {
  room: SpinRoom;
  open: boolean;
  lines: SpinLine[];
  onChange: (lines: SpinLine[]) => void;
  onSold: (ticket: Ticket) => void;
  /** The keyboard shortcuts, at the top. */
  keyboard?: React.ReactNode;
};

/** The ticket being made. Printing it sells it. */
export function SpinSlip({ room, open, lines, onChange, onSold, keyboard }: Props) {
  const [error, setError] = useState('');
  const [busy, start] = useTransition();
  const stakes = lines.map((line) => parseStake(line.stake));
  const total = stakes.reduce<number>((sum, stake) => sum + (stake ?? 0), 0);
  /** Lower than usual where much is staked on a number. What is shown is what is sold, or nothing is. */
  const oddsOf = (spot: Spot) => room.lowered[spot] ?? spinOdds(numbersOf(spot));
  const wins = (line: SpinLine, i: number) => payout(stakes[i] ?? 0, oddsOf(line.spot));
  const most = mostSpin(lines.map((line, i) => ({ picks: numbersOf(line.spot), top: wins(line, i) })));
  const setStake = (stake: string, where?: number) =>
    onChange(lines.map((line, i) => (where === undefined || i === where ? { ...line, stake } : line)));
  const print = () =>
    start(async () => {
      const { ticket, error } = await sellSpots(room.id, lines.map((line) => ({ ...line, odds: oddsOf(line.spot) })));
      setError(error ?? '');
      if (!ticket) return;
      onChange([]);
      onSold(ticket);
    });
  /** Enter in a stake box prints, as on the other games' tickets. */
  const enter = () => {
    if (busy) return;
    if (stakes.includes(null)) setError('Type a stake for every bet.');
    else print();
  };

  return (
    <section className="panel slip" aria-labelledby="slip-title">
      <h2 id="slip-title">New ticket</h2>
      {keyboard}
      {!open ? (
        <p className="muted">No bets are being taken right now.</p>
      ) : lines.length === 0 ? (
        <p className="muted">Press a number, a colour or a group on the table. A ticket can hold up to {MAX_LINES} bets.</p>
      ) : (
        <>
          <ul className="slip-lines">
            {lines.map((line, i) => (
              <li key={line.spot}>
                <div>
                  <SpotChip spot={line.spot} />
                  <span className="slip-wins">pays {decimal(oddsOf(line.spot))}{room.lowered[line.spot] !== undefined && ' (lowered)'}, wins {credits(wins(line, i))} birr</span>
                </div>
                <div>
                  <input
                    aria-label={`Stake on ${spotName(line.spot)}`} inputMode="decimal" autoComplete="off" value={line.stake}
                    aria-invalid={stakes[i] === null} onChange={(event) => setStake(event.target.value, i)}
                    {...{ [STAKE]: i === lines.length - 1 ? 'now' : '' }} onKeyDown={stakeKeys(enter)}
                  />
                  <button
                    type="button" className="link-button" aria-label={`Remove ${spotName(line.spot)}`}
                    onClick={() => onChange(lines.filter((_, j) => j !== i))}
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className="stake-chips" role="group" aria-label="Stake for every bet">
            {[10, 20, 50, 100].map((amount) => (
              <button key={amount} type="button" className="chip" onClick={() => setStake(String(amount))}>{amount}</button>
            ))}
          </div>
          <p className="muted">Each bet: {credits(room.stakes.min)} to {credits(room.stakes.max)}.</p>
          <p className="slip-return">Take from the customer <strong>{credits(total)} birr</strong></p>
          <p className="slip-return slip-most">
            {lines.length > 1 ? 'Most the customer can win' : 'Customer can win'} <strong>{credits(most)} birr</strong>
          </p>
        </>
      )}
      {error && <p className="notice bad" role="alert">{error}</p>}
      {open && lines.length > 0 && (
        <button type="button" className="button wide" disabled={busy || stakes.some((stake) => stake === null)} onClick={print}>
          {busy ? 'One moment…' : 'Print ticket'}
        </button>
      )}
      {room.user && room.user.balance < Math.max(total, room.stakes.min) && (
        <p className="notice bad">
          You have {credits(room.user.balance)} credits{total > 0 ? ', not enough for this ticket' : ''}.{' '}
          <Link href="/add-money">Add money</Link>
        </p>
      )}
    </section>
  );
}
