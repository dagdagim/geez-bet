'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { credits } from '@/lib/format';
import { MAX_PICKS, NUMBERS } from '@/lib/keno-rules';
import { preloadKeno } from '@/lib/keno-sound';
import type { KenoRoom } from '@/lib/room';
import { soundChoice } from '@/lib/sound';
import type { Rights } from '@/lib/games';
import type { Ticket } from '@/lib/tickets';
import { Ball } from './BetPick';
import { FullscreenButton } from './FullscreenButton';
import { GameCards } from './GameCard';
import { KenoBoard } from './KenoBoard';
import { KenoPays } from './KenoPays';
import { KenoSlip, type KenoSet } from './KenoSlip';
import { KenoStage } from './KenoStage';
import { KeyBar } from './KeyBar';
import { focusStake, useShortcuts } from './useShortcuts';
import { countdown, useServerClock } from './useServerClock';

type Props = {
  room: KenoRoom;
  signedIn: boolean;
  /** Only players sell tickets. For anyone else the page is a screen to watch. */
  onSold?: (ticket: Ticket) => void;
  /** Above the board, for a place that can't sell Keno yet. Draws then only fill the screen when asked to. */
  intro?: React.ReactNode;
  /** Which games a place may sell. Null for anyone else. */
  rights?: Rights;
};

const EMPTY: KenoSet = { picks: [], stake: '10' };

