'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { credits } from '@/lib/format';
import type { Rights } from '@/lib/games';
import type { SpinRoom } from '@/lib/room';
import { soundChoice } from '@/lib/sound';
import { preloadSpin } from '@/lib/spin-sound';
import { colourOf, spotName, type Spot } from '@/lib/spin-rules';
import type { Ticket } from '@/lib/tickets';
import { FullscreenButton } from './FullscreenButton';
import { GameCards } from './GameCard';
import { SpinBoard } from './SpinBoard';
import { SpinSlip, type SpinLine } from './SpinSlip';
import { SpinStage } from './SpinStage';
import { SpinWheel } from './SpinWheel';
import { KeyBar } from './KeyBar';
import { focusStake, useShortcuts } from './useShortcuts';
import { countdown, useServerClock } from './useServerClock';

type Props = {
  room: SpinRoom;
  signedIn: boolean;
  /** Only players sell tickets. For anyone else the page is a screen to watch. */
  onSold?: (ticket: Ticket) => void;
  /** Above the table, for a place that can't sell Spin yet. Spins then only fill the screen when asked to. */
  intro?: React.ReactNode;
  rights?: Rights;
};

const MAX_LINES = 8;

/** The wheel and the table to bet on. When betting closes the spin fills the screen, and then it is back to betting. */
export function SpinTable({ room, signedIn, onSold, intro, rights }: Props) {
  const { now, serverTime } = useServerClock(room);
  const [draft, setDraft] = useState<{ spinId: number; lines: SpinLine[] }>({ spinId: room.id, lines: [] });
  const [choice, setChoice] = useState<{ id: number; watch: boolean }>();
  const leave = useCallback(() => setChoice({ id: room.id, watch: false }), [room.id]);
  const watching = choice?.id === room.id ? choice.watch : !intro;
  const side = useRef<HTMLElement>(null);
  useEffect(() => {
    if (soundChoice.read()) preloadSpin();
  }, []);

  const closed = now >= room.closesAt;
  const open = !closed && room.betting && !room.void;

  // A ticket being made only counts for the spin it was started on.
  const lines = draft.spinId === room.id ? draft.lines : [];
  const change = (lines: SpinLine[]) => setDraft({ spinId: room.id, lines });
  const pick = (spot: Spot) => {
    if (lines.some((line) => line.spot === spot)) change(lines.filter((line) => line.spot !== spot));
    else if (lines.length < MAX_LINES) change([...lines, { spot, stake: lines.at(-1)?.stake ?? '10' }]);
  };

  // Keyboard: a number and Space, 1 2 or 3 and D for a dozen, O E R B for odd, even, red and black, C clears the ticket.
  /** Puts a bet on the ticket. Returns why it can't, if it can't. Pressing it again does not take it off, as a click does. */
  const add = (spot: Spot) => {
    if (lines.some((line) => line.spot === spot)) return `${spotName(spot)} is already on the ticket.`;
    if (lines.length >= MAX_LINES) return `A ticket holds up to ${MAX_LINES} bets.`;
    change([...lines, { spot, stake: lines.at(-1)?.stake ?? '10' }]);
  };
  const shortcuts = useShortcuts({
    on: open && !!onSold,
    keys: {
      ' ': (typed) => {
        if (typed === '') return 'Type a number first, then press Space.';
        const n = Number(typed);
        return n > 36 ? 'The wheel’s numbers are 0 to 36.' : add(`N${n}`);
      },
      d: (typed) => (typed === '1' || typed === '2' || typed === '3' ? add(`D${typed}`) : 'Type 1, 2 or 3 for the dozen, then press D.'),
      o: () => add('ODD'),
      e: () => add('EVEN'),
      r: () => add('RED'),
      b: () => add('BLACK'),
      c: () => change([]),
    },
    onEnter: () => (focusStake(side.current) ? undefined : 'Add a bet first, then press Enter to type its stake.'),
  });

  if (closed && !room.void && watching) {
    return <SpinStage key={room.id} room={room} now={now} serverTime={serverTime} onLeave={leave} />;
  }

  const [last] = room.before;
  const won = room.lastBets.reduce((sum, bet) => sum + (bet.status === 'WON' ? bet.paid : 0), 0);
  return (
    <>
      <div className="race-bar">
        <h1>Spin {room.number}</h1>
        <p className={!closed && room.closesAt - now < 10_000 ? 'countdown urgent' : 'countdown'}>
          {closed || room.void ? 'Next spin in' : room.betting ? 'Betting closes in' : 'Spin in'}{' '}
          <strong>{countdown((closed || room.void ? room.endsAt : room.closesAt) - now)}</strong>
        </p>
        {closed && !room.void && (
          <button type="button" className="button secondary" onClick={() => setChoice({ id: room.id, watch: true })}>Watch the spin</button>
        )}
        <FullscreenButton />
      </div>
      {room.void ? (
        <p className="notice bad strip" role="status">This spin is void. All stakes have been returned.</p>
      ) : !room.betting ? (
        <p className="notice bad strip" role="status">Betting on Spin is switched off at the moment. You can still watch the wheel.</p>
      ) : (
        <div className="strip">
          <span>Last numbers</span>
          <ol className="spin-history spin-history-small" aria-label="Latest numbers, newest first">
            {room.before.filter((spin) => !spin.void).map((spin) => <li key={spin.id} className={`spin-${colourOf(spin.result)}`}>{spin.result}</li>)}
          </ol>
          {!last.void && room.lastBets.length > 0 && (
            <strong className={won > 0 ? 'status status-won' : 'status'}>
              {won > 0 ? `Your tickets won ${credits(won)}` : 'None of your tickets won'}
            </strong>
          )}
        </div>
      )}
      {intro}
      <div className={onSold ? 'room spin-room' : 'room spin-room spin-watch'}>
        <div className="room-main">
          <section className="panel spin-felt">
            <SpinWheel spin={null} resting={last.void ? null : last.result} clock={serverTime} className="spin-wheel-small" />
            <div className="spin-table-side">
              <h2>{onSold ? 'Press the customer’s bets' : 'Bet on a number, a colour or a group'}</h2>
              <p className="muted">A number pays 36 times the stake. A dozen pays 3 times. Red, black, odd or even pays 2 times. Zero only pays a bet on zero.</p>
              <SpinBoard picked={lines.map((line) => line.spot)} onPick={onSold && pick} disabled={!open} />
            </div>
          </section>
          <p className="fingerprint">Result fingerprint (SHA-256), set before betting opened: {room.hash}</p>
        </div>
        <aside className="room-side" ref={side}>
          {onSold ? (
            <SpinSlip
              key={room.id} room={room} open={open} lines={lines} onChange={change} onSold={onSold}
              keyboard={open && (
                <KeyBar
                  typed={shortcuts.typed} error={shortcuts.error}
                  help={[
                    [['17', 'Space'], 'Number 17'],
                    [['1', 'D'], 'First dozen, 1 to 12. 2 D is 13 to 24, 3 D is 25 to 36'],
                    [['O'], 'Odd'],
                    [['E'], 'Even'],
                    [['R'], 'Red'],
                    [['B'], 'Black'],
                    [['C'], 'Clears the ticket'],
                  ]}
                />
              )}
            />
          ) : !signedIn ? (
            <section className="panel page">
              <h2>Have a place of your own?</h2>
              <p className="muted">Sign in to sell tickets for this spin.</p>
              <Link className="button" href="/login">Sign in</Link>
            </section>
          ) : null}
        </aside>
      </div>
      <GameCards here="spin" now={now} rights={rights} />
    </>
  );
}
