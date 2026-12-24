'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { sellNumbers } from '@/app/ticket-actions';
import { credits, parseStake } from '@/lib/format';
import { mostKeno } from '@/lib/keno-rules';
import { payout } from '@/lib/payout';
import type { KenoRoom } from '@/lib/room';
import type { Ticket } from '@/lib/tickets';
import { Ball } from './BetPick';
import { STAKE, stakeKeys } from './useShortcuts';

/** One bet on the ticket being made. The stake is as it was typed. */
export type KenoSet = { picks: number[]; stake: string };
const MAX_SETS = 8;

type Props = {
  room: KenoRoom;
  open: boolean;
  sets: KenoSet[];
  /** Which set the board changes. */
  at: number;
  onChange: (sets: KenoSet[], at: number) => void;
  onSold: (ticket: Ticket) => void;
  /** The keyboard shortcuts, at the top. */
  keyboard?: React.ReactNode;
};

/** The ticket being made. Printing it sells it. */
export function KenoSlip({ room, open, sets, at, onChange, onSold, keyboard }: Props) {
  const [error, setError] = useState('');
  const [busy, start] = useTransition();
  const lines = sets.filter((set) => set.picks.length > 0);
  const stakes = sets.map((set) => parseStake(set.stake));
  const total = sets.reduce((sum, set, i) => sum + (set.picks.length > 0 ? stakes[i] ?? 0 : 0), 0);
  const top = ({ picks }: KenoSet, i: number) => payout(stakes[i] ?? 0, room.pays[picks.length]?.at(-1) ?? 0);
  const most = mostKeno(sets.map((set, i) => ({ picks: set.picks, top: top(set, i) })));
  const current = sets[at];

  const setStake = (stake: string, where = at) => onChange(sets.map((set, i) => (i === where ? { ...set, stake } : set)), at);
  const remove = (where: number) => {
    const rest = sets.filter((_, i) => i !== where);
    onChange(rest.length > 0 ? rest : [{ ...current, picks: [] }], Math.max(0, Math.min(at - Number(where < at), rest.length - 1)));
  };
  const print = () =>
    start(async () => {
      const { ticket, error } = await sellNumbers(room.id, lines);
      setError(error ?? '');
      if (!ticket) return;
      onChange([{ picks: [], stake: '10' }], 0);
      onSold(ticket);
    });
  /** Enter in a stake box. */
  const enter = () => {
    if (busy) return;
    if (lines.some((set) => parseStake(set.stake) === null)) setError('Type a stake for every bet.');
    else print();
  };

  return (
    <section className="panel slip" aria-labelledby="slip-title">
      <h2 id="slip-title">New ticket</h2>
      {keyboard}
      {!open ? (
        <p className="muted">No bets are being taken right now.</p>
      ) : lines.length === 0 ? (
        <p className="muted">Press the customer’s numbers on the board, or let the computer pick.</p>
      ) : (
        <>
          <ul className="slip-lines">
            {sets.map((set, i) => {
              const picks = set.picks.toSorted((a, b) => a - b);
              const label = picks.length > 0 ? `numbers ${picks.join(', ')}` : 'new numbers';
              return (
                <li key={i} className={sets.length > 1 && i === at ? 'slip-now' : undefined}>
                  <div>
                    <span className="balls">{picks.map((n) => <Ball key={n} n={n} />)}</span>
                    {picks.length === 0 && <span className="muted">Press numbers on the board.</span>}
                    {picks.length > 0 && (
                      <span className="slip-wins">{picks.length > 1 ? `All ${picks.length} right wins` : 'Wins'} {credits(top(set, i))} birr</span>
                    )}
                    {i !== at && (
                      <button type="button" className="link-button" aria-label={`Change ${label}`} onClick={() => onChange(sets, i)}>Change</button>
                    )}
                  </div>
                  <div>
                    <input
                      aria-label={`Stake: ${label}`} inputMode="decimal" autoComplete="off" value={set.stake}
                      aria-invalid={stakes[i] === null} onChange={(event) => setStake(event.target.value, i)}
                      {...{ [STAKE]: i === at ? 'now' : '' }} onKeyDown={stakeKeys(enter)}
                    />
                    <button type="button" className="link-button" aria-label={`Remove ${label}`} onClick={() => remove(i)}>Remove</button>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="stake-chips" role="group" aria-label="Stake for these numbers">
            {[10, 20, 50, 100].map((amount) => (
              <button key={amount} type="button" className="chip" onClick={() => setStake(String(amount))}>{amount}</button>
            ))}
          </div>
          {current.picks.length > 0 && sets.length < MAX_SETS && (
            <button type="button" className="chip" onClick={() => onChange([...sets, { picks: [], stake: current.stake }], sets.length)}>
              Add more numbers as a new bet
            </button>
          )}
          <p className="muted">Each bet: {credits(room.stakes.min)} to {credits(room.stakes.max)}.</p>
          <p className="slip-return">Take from the customer <strong>{credits(total)} birr</strong></p>
          {most !== null && (
            <p className="slip-return slip-most">Most the customer can win <strong>{credits(most)} birr</strong></p>
          )}
        </>
      )}
      {error && <p className="notice bad" role="alert">{error}</p>}
      {open && lines.length > 0 && (
        <button type="button" className="button wide" disabled={busy || lines.some((set) => parseStake(set.stake) === null)} onClick={print}>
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
