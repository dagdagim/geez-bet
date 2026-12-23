'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { credits } from '@/lib/format';
import type { SpinRoom } from '@/lib/room';
import { languageChoice, soundChoice, type Language } from '@/lib/sound';
import { createSpinSound, type SpinSound } from '@/lib/spin-sound';
import { colourOf, numbersOf } from '@/lib/spin-rules';
import { planSpin } from '@/lib/spin-view';
import { couldWin, SpotChip } from './BetPick';
import { FullscreenButton } from './FullscreenButton';
import { Icon } from './Icon';
import { SoundButton } from './SoundButton';
import { SpinWheel } from './SpinWheel';
import { countdown } from './useServerClock';
import { useStage } from './useStage';

const SHOWN = 5; // bets, before "and more"

type Props = { room: SpinRoom; now: number; serverTime: () => number; onLeave: () => void };

/** The spin over the whole window, from the close of betting until the next one opens. */
export function SpinStage({ room, now, serverTime, onLeave }: Props) {
  const stage = useStage(onLeave);
  const sound = useRef<SpinSound>(null);
  const [audible, setAudible] = useState(false);
  const wanted = useSyncExternalStore(soundChoice.subscribe, soundChoice.read, () => true);
  const language = useSyncExternalStore(languageChoice.subscribe, languageChoice.read, (): Language => 'am');
  const path = useMemo(() => (room.result === null ? null : planSpin(room.id, room.result, room.startsAt)), [room.id, room.result, room.startsAt]);
  useEffect(() => {
    sound.current = createSpinSound({
      muted: !soundChoice.read(), language: languageChoice.read(), clock: () => (serverTime() - room.startsAt) / 1000, onAudible: setAudible,
    });
    return () => sound.current?.destroy();
  }, [room.startsAt, serverTime]);
  useEffect(() => sound.current?.setSpin(path && room.result !== null ? { path, result: room.result } : null), [path, room.result]);
  useEffect(() => sound.current?.setMuted(!wanted), [wanted]);
  useEffect(() => sound.current?.setLanguage(language), [language]);

  const t = (now - room.startsAt) / 1000;
  const stopped = path !== null && t >= path.rest;
  const over = stopped && room.settled;
  const result = stopped ? room.result : null;
  const won = room.bets.reduce((sum, bet) => sum + bet.paid, 0);
  const bets = [...room.bets].sort((a, b) => b.paid - a.paid);
  const history = [...(result === null ? [] : [{ id: room.id, result }]), ...room.before.filter((spin) => !spin.void)].slice(0, 12);
  return (
    <section ref={stage} className="stage spin-stage" tabIndex={-1} aria-label={`Spin ${room.number}`}>
      <header>
        <p className="stage-title">
          <strong>Spin {room.number}</strong>{' '}
          {now < room.startsAt ? 'No more bets'
            : !stopped ? 'The ball is rolling'
              : over ? <>Betting opens in {countdown(room.endsAt - now)}</> : 'The ball has stopped'}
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
      <div className="spin-stage-wheel">
        <SpinWheel
          spin={room.result === null ? null : { id: room.id, result: room.result, startsAt: room.startsAt }}
          resting={room.before[0]?.void === false ? room.before[0].result : null} clock={serverTime}
        />
      </div>
      <div className="spin-side">
        {result === null ? (
          <p className="keno-wait">{now < room.startsAt ? 'Betting is closed' : 'Round it goes…'}</p>
        ) : (
          <p className={`spin-result spin-${colourOf(result)}`} role="status" key={result}>
            <span>{result}</span>
            <small>{result === 0 ? 'Zero' : colourOf(result) === 'red' ? 'Red' : 'Black'}</small>
          </p>
        )}
        <ol className="spin-history" aria-label="Latest numbers, newest first">
          {history.map((spin) => <li key={spin.id} className={`spin-${colourOf(spin.result)}`}>{spin.result}</li>)}
        </ol>
        {room.bets.length > 0 && (
          <ul className="stage-bets" aria-label="Bets on your tickets">
            {over && <li className={won > 0 ? 'stage-won' : undefined}><strong>{won > 0 ? `Your tickets won ${credits(won)}` : 'None of your tickets won this time'}</strong></li>}
            {bets.slice(0, SHOWN).map((bet) => {
              const hit = result !== null && numbersOf(bet.spot).includes(result);
              return (
                <li key={bet.id} className={result !== null && hit ? 'stage-won' : undefined}>
                  <SpotChip spot={bet.spot} />
                  <strong>
                    {result === null ? `can win ${couldWin(bet)}` : hit ? `wins ${couldWin(bet)}` : 'lost'}
                  </strong>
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
