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
type Typing = { spinId: number; kind: 'N' | 'D'; text: string; done: number };

/** The wheel and the table to bet on. When betting closes the spin fills the screen, and then it is back to betting. */
export function SpinTable({ room, signedIn, onSold, intro, rights }: Props) {
  const { now, serverTime } = useServerClock(room);
  const [draft, setDraft] = useState<{ spinId: number; lines: SpinLine[] }>({ spinId: room.id, lines: [] });
  const [choice, setChoice] = useState<{ id: number; watch: boolean }>();
  const leave = useCallback(() => setChoice({ id: room.id, watch: false }), [room.id]);
  const watching = choice?.id === room.id ? choice.watch : !intro;
  const side = useRef<HTMLElement>(null);
  /** Shortcuts: N or D and the numbers typed after it. `done` counts the numbers already on the ticket. */
  const [typing, setTyping] = useState<Typing | null>(null);
  const typingNow = useRef<Typing | null>(null); // the same, for keys pressed before the page has caught up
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

  // Keyboard, as on the races: the bet first, then its numbers. N then numbers joined with + (each its own bet),
  // D then 1, 2 or 3 for dozens, O E R B for odd, even, red and black, C clears the ticket. A number goes on the
  // ticket once it can't go on (4, or 17) or when + or Enter ends it (3, which could be 30). Enter then goes to the stake.
  /** Puts a bet on the ticket. Returns why it can't, if it can't. Pressing it again does not take it off, as a click does. */
  const add = (spot: Spot) => {
    if (lines.some((line) => line.spot === spot)) return `${spotName(spot)} is already on the ticket.`;
    if (lines.length >= MAX_LINES) return `A ticket holds up to ${MAX_LINES} bets.`;
    change([...lines, { spot, stake: lines.at(-1)?.stake ?? '10' }]);
  };
  const entry = typing?.spinId === room.id ? typing : null;
  const type = (next: Typing | null) => {
    typingNow.current = next;
    setTyping(next);
  };
  /** Adds the number being typed, if there is one not yet added, and returns why it couldn't be. */
  const endNumber = (now: Typing) => {
    const parts = now.text.split('+');
    const part = parts.at(-1)!;
    if (part === '' || now.done >= parts.length) return;
    type({ ...now, done: parts.length });
    return add(now.kind === 'N' ? `N${Number(part)}` : `D${part}` as Spot);
  };
  const firstKey = (key: string): string | void | false => {
    const now = typingNow.current?.spinId === room.id ? typingNow.current : null;
    const single = { o: 'ODD', e: 'EVEN', r: 'RED', b: 'BLACK' } as const;
    if (key === 'n' || key === 'd' || key in single) {
      const left = now ? endNumber(now) : undefined; // a number left waiting goes on first
      if (key in single) {
        type(null);
        return add(single[key as keyof typeof single]) || left;
      }
      type({ spinId: room.id, kind: key === 'n' ? 'N' : 'D', text: '', done: 0 });
      return left;
    }
    if (key === 'c') {
      type(null);
      return change([]);
    }
    if (key === 'Escape') return type(null);
    const digit = /^\d$/.test(key);
    const plus = key === '+' || key === '=';
    if (!now) return digit || plus ? 'Press the bet first: N for a number, D for a dozen, or O, E, R, B.' : false;
    const parts = now.text.split('+');
    const part = parts.at(-1)!;
    if (key === 'Backspace') {
      if (!now.text) return type(null);
      // A number already on the ticket stays there: its line has a Remove button.
      if (!now.text.endsWith('+') && now.done >= parts.length) return 'That number is on the ticket already. Use Remove there to take it off.';
      return type({ ...now, text: now.text.slice(0, -1) });
    }
    if (key === 'Enter') {
      const why = endNumber(now);
      type(null);
      if (why) return why;
      // After the page shows the number just added, so that its stake is the one typed.
      setTimeout(() => focusStake(side.current) || shortcuts.setError('Add a bet first, then press Enter to type its stake.'));
    }
    if (plus) {
      if (part === '') return 'Type a number first, then + and the next.';
      const why = endNumber(now);
      type({ ...typingNow.current!, text: `${now.text}+` });
      return why;
    }
    if (!digit) return false;
    if (now.done >= parts.length) return 'Press + before the next number.';
    const next = part + key;
    const most = now.kind === 'N' ? 36 : 3;
    if (Number(next) > most || (now.kind === 'D' && next === '0')) {
      return now.kind === 'N' ? 'The wheel’s numbers are 0 to 36.' : 'Dozens are 1, 2 and 3.';
    }
    const typed = { ...now, text: now.text + key };
    type(typed);
    // It can't go on when no number starts with it: 0, 4 to 9, or two digits.
    if (next === '0' || Number(`${next}0`) > most) return endNumber(typed);
  };
  const shortcuts = useShortcuts({
    on: open && !!onSold, keys: {}, first: firstKey, onScan: () => type(null),
    onEnter: () => (focusStake(side.current) ? undefined : 'Add a bet first, then press Enter to type its stake.'),
  });
  const typedNow = entry && (
    <>
      {entry.kind === 'N' ? 'Number' : 'Dozen'} <strong className="keybar-typed">{entry.text.replaceAll('+', ' + ') || '…'}</strong>{' '}
      {!entry.text ? `Type ${entry.kind === 'N' ? 'the number' : '1, 2 or 3'}.`
        : entry.text.endsWith('+') ? 'Type the next number.'
          : entry.done < entry.text.split('+').length ? 'Press + for another, or Enter to end it.'
            : 'Press + for another, or Enter for the stake.'}
    </>
  );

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
          {room.test
            ? <p className="fingerprint test-mark">TEST: the system picked the least-staked number. Ties were random.</p>
            : <p className="fingerprint">Result fingerprint (SHA-256), set before betting opened: {room.hash}</p>}
        </div>
        <aside className="room-side" ref={side}>
          {onSold ? (
            <SpinSlip
              key={room.id} room={room} open={open} lines={lines} onChange={change} onSold={onSold}
              keyboard={open && (
                <KeyBar
                  typed="" error={shortcuts.error} held={typedNow} hint="Shortcuts: press the bet, then the numbers."
                  help={[
                    [['N', '17'], 'Number 17'],
                    [['N', '3', '+', '17', '+', '25'], 'Numbers 3, 17 and 25, each its own bet'],
                    [['N', '3', 'Enter'], 'Enter ends a number that could go on, as 3 (or 30 to 36)'],
                    [['D', '1'], 'First dozen, 1 to 12. D 2 is 13 to 24, D 3 is 25 to 36'],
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
