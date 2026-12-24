'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { credits } from '@/lib/format';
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
import { countdown, useServerClock } from './useServerClock';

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

  useEffect(() => prepareRace(room.sport, room.runners), [room.id]);

  const closed = now >= room.closesAt;
  const open = !closed && room.betting && !room.void;
  if (closed && !room.void && watching) {
    return <RaceStage key={room.id} room={room} now={now} serverTime={serverTime} onLeave={leave} />;
  }

  // A ticket being made only counts for the race it was started on.
  const lines = draft.raceId === room.id ? draft.lines : [];
  const setLines = (lines: Line[]) => setDraft({ raceId: room.id, lines });
  const pick = (bet: Selection) => {
    const rest = lines.filter((line) => !sameBet(line, bet));
    // Picking the same bet again takes it off. A new one starts with the stake used last.
    setLines(rest.length < lines.length ? rest : [...lines, { ...bet, stake: lines.at(-1)?.stake ?? '10' }]);
  };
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

        <aside className="room-side">
          {onSold ? (
            <TicketSlip
              key={room.id} room={room} open={open} lines={lines} onLines={setLines} onRemove={pick} onSold={onSold}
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
