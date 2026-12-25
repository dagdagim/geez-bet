'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { sell } from '@/app/ticket-actions';
import { BET_TYPE, credits, decimal, parseStake } from '@/lib/format';
import { mostPaid, payout } from '@/lib/payout';
import type { Room } from '@/lib/room';
import { numberOf, runnersOf, type Selection } from '@/lib/sports';
import type { Ticket } from '@/lib/tickets';
import { oddsOf } from './Racecard';
import { Trap } from './Trap';
import { STAKE, stakeKeys } from './useShortcuts';

export type Line = Selection & { stake: string };
type Props = {
  room: Room;
  open: boolean;
  lines: Line[];
  onLines: (lines: Line[]) => void;
  onRemove: (line: Line) => void;
  onSold: (ticket: Ticket) => void;
  /** The keyboard shortcuts, at the top. */
  keyboard?: React.ReactNode;
};

/** The ticket being made. Printing it sells it. */
export function TicketSlip({ room, open, lines, onLines, onRemove, onSold, keyboard }: Props) {
  const [error, setError] = useState('');
  const [busy, start] = useTransition();
  const stakes = lines.map((line) => parseStake(line.stake));
  const total = stakes.reduce<number>((sum, stake) => sum + (stake ?? 0), 0);
  const most = mostPaid(lines.map((line, i) => ({ ...line, stake: stakes[i] ?? 0, odds: oddsOf(room, line) })));

  const setStake = (at: number, stake: string) =>
    onLines(lines.map((line, i) => (i === at ? { ...line, stake } : line)));
  const print = () =>
    start(async () => {
      const { ticket, error } = await sell(room.id, lines.map((line) => ({ ...line, odds: oddsOf(room, line) })));
      setError(error ?? '');
      if (!ticket) return;
      onLines([]);
      onSold(ticket);
    });
  /** Enter in a stake box. */
  const enter = () => {
    if (busy) return;
    if (stakes.includes(null)) setError('Type a stake for every bet.');
    else print();
  };

  return (
    <section className={lines.length > 0 ? 'panel slip slip-active' : 'panel slip'} aria-labelledby="slip-title">
      <h2 id="slip-title">New ticket</h2>
      {keyboard}
      {!open ? (
        <p className="muted">No bets are being taken right now.</p>
      ) : lines.length === 0 ? (
        <p className="muted">Pick odds from the racecard. A ticket can hold up to 8 bets.</p>
      ) : (
        <>
          <ul className="slip-lines">
            {lines.map((line, i) => {
              const traps = runnersOf(line);
              const names = traps.map((trap) => room.runners[trap - 1].name);
              const label = `${BET_TYPE[line.type]} ${names.join(', ')}`;
              return (
                <li key={label}>
                  <div>
                    <strong>{BET_TYPE[line.type]}</strong> at {decimal(oddsOf(room, line))}
                    {traps.map((trap, j) => (
                      <span className="slip-dog" key={trap}><Trap n={numberOf(room.runners[trap - 1])} sport={room.sport} small /> {names[j]}</span>
                    ))}
                    <span className="slip-wins">Wins {credits(payout(stakes[i] ?? 0, oddsOf(room, line)))} birr</span>
                  </div>
                  <div>
                    <input
                      aria-label={`Stake: ${label}`} inputMode="decimal" autoComplete="off" value={line.stake}
                      aria-invalid={stakes[i] === null} onChange={(event) => setStake(i, event.target.value)}
                      {...{ [STAKE]: i === lines.length - 1 ? 'now' : '' }} onKeyDown={stakeKeys(enter)}
                    />
                    <button type="button" className="link-button" aria-label={`Remove ${label}`} onClick={() => onRemove(line)}>
                      Remove
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="stake-chips" role="group" aria-label="Stake for the last bet">
            {[10, 20, 50, 100].map((amount) => (
              <button
                key={amount} type="button" className="chip" onClick={() => setStake(lines.length - 1, String(amount))}
              >
                {amount}
              </button>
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
        <button type="button" className="button wide" disabled={busy || stakes.includes(null)} onClick={print}>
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
