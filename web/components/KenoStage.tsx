'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { credits } from '@/lib/format';
import { BALL_EVERY, DRAWN, FIRST_BALL, hitsOf } from '@/lib/keno-rules';
import { createKenoSound, type KenoSound } from '@/lib/keno-sound';
import type { KenoRoom } from '@/lib/room';
import { languageChoice, soundChoice, type Language } from '@/lib/sound';
import { Ball, couldWin } from './BetPick';
import { FullscreenButton } from './FullscreenButton';
import { Icon } from './Icon';
import { KenoBoard } from './KenoBoard';
import { SoundButton } from './SoundButton';
import { countdown } from './useServerClock';
import { useStage } from './useStage';

const SHOWN = 4; // bets, before "and more"

type Props = { room: KenoRoom; now: number; serverTime: () => number; onLeave: () => void };

/** The draw over the whole window, from the close of betting until the next one opens. */
export function KenoStage({ room, now, serverTime, onLeave }: Props) {
  const stage = useStage(onLeave);
  const sound = useRef<KenoSound>(null);
  const [audible, setAudible] = useState(false);
  const wanted = useSyncExternalStore(soundChoice.subscribe, soundChoice.read, () => true);
  const language = useSyncExternalStore(languageChoice.subscribe, languageChoice.read, (): Language => 'am');
  useEffect(() => {
    sound.current = createKenoSound({
      muted: !soundChoice.read(), language: languageChoice.read(), clock: () => (serverTime() - room.startsAt) / 1000, onAudible: setAudible,
    });
    return () => sound.current?.destroy();
  }, [room.startsAt, serverTime]);
  const started = room.result !== null;
  useEffect(() => {
    if (room.result) sound.current?.setNumbers(room.result);
  }, [room.startsAt, serverTime, started]);
  useEffect(() => sound.current?.setMuted(!wanted), [wanted]);
  useEffect(() => sound.current?.setLanguage(language), [language]);
  const out = Math.max(0, Math.min(DRAWN, Math.floor((now - room.startsAt - FIRST_BALL) / BALL_EVERY) + 1));
  const drawn = room.result?.slice(0, out) ?? [];
  const done = drawn.length === DRAWN;
  const over = done && room.settled;
  const won = room.bets.reduce((sum, bet) => sum + bet.paid, 0);
  const bets = [...room.bets].sort((a, b) => b.paid - a.paid);
  return (
    <section ref={stage} className="stage keno-stage" tabIndex={-1} aria-label={`Keno draw ${room.number}`}>
      <header>
        <p className="stage-title">
          <strong>Keno {room.number}</strong>{' '}
          {now < room.startsAt ? <>Draw in {countdown(room.startsAt - now)}</>
            : over ? <>Betting opens in {countdown(room.endsAt - now)}</>
              : `${drawn.length} of ${DRAWN} numbers`}
        </p>
        <div className="keno-controls">
          <button
            type="button" className="keno-language" title="Language of the voice"
            aria-label={`Voice: ${language === 'am' ? 'Amharic' : 'English'}`}
            onClick={() => languageChoice.set(language === 'am' ? 'en' : 'am')}
          >
            {language === 'am' ? <span lang="am">አማርኛ</span> : 'English'}
          </button>
          <SoundButton audible={audible} onUnlock={() => sound.current?.setMuted(false)} />
          <FullscreenButton dark />
          <button type="button" aria-label="Back to betting" title="Back to betting" onClick={onLeave}>
            <Icon d="M6 6l12 12M18 6L6 18" />
          </button>
        </div>
      </header>
      <KenoBoard drawn={drawn} picked={room.bets.length === 1 ? room.bets[0].picks : []} />
      <div className="keno-side">
        {drawn.length === 0 ? (
          <p className="keno-wait">Betting is closed</p>
        ) : done ? (
          <p className="keno-wait" role="status">
            {!over ? 'All numbers are out' : room.bets.length === 0 ? 'Draw finished' : won > 0 ? `Your tickets won ${credits(won)}` : 'None of your tickets won this time'}
          </p>
        ) : (
          <p className="keno-ball" key={drawn.length}>{drawn.at(-1)}</p>
        )}
        {room.bets.length > 0 && (
          <ul className="stage-bets" aria-label="Bets on your tickets">
            {bets.slice(0, SHOWN).map((bet) => {
              const hits = hitsOf(bet.picks, drawn);
              return (
                <li key={bet.id} className={over && bet.paid > 0 ? 'stage-won' : undefined}>
                  <span className="balls">{bet.picks.map((n) => <Ball key={n} n={n} hit={hits.includes(n)} />)}</span>
                  <strong>{!over ? `can win ${couldWin(bet)}` : bet.paid > 0 ? `won ${credits(bet.paid)}` : 'lost'}</strong>
                </li>
              );
            })}
            {room.bets.length > SHOWN && <li>and {room.bets.length - SHOWN} more</li>}
          </ul>
        )}
      </div>
    </section>
  );
}
