'use client';

import Link from 'next/link';
import { useActionState, useEffect, useState } from 'react';
import { submitBet, topUpBalance, type FormState } from '@/app/actions';
import { BET_TYPE, credits, decimal, parseStake } from '@/lib/format';
import type { Selection } from '@/lib/racing';
import type { Room } from '@/lib/room';
import { Trap } from './Trap';

type Props = {
  room: Room;
  open: boolean;
  selection: (Selection & { odds: number }) | null;
  stake: string;
  onStake: (stake: string) => void;
  onClear: () => void;
};

export function BetSlip({ room, open, selection, stake, onStake, onClear }: Props) {
  const [state, action, pending] = useActionState<FormState, FormData>(submitBet, {});
  const [seen, setSeen] = useState<number>();
  const cents = parseStake(stake);

  // Clear the slip once, after each bet that goes through.
  useEffect(() => {
    if (state.at && state.at !== seen) {
      setSeen(state.at);
      onClear();
    }
  }, [state.at, seen, onClear]);

  return (
    <section className={selection ? 'panel slip slip-active' : 'panel slip'} aria-labelledby="slip-title">
      <h2 id="slip-title">Bet slip</h2>
      {!selection ? (
        <>
          <p className="muted">
            {open ? 'Pick odds from the racecard to add a bet.' : 'Betting is closed for this race.'}
          </p>
          {state.message && <p key={state.at} className="notice good" role="status">{state.message}</p>}
        </>
      ) : (
        <form action={action}>
          <input type="hidden" name="raceId" value={room.id} />
          <input type="hidden" name="type" value={selection.type} />
          <input type="hidden" name="first" value={selection.first} />
          <input type="hidden" name="second" value={selection.second ?? ''} />
          <div className="slip-pick">
            <div>
              <strong>{BET_TYPE[selection.type]}</strong>
              {[selection.first, selection.second].map(
                (trap) =>
                  trap !== null && (
                    <span className="slip-dog" key={trap}>
                      <Trap n={trap} small /> {room.runners[trap - 1].name}
                    </span>
                  ),
              )}
            </div>
            <span className="slip-odds">{decimal(selection.odds)}</span>
            <button type="button" className="link-button" onClick={onClear}>Remove</button>
          </div>
          <label htmlFor="stake">Stake</label>
          <div className="stake-row">
            <input
              id="stake" name="stake" inputMode="decimal" autoComplete="off" value={stake}
              onChange={(e) => onStake(e.target.value)}
              aria-describedby="slip-error" aria-invalid={Boolean(state.error)}
            />
            {[5, 25, 100].map((amount) => (
              <button key={amount} type="button" className="chip" onClick={() => onStake(String(amount))}>
                {amount}
              </button>
            ))}
          </div>
          <p className="slip-return">
            Returns if it wins
            <strong>{cents === null ? '–' : credits(Math.floor((cents * selection.odds) / 100))}</strong>
          </p>
          <p id="slip-error" className="notice bad" role="alert" hidden={!state.error}>{state.error}</p>
          {room.user ? (
            <button className="button wide" disabled={!open || pending}>
              {!open ? 'Betting closed' : pending ? 'Placing…' : 'Place bet'}
            </button>
          ) : (
            <Link className="button wide" href="/login">Sign in to bet</Link>
          )}
        </form>
      )}
      {room.user?.canTopUp && (
        <form action={topUpBalance} className="top-up">
          <p>You’re almost out of credits.</p>
          <button className="button secondary">Top up to 1,000</button>
        </form>
      )}
    </section>
  );
}
