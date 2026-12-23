'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { BALL_EVERY, DRAWN, FIRST_BALL, letterOf, linesDone } from '@/lib/bingo-rules';
import { createBingoSound, type BingoSound } from '@/lib/bingo-sound';
import { credits } from '@/lib/format';
import type { BingoRoom } from '@/lib/room';
import { soundChoice } from '@/lib/sound';
import { couldWin } from './BetPick';
import { BingoBoard } from './BingoBoard';
import { BingoCard } from './BingoCard';
import { FullscreenButton } from './FullscreenButton';
import { Icon } from './Icon';
import { SoundButton } from './SoundButton';
import { countdown } from './useServerClock';
import { useStage } from './useStage';

const SHOWN = 3; // cards, before "and more"

/** A ball with its letter, in the letter's colour. */
export const BingoBall = ({ n }: { n: number }) => <span className={`ball bingo-ball-${letterOf(n)}`}>{n}</span>;

type Props = { room: BingoRoom; now: number; serverTime: () => number; onLeave: () => void };

/** The draw over the whole window, from the close of betting until the next one opens. */
export function BingoStage({ room, now, serverTime, onLeave }: Props) {
  const stage = useStage(onLeave);
  const sound = useRef<BingoSound>(null);
  const [audible, setAudible] = useState(false);
  const wanted = useSyncExternalStore(soundChoice.subscribe, soundChoice.read, () => true);
  useEffect(() => {
    sound.current = createBingoSound({
      muted: !soundChoice.read(), clock: () => (serverTime() - room.startsAt) / 1000, onAudible: setAudible,
    });
    return () => sound.current?.destroy();
  }, [room.startsAt, serverTime]);
  const started = room.result !== null;
  useEffect(() => {
    if (room.result) sound.current?.setNumbers(room.result);
  }, [room.startsAt, serverTime, started]);
  useEffect(() => sound.current?.setMuted(!wanted), [wanted]);
  const out = Math.max(0, Math.min(DRAWN, Math.floor((now - room.startsAt - FIRST_BALL) / BALL_EVERY) + 1));
  const drawn = room.result?.slice(0, out) ?? [];
  const done = drawn.length === DRAWN;
  const over = done && room.settled;
  const won = room.bets.reduce((sum, bet) => sum + bet.paid, 0);
  const latest = drawn.at(-1);
  // The cards with the most lines first, as the draw goes.
  const bets = room.bets
    .map((bet) => ({ bet, lines: linesDone(bet.grid, drawn).length }))
    .sort((a, b) => b.lines - a.lines || b.bet.paid - a.bet.paid);
  return (
    <section ref={stage} className="stage bingo-stage" tabIndex={-1} aria-label={`Bingo draw ${room.number}`}>
      <header>
        <p className="stage-title">
          <strong>Bingo {room.number}</strong>{' '}
          {now < room.startsAt ? <>Draw in {countdown(room.startsAt - now)}</>
            : over ? <>Betting opens in {countdown(room.endsAt - now)}</>
              : `${drawn.length} of ${DRAWN} balls`}
        </p>
        <div className="keno-controls">
          <SoundButton audible={audible} onUnlock={() => sound.current?.setMuted(false)} />
          <FullscreenButton dark />
          <button type="button" aria-label="Back to betting" title="Back to betting" onClick={onLeave}>
            <Icon d="M6 6l12 12M18 6L6 18" />
          </button>
        </div>
      </header>
      <BingoBoard drawn={drawn} />
      <div className="bingo-side">
        {drawn.length === 0 ? (
          <p className="keno-wait">Betting is closed</p>
        ) : done ? (
          <p className="keno-wait" role="status">
            {!over ? 'All 35 balls are out' : room.bets.length === 0 ? 'Draw finished' : won > 0 ? `Your cards won ${credits(won)}` : 'None of your cards won this time'}
          </p>
        ) : (
          latest !== undefined && (
            <p className={`bingo-called bingo-ball-${letterOf(latest)}`} key={drawn.length}>
              <span>{letterOf(latest)}</span>{latest}
            </p>
          )
        )}
        {room.bets.length > 0 && (
          <ul className="bingo-stage-cards" aria-label="Cards on your tickets">
            {bets.slice(0, SHOWN).map(({ bet }) => (
              <li key={bet.id} className={over && bet.paid > 0 ? 'stage-won' : undefined}>
                <BingoCard card={bet.card} grid={bet.grid} drawn={drawn} size="small" />
                <strong>{!over ? `can win ${couldWin(bet)}` : bet.paid > 0 ? `won ${credits(bet.paid)}` : 'lost'}</strong>
              </li>
            ))}
            {room.bets.length > SHOWN && <li>and {room.bets.length - SHOWN} more cards</li>}
          </ul>
        )}
      </div>
    </section>
  );
}
