'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { sellCards } from '@/app/ticket-actions';
import { mostBingo } from '@/lib/bingo-rules';
import { credits, parseStake } from '@/lib/format';
import { payout } from '@/lib/payout';
import type { BingoRoom } from '@/lib/room';
import type { Ticket } from '@/lib/tickets';
import { STAKE, stakeKeys } from './useShortcuts';

/** One card on the ticket being made. The stake is as it was typed. */
export type BingoSet = { card: number; stake: string };
export const MAX_CARDS = 8;

type Props = {
  room: BingoRoom;
  open: boolean;
  sets: BingoSet[];
  onChange: (sets: BingoSet[]) => void;
  /** Shows a card on the board again. */
  onShow: (card: number) => void;
  onSold: (ticket: Ticket) => void;
  /** The keyboard shortcuts, at the top. */
  keyboard?: React.ReactNode;
};

/** The ticket being made: the cards and their stakes. Printing it sells it. */
export function BingoSlip({ room, open, sets, onChange, onShow, onSold, keyboard }: Props) {
  const [error, setError] = useState('');
  const [busy, start] = useTransition();
  const stakes = sets.map((set) => parseStake(set.stake));
  const total = stakes.reduce<number>((sum, stake) => sum + (stake ?? 0), 0);
  const top = (i: number) => payout(stakes[i] ?? 0, room.pays.at(-1)!);
  const most = mostBingo(sets.map((_, i) => ({ top: top(i) })));

  const setStake = (stake: string, where: number) => onChange(sets.map((set, i) => (i === where ? { ...set, stake } : set)));
  const print = () =>
    start(async () => {
      const { ticket, error } = await sellCards(room.id, sets);
      setError(error ?? '');
      if (!ticket) return;
      onChange([]);
      onSold(ticket);
    });
  /** Enter in a stake box. */
  const enter = () => {
    if (busy) return;
    if (stakes.includes(null)) setError('Type a stake for every card.');
    else print();
  };
  // With several cards the keyboard types one stake for all of them.
  const every = sets.every((set) => set.stake === sets[0]?.stake) ? (sets[0]?.stake ?? '') : '';
  const setEvery = (stake: string) => onChange(sets.map((set) => ({ ...set, stake })));

  return (
    <section className="panel slip" aria-labelledby="slip-title">
      <h2 id="slip-title">New ticket</h2>
      {keyboard}
      {!open ? (
        <p className="muted">No bets are being taken right now.</p>
      ) : sets.length === 0 ? (
        <p className="muted">Pick the customer’s card by its number, or let the computer pick one, then add it.</p>
      ) : (
        <>
          <ul className="slip-lines">
            {sets.map((set, i) => (
              <li key={set.card}>
                <div>
                  <strong>Card {set.card}</strong>
                  <span className="slip-wins">Wins up to {credits(top(i))} birr</span>
                  <button type="button" className="link-button" aria-label={`Show card ${set.card}`} onClick={() => onShow(set.card)}>Show</button>
                </div>
                <div>
                  <input
                    aria-label={`Stake: card ${set.card}`} inputMode="decimal" autoComplete="off" value={set.stake}
                    aria-invalid={stakes[i] === null} onChange={(event) => setStake(event.target.value, i)}
                    {...{ [STAKE]: sets.length === 1 ? 'now' : '' }} onKeyDown={stakeKeys(enter)}
                  />
                  <button
                    type="button" className="link-button" aria-label={`Remove card ${set.card}`}
                    onClick={() => onChange(sets.filter((_, other) => other !== i))}
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {sets.length > 1 && (
            <label className="every-stake">
              Stake for every card
              <input
                inputMode="decimal" autoComplete="off" value={every} placeholder="Mixed"
                aria-invalid={every !== '' && parseStake(every) === null} onChange={(event) => setEvery(event.target.value)}
                {...{ [STAKE]: 'now' }} onKeyDown={stakeKeys(enter)}
              />
            </label>
          )}
          <div className="stake-chips" role="group" aria-label="Stake for every card">
            {[10, 20, 50, 100].map((amount) => (
              <button key={amount} type="button" className="chip" onClick={() => onChange(sets.map((set) => ({ ...set, stake: String(amount) })))}>
                {amount}
              </button>
            ))}
          </div>
          <p className="muted">Each card: {credits(room.stakes.min)} to {credits(room.stakes.max)}. Up to {MAX_CARDS} cards on a ticket.</p>
          <p className="slip-return">Take from the customer <strong>{credits(total)} birr</strong></p>
          <p className="slip-return slip-most">Most the customer can win <strong>{credits(most)} birr</strong></p>
        </>
      )}
      {error && <p className="notice bad" role="alert">{error}</p>}
      {open && sets.length > 0 && (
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
