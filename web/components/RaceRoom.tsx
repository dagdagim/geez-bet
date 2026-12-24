'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BET_TYPE, credits } from '@/lib/format';
import type { Room } from '@/lib/room';
import { numberOf, SPORTS, type Selection } from '@/lib/sports';
import type { Rights } from '@/lib/games';
import type { Ticket } from '@/lib/tickets';
import { FullscreenButton } from './FullscreenButton';
import { GameCards } from './GameCard';
import { PairOdds } from './PairOdds';
import { Racecard, sameBet } from './Racecard';
import { RaceStage } from './RaceStage';
import { prepareRace } from './RaceTrack';
import { TicketSlip, type Line } from './TicketSlip';
import { Trap } from './Trap';
import { KeyBar } from './KeyBar';
import { focusStake, useShortcuts, type Keys } from './useShortcuts';
import { countdown, useServerClock } from './useServerClock';

const MAX_BETS = 8;

type Props = {
  room: Room;
  signedIn: boolean;
  /** Only players sell tickets. For anyone else the page is a screen to watch. */
  onSold?: (ticket: Ticket) => void;
  /** Which games a place may sell. Null for anyone else. */
  rights?: Rights;
  /** Above the racecard, for a place that can't sell this game yet. Races then only fill the screen when asked to. */
  intro?: React.ReactNode;
};