/** Numbers to bet on. When betting closes the draw fills the screen, and then it is back to betting. */
export function KenoTable({ room, signedIn, onSold, intro, rights }: Props) {
  const { now, serverTime } = useServerClock(room);
  const [draft, setDraft] = useState({ drawId: room.id, sets: [EMPTY], at: 0 });
  const [choice, setChoice] = useState<{ id: number; watch: boolean }>(); // made for one draw
  const leave = useCallback(() => setChoice({ id: room.id, watch: false }), [room.id]);
  const watching = choice?.id === room.id ? choice.watch : !intro;
  const side = useRef<HTMLElement>(null);
  useEffect(() => {
    if (soundChoice.read()) preloadKeno();
  }, []);

  const closed = now >= room.closesAt;
  const open = !closed && room.betting && !room.void;

  // A ticket being made only counts for the draw it was started on.
  const { sets, at } = draft.drawId === room.id ? draft : { sets: [EMPTY], at: 0 };
  const change = (sets: KenoSet[], at: number) => setDraft({ drawId: room.id, sets, at });
  const { picks } = sets[at];
  const setPicks = (picks: number[]) => change(sets.map((set, i) => (i === at ? { ...set, picks } : set)), at);
  const pick = (n: number) => {
    if (picks.includes(n)) setPicks(picks.filter((other) => other !== n));
    else if (picks.length < MAX_PICKS) setPicks([...picks, n]);
  };
  const pickForMe = (count: number) => {
    const left = Array.from({ length: NUMBERS }, (_, i) => i + 1);
    setPicks(Array.from({ length: count }, () => left.splice(Math.floor(Math.random() * left.length), 1)[0]));
  };

  // Keyboard: a number and Space adds it, Q picks for the customer (as many as typed first), C clears the ticket.
  const shortcuts = useShortcuts({
    on: open && !!onSold,
    keys: {
      ' ': (typed) => {
        const n = Number(typed);
        if (typed === '') return 'Type a number first, then press Space.';
        if (n < 1 || n > NUMBERS) return `Keno numbers are 1 to ${NUMBERS}.`;
        if (picks.includes(n)) return `${n} is already on the ticket.`;
        if (picks.length >= MAX_PICKS) return `A bet holds up to ${MAX_PICKS} numbers.`;
        setPicks([...picks, n]);
      },
      q: (typed) => {
        const count = typed === '' ? MAX_PICKS : Number(typed);
        if (count < 1 || count > MAX_PICKS) return `Quick pick takes 1 to ${MAX_PICKS} numbers.`;
        pickForMe(count);
      },
      c: () => change([{ ...EMPTY, stake: sets[at].stake }], 0),
    },
    onEnter: () => (focusStake(side.current) ? undefined : 'Add numbers first, then press Enter to type the stake.'),
  });

  if (closed && !room.void && watching) {
    return <KenoStage key={room.id} room={room} now={now} serverTime={serverTime} onLeave={leave} />;
  }

  const [last] = room.before;
  const won = room.lastBets.reduce((sum, bet) => sum + (bet.status === 'WON' ? bet.paid : 0), 0);
  return (
    <>
      <div className="race-bar">
        <h1>Keno {room.number}</h1>
        <p className={!closed && room.closesAt - now < 10_000 ? 'countdown urgent' : 'countdown'}>
          {closed || room.void ? 'Next draw in' : room.betting ? 'Betting closes in' : 'Draw in'}{' '}
          <strong>{countdown((closed || room.void ? room.endsAt : room.closesAt) - now)}</strong>
        </p>
        {closed && !room.void && (
          <button type="button" className="button secondary" onClick={() => setChoice({ id: room.id, watch: true })}>Watch the draw</button>
        )}
        <FullscreenButton />
      </div>
      {room.void ? (
        <p className="notice bad strip" role="status">This draw is void. All stakes have been returned.</p>
      ) : !room.betting ? (
        <p className="notice bad strip" role="status">Betting on Keno is switched off at the moment. You can still watch the draws.</p>
      ) : (
        <div className="strip">
          <span>Last draw</span>
          {last.void ? 'was void, and stakes were returned.' : <span className="balls">{last.numbers.map((n) => <Ball key={n} n={n} />)}</span>}
          {!last.void && room.lastBets.length > 0 && (
            <strong className={won > 0 ? 'status status-won' : 'status'}>
              {won > 0 ? `Your tickets won ${credits(won)}` : 'None of your tickets won'}
            </strong>
          )}
        </div>
      )}
      {intro}
      <div className={onSold ? 'room keno-room' : 'room keno-room keno-watch'}>
        <div className="room-main">
          <section className="panel">
            <div className="card-head">
              <h2>{onSold ? `Pick 1 to ${MAX_PICKS} numbers` : 'Pick up to 10 numbers. 20 are drawn.'}</h2>
              {onSold && (
                <label className="paper-choice">
                  Pick for me
                  <select value="" disabled={!open} onChange={(event) => pickForMe(Number(event.target.value))}>
                    <option value="" disabled>How many?</option>
                    {room.pays.slice(1).map((_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                  </select>
                </label>
              )}
            </div>
            <KenoBoard picked={picks} onPick={onSold && pick} disabled={!open} />
          </section>
          <KenoPays pays={room.pays} />
          {room.test
            ? <p className="fingerprint test-mark">TEST: the system picked the least-staked numbers. Ties were random.</p>
            : <p className="fingerprint">Result fingerprint (SHA-256), set before betting opened: {room.hash}</p>}
        </div>
        <aside className="room-side" ref={side}>
          {onSold ? (
            <KenoSlip
              key={room.id} room={room} open={open} sets={sets} at={at} onChange={change} onSold={onSold}
              keyboard={open && (
                <KeyBar
                  typed={shortcuts.typed} error={shortcuts.error}
                  help={[
                    [['7', 'Space'], 'Adds 7 to the ticket'],
                    [['Q'], `Quick pick: ${MAX_PICKS} numbers. Type how many first for fewer, as in 5 Q`],
                    [['C'], 'Clears the ticket'],
                  ]}
                />
              )}
            />
          ) : (
            <>
              <section className="panel page">
                <h2>Last draws</h2>
                {room.before.map((draw) => (
                  <div key={draw.id}>
                    <strong>Keno {draw.number}</strong>{draw.void && ' (void)'}
                    <div className="balls">{draw.numbers.map((n) => <Ball key={n} n={n} />)}</div>
                  </div>
                ))}
              </section>
              {!signedIn && (
                <section className="panel page">
                  <h2>Have a place of your own?</h2>
                  <p className="muted">Sign in to sell tickets for this draw.</p>
                  <Link className="button" href="/login">Sign in</Link>
                </section>
              )}
            </>
          )}
        </aside>
      </div>
      <GameCards here="keno" now={now} rights={rights} />
    </>
  );
}
