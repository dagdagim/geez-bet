'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BET_TYPE, credits } from '@/lib/format';
import { START_DELAY } from '@/lib/race-plan';
import { payout } from '@/lib/payout';
import type { Room } from '@/lib/room';
import { FullscreenButton } from './FullscreenButton';
import { Icon } from './Icon';
import { RaceTrack } from './RaceTrack';
import { Trap } from './Trap';
import { countdown } from './useServerClock';

const SHOWN = 4; // bets, before "and more"
const READY = -0.7; // seconds before the off: the last moment when nothing in the picture is moving yet
const MOST_LATE = 4; // later than this, join the race where it is

type Props = { room: Room; now: number; serverTime: () => number; onLeave: () => void };

/** The race over the whole window, from the close of betting until the next race. */
export function RaceStage({ room, now, serverTime, onLeave }: Props) {
  const stage = useRef<HTMLElement>(null);

  useEffect(() => {
    stage.current?.focus();
    // The rest of the page is behind the race, so it can't be reached by keyboard either.
    const behind = document.querySelectorAll('body > header, body > footer, .desk');
    behind.forEach((element) => element.setAttribute('inert', ''));
    const onKey = (event: KeyboardEvent) => {
      // With a scanned ticket showing, Escape closes that first.
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) onLeave();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      behind.forEach((element) => element.removeAttribute('inert'));
      window.removeEventListener('keydown', onKey);
    };
  }, [onLeave]);

  // On a slow connection the result can come after the off. The race then starts a little later on this screen,
  // instead of leaving the dogs in the traps and jumping ahead.
  const late = useRef(0);
  const [shownLate, setShownLate] = useState(0);
  const here = room.result !== null;
  const waiting = useRef(!here);
  const started = room.startsAt + START_DELAY * 1000;
  useLayoutEffect(() => {
    if (!here || !waiting.current) return;
    waiting.current = false;
    late.current = Math.min(Math.max(0, (serverTime() - started) / 1000 - READY), MOST_LATE);
    setShownLate(late.current);
  }, [here, serverTime, started]);
  const clock = useCallback(() => {
    const t = (serverTime() - started) / 1000;
    return waiting.current ? Math.min(t, READY) : t - late.current;
  }, [serverTime, started]);

  const off = started + shownLate * 1000; // when the traps open on screen
  const over = room.settled && here && now >= off + (room.seconds + 0.9) * 1000;
  const bets = [...room.bets].sort((a, b) => Number(b.status === 'WON') - Number(a.status === 'WON'));
  const won = room.bets.reduce((sum, bet) => sum + (bet.status === 'WON' ? bet.paid : 0), 0);

  return (
    <section ref={stage} className="stage" tabIndex={-1} aria-label={`Race ${room.number}`}>
      <RaceTrack
        full live raceId={room.id} runners={room.runners} seconds={room.seconds} result={room.result}
        clock={clock}
        heading={
          <p className="stage-title">
            <strong>Race {room.number}</strong>{' '}
            {now < off ? <>Off in {countdown(off - now)}</> : !here ? 'Waiting for the off' : over ? <>Betting opens in {countdown(room.endsAt - now)}</> : 'They’re off'}
          </p>
        }
        controls={
          <>
            <FullscreenButton dark />
            <button type="button" aria-label="Back to betting" title="Back to betting" onClick={onLeave}>
              <Icon d="M6 6l12 12M18 6L6 18" />
            </button>
          </>
        }
      >
        {over && (
          <div className="podium" role="status">
            {room.result!.order.slice(0, 3).map((trap, i) => (
              <div key={trap}>
                <span>{['1st', '2nd', '3rd'][i]}</span>
                <Trap n={trap} /> <strong>{room.runners[trap - 1].name}</strong>
              </div>
            ))}
            {room.bets.length > 0 && (
              <p className={won > 0 ? 'stage-won' : undefined}>
                {won > 0 ? `Your tickets won ${credits(won)}` : 'None of your tickets won this time.'}
              </p>
            )}
          </div>
        )}
        {room.bets.length > 0 && (
          <ul className="stage-bets" aria-label="Bets on your tickets">
            {bets.slice(0, SHOWN).map((bet) => (
              <li key={bet.id} className={bet.status === 'WON' ? 'stage-won' : undefined}>
                {BET_TYPE[bet.type]} <Trap n={bet.first} small />
                {bet.second !== null && <Trap n={bet.second} small />}
                {bet.status === 'OPEN' ? (
                  <strong>can win {credits(payout(bet.stake, bet.odds))}</strong>
                ) : (
                  <strong>{bet.status === 'WON' ? `won ${credits(bet.paid)}` : 'lost'}</strong>
                )}
              </li>
            ))}
            {room.bets.length > SHOWN && <li>and {room.bets.length - SHOWN} more</li>}
          </ul>
        )}
      </RaceTrack>
    </section>
  );
}