/** Odds and betting first. When betting closes the race fills the screen, and then it is back to betting. */
export function RaceRoom({ room, signedIn, onSold, rights, intro }: Props) {
  const { now, serverTime } = useServerClock(room);
  const [draft, setDraft] = useState<{ raceId: number; lines: Line[] }>({ raceId: room.id, lines: [] });
  const [choice, setChoice] = useState<{ id: number; watch: boolean }>(); // made for one race
  const leave = useCallback(() => setChoice({ id: room.id, watch: false }), [room.id]);
  const watching = choice?.id === room.id ? choice.watch : !intro;

  /** Shortcuts: the first runner of a two-runner bet, held after A until S or O. */
  const [held, setHeld] = useState<{ raceId: number; trap: number } | null>(null);
  const side = useRef<HTMLElement>(null);

  useEffect(() => prepareRace(room.sport, room.runners), [room.id]);

  const closed = now >= room.closesAt;
  const open = !closed && room.betting && !room.void;

  // A ticket being made only counts for the race it was started on.
  const lines = draft.raceId === room.id ? draft.lines : [];
  const setLines = (lines: Line[]) => setDraft({ raceId: room.id, lines });
  const pick = (bet: Selection) => {
    const rest = lines.filter((line) => !sameBet(line, bet));
    // Picking the same bet again takes it off. A new one starts with the stake used last.
    setLines(rest.length < lines.length ? rest : [...lines, { ...bet, stake: lines.at(-1)?.stake ?? '10' }]);
  };

  // Keyboard: a runner's number, then V for a win, or A, the second number and S (any order) or O (this order).
  const { one, many, bets } = SPORTS[room.sport];
  const first = held?.raceId === room.id ? room.runners[held.trap - 1] : undefined;
  const runnerOf = (typed: string) =>
    typed === '' ? `Type the ${one}’s number first.`
      : room.runners.find((runner) => numberOf(runner) === Number(typed)) ?? `No ${one} has number ${typed} in this race.`;
  /** Puts a bet on the ticket, or finds it there, and goes to its stake. */
  const add = (bet: Selection) => {
    if (!bets.includes(bet.type)) return `${BET_TYPE[bet.type]} bets are not taken on this race.`;
    const there = lines.find((line) => sameBet(line, bet));
    if (!there && lines.length >= MAX_BETS) return `A ticket holds up to ${MAX_BETS} bets.`;
    // The bet being staked is the last one.
    setLines([...lines.filter((line) => line !== there), there ?? { ...bet, stake: lines.at(-1)?.stake ?? '10' }]);
    setTimeout(() => focusStake(side.current));
  };
  const pair = (type: 'QUINELLA' | 'EXACTA', typed: string) => {
    if (!first) return `Type the first ${one}’s number and press A, then the second’s and ${type === 'QUINELLA' ? 'S' : 'O'}.`;
    const second = runnerOf(typed);
    if (typeof second === 'string') return second;
    if (second.trap === first.trap) return `Pick two different ${many}.`;
    setHeld(null);
    const [a, b] = type === 'QUINELLA' ? [first.trap, second.trap].toSorted((x, y) => x - y) : [first.trap, second.trap];
    return add({ type, first: a, second: b });
  };
  const keys: Keys = {
    v: (typed) => {
      const runner = runnerOf(typed);
      if (typeof runner === 'string') return runner;
      setHeld(null);
      return add({ type: 'WIN', first: runner.trap, second: null });
    },
    a: (typed) => {
      const runner = runnerOf(typed);
      if (typeof runner === 'string') return runner;
      setHeld({ raceId: room.id, trap: runner.trap });
    },
    s: (typed) => pair('QUINELLA', typed),
    o: (typed) => pair('EXACTA', typed),
    Escape: () => setHeld(null),
  };
  const shortcuts = useShortcuts({
    on: open && !!onSold, keys,
    onEnter: () => (focusStake(side.current) ? undefined : 'Pick a bet first, then press Enter to type its stake.'),
  });

  if (closed && !room.void && watching) {
    return <RaceStage key={room.id} room={room} now={now} serverTime={serverTime} onLeave={leave} />;
  }
  const { last } = room;
  const won = last.bets.reduce((sum, bet) => sum + (bet.status === 'WON' ? bet.paid : 0), 0);

  return (
    <>
      <div className="race-bar">
        <h1>{room.name}</h1>
        <span>Track: {SPORTS[room.sport].conditions[room.condition]}</span>
        <p className={!closed && room.closesAt - now < 10_000 ? 'countdown urgent' : 'countdown'}>
          {closed || room.void ? 'Next race in' : room.betting ? 'Betting closes in' : 'Race starts in'}{' '}
          <strong>{countdown((closed || room.void ? room.endsAt : room.closesAt) - now)}</strong>
        </p>
        {closed && !room.void && (
          <button type="button" className="button secondary" onClick={() => setChoice({ id: room.id, watch: true })}>Watch the race</button>
        )}
        <FullscreenButton />
      </div>

      {room.void ? (
        <p className="notice bad strip" role="status">This race is void. All stakes have been returned.</p>
      ) : !room.betting ? (
        <p className="notice bad strip" role="status">Betting is switched off at the moment. You can still watch the races.</p>
      ) : (
        <p className="strip">
          <span>Last race</span>
          {last.void ? (
            'was void, and stakes were returned.'
          ) : (
            <span className="winner"><Trap n={numberOf(last.winner)} sport={room.sport} small /> <strong>{last.winner.name}</strong> won</span>
          )}
          {!last.void && last.bets.length > 0 && (
            <strong className={won > 0 ? 'status status-won' : 'status'}>
              {won > 0 ? `Your tickets won ${credits(won)}` : 'None of your tickets won'}
            </strong>
          )}
        </p>
      )}

      {intro}
      <div className="room">
        <div className="room-main">
          <Racecard key={room.id} room={room} open={open} picked={lines} onPick={onSold && pick} />
          {!onSold && <PairOdds room={room} />}
          <p className="fingerprint">Result fingerprint (SHA-256), set before betting opened: {room.hash}</p>
        </div>

        <aside className="room-side" ref={side}>
          {onSold ? (
            <TicketSlip
              key={room.id} room={room} open={open} lines={lines} onLines={setLines} onRemove={pick} onSold={onSold}
              keyboard={open && (
                <KeyBar
                  typed={shortcuts.typed} error={shortcuts.error}
                  held={first && <>First <Trap n={numberOf(first)} sport={room.sport} small /> {first.name}. Type the second number, then S or O.</>}
                  help={[
                    [['3', 'V'], `Win: ${one} 3 finishes 1st`],
                    [['3', 'A', '5', 'S'], '3 and 5 finish 1st and 2nd, in any order'],
                    [['3', 'A', '5', 'O'], '3 finishes 1st and 5 finishes 2nd'],
                  ]}
                />
              )}
            />
          ) : intro ? null : signedIn ? (
            <section className="panel">
              <p className="muted">You are signed in as an admin. Tickets are sold from player accounts.</p>
            </section>
          ) : (
            <section className="panel page">
              <h2>Have a place of your own?</h2>
              <p className="muted">Sign in to sell tickets for this race.</p>
              <Link className="button" href="/login">Sign in</Link>
            </section>
          )}
        </aside>
      </div>
      <GameCards here={room.sport} now={now} rights={rights} />
    </>
  );
}
