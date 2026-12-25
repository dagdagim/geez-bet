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
import { KeyBar, type KeyHelp } from './KeyBar';
import { focusStake, useShortcuts } from './useShortcuts';
import { countdown, useServerClock } from './useServerClock';

const MAX_BETS = 8;
/** A bet being typed: A waits for S or O; the others take their numbers, joined with +. */
type Typing = { raceId: number; kind: 'A' | 'WIN' | 'QUINELLA' | 'EXACTA'; text: string };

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

  /** Shortcuts: the bet being typed, from its first key until its numbers are in. */
  const [typing, setTyping] = useState<Typing | null>(null);
  const typingNow = useRef<Typing | null>(null); // the same, for keys pressed before the page has caught up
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

  // Keyboard: the bet first, then its numbers. V and a number is a win. A, then S (any order) or O (this order),
  // then two numbers joined with +. A bet is made once its last number is typed, or with Enter when that number
  // could still go on (1 when there is a 12).
  const { one, many, bets } = SPORTS[room.sport];
  const entry = typing?.raceId === room.id ? typing : null;
  const numbers = room.runners.map((runner) => String(numberOf(runner)));
  const runnerOf = (text: string) => room.runners.find((runner) => String(numberOf(runner)) === text);
  /** Another runner's number starts with this one, so it may not be finished yet. */
  const goesOn = (text: string) => numbers.some((n) => n.length > text.length && n.startsWith(text));
  const type = (next: Typing | null) => {
    typingNow.current = next;
    setTyping(next);
  };
  /** Puts a bet on the ticket, or finds it there, and goes to its stake. */
  const add = (bet: Selection) => {
    if (!bets.includes(bet.type)) return `${BET_TYPE[bet.type]} bets are not taken on this race.`;
    const there = lines.find((line) => sameBet(line, bet));
    if (!there && lines.length >= MAX_BETS) return `A ticket holds up to ${MAX_BETS} bets.`;
    // The bet being staked is the last one.
    setLines([...lines.filter((line) => line !== there), there ?? { ...bet, stake: lines.at(-1)?.stake ?? '10' }]);
    setTimeout(() => focusStake(side.current));
  };
  /** The numbers typed so far for a bet. `done` when Enter ends the last one. */
  const numbersTyped = (now: Typing, text: string, done: boolean) => {
    const parts = text.split('+');
    const last = parts.at(-1)!;
    if (last !== '' && !numbers.some((n) => n.startsWith(last))) {
      type(null);
      return `No ${one} has number ${last} in this race.`;
    }
    const need = now.kind === 'WIN' ? 1 : 2;
    const ended = last !== '' && (done || (runnerOf(last) !== undefined && !goesOn(last)));
    if (!ended || parts.length < need) {
      if (done) return last === '' ? `Type the ${one}’s number.` : `Type + and the second ${one}’s number.`;
      type({ ...now, text });
      return;
    }
    const runners = parts.map(runnerOf);
    const missing = parts.find((part, i) => !runners[i]);
    type(null);
    if (missing !== undefined) return `No ${one} has number ${missing} in this race.`;
    const [a, b] = runners.map((runner) => runner!.trap);
    if (now.kind === 'WIN') return add({ type: 'WIN', first: a, second: null });
    if (a === b) return `Pick two different ${many}.`;
    const kind = now.kind === 'QUINELLA' ? 'QUINELLA' : 'EXACTA';
    const [first, second] = kind === 'QUINELLA' ? [a, b].toSorted((x, y) => x - y) : [a, b];
    return add({ type: kind, first, second });
  };
  const firstKey = (key: string): string | void | false => {
    const now = typingNow.current?.raceId === room.id ? typingNow.current : null;
    if (key === 'v') return type({ raceId: room.id, kind: 'WIN', text: '' });
    if (key === 'a') return type({ raceId: room.id, kind: 'A', text: '' });
    if (key === 's' || key === 'o') {
      if (now?.kind !== 'A') {
        type(null);
        return `Press A first, then ${key.toUpperCase()}, then the two numbers joined with +.`;
      }
      return type({ raceId: room.id, kind: key === 's' ? 'QUINELLA' : 'EXACTA', text: '' });
    }
    if (key === 'Escape') return type(null);
    const number = /^\d$/.test(key) || key === '+' || key === '=';
    if (!now) return number ? 'Press the bet first: V for a win, A S for any order, A O for this order.' : false;
    if (key === 'Backspace') return type(now.text ? { ...now, text: now.text.slice(0, -1) } : null);
    if (now.kind === 'A') {
      if (!number && key !== 'Enter') return false;
      return 'After A, press S for any order or O for this order.';
    }
    if (key === 'Enter') return numbersTyped(now, now.text, true);
    if (/^\d$/.test(key)) return numbersTyped(now, now.text + key, false);
    if (!number) return false;
    // + (or =, the same key without Shift) ends the first number.
    const [firstNumber, second] = now.text.split('+');
    if (now.kind === 'WIN') return 'A win is on one number. Type it, then the stake.';
    if (second !== undefined) return 'This bet has two numbers.';
    if (!firstNumber) return `Type the first ${one}’s number, then +.`;
    if (!runnerOf(firstNumber)) {
      type(null);
      return `No ${one} has number ${firstNumber} in this race.`;
    }
    type({ ...now, text: `${now.text}+` });
  };
  const shortcuts = useShortcuts({
    on: open && !!onSold, keys: {}, first: firstKey, onScan: () => type(null),
    onEnter: () => (focusStake(side.current) ? undefined : 'Pick a bet first, then press Enter to type its stake.'),
  });
  const KIND = { WIN: 'Win', QUINELLA: 'Any order', EXACTA: 'Exact order' };
  const parts = entry?.text.split('+') ?? [];
  const typedNow = entry && (entry.kind === 'A' ? (
    <><kbd>A</kbd> Now press S for any order, or O for this order.</>
  ) : (
    <>
      {KIND[entry.kind]} <strong className="keybar-typed">{entry.text.replaceAll('+', ' + ') || '…'}</strong>{' '}
      {entry.kind === 'WIN' ? (entry.text ? 'Press Enter to end the number.' : `Type the ${one}’s number.`)
        : !entry.text ? 'Type the first number, then +.'
          : parts.length === 1 ? 'Press +, then type the second number.'
            : parts[1] ? 'Press Enter to end the number.' : 'Type the second number.'}
    </>
  ));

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
          {room.test
            ? <p className="fingerprint test-mark">TEST: the system picked the lowest-stake runner. Ties were random.</p>
            : <p className="fingerprint">Result fingerprint (SHA-256), set before betting opened: {room.hash}</p>}
        </div>

        <aside className="room-side" ref={side}>
          {onSold ? (
            <TicketSlip
              key={room.id} room={room} open={open} lines={lines} onLines={setLines} onRemove={pick} onSold={onSold}
              keyboard={open && (
                <KeyBar
                  typed="" error={shortcuts.error} held={typedNow}
                  hint="Shortcuts: press the bet, then the numbers."
                  help={[
                    [['V', '3'], `Win: ${one} 3 finishes 1st`],
                    [['A', 'S', '3', '+', '5'], '3 and 5 finish 1st and 2nd, in any order'],
                    [['A', 'O', '3', '+', '5'], '3 finishes 1st and 5 finishes 2nd'],
                    ...(numbers.some(goesOn) ? [[['V', '1', 'Enter'], 'Enter ends a number that could go on, as 1 when there is a 12'] as KeyHelp] : []),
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
