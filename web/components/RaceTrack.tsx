'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { callRace, voiceOf } from '@/lib/commentary';
import { planRace } from '@/lib/race-plan';
import { CLIPS, createRaceSound, preloadSound, type RaceSound } from '@/lib/race-sound';
import { createRaceView, preloadPictures, type RaceView } from '@/lib/race-view';
import type { RaceResult } from '@/lib/racing';
import { soundChoice } from '@/lib/sound';
import { numberOf, type Sport } from '@/lib/sports';
import { Icon } from './Icon';
import { SoundButton } from './SoundButton';
import { Board, TrapList } from './Trap';

type Runners = { trap: number; number?: number; name: string }[];
type Props = {
  sport: Sport;
  raceId: number;
  runners: Runners;
  seconds: number;
  /** Running speed in percent. */
  pace: number;
  /** They wait in the traps until there is a result to run to. */
  result: RaceResult | null;
  /** Seconds since the traps opened on screen. Negative before that. */
  clock: () => number;
  /** Changes when the same race is to be run again. */
  run?: number;
  /** Crowd noise before and after the race too. */
  live?: boolean;
  /** Fills whatever it is put in, with the names beside the running order. */
  full?: boolean;
  /** Above the running order. */
  heading?: React.ReactNode;
  /** More buttons after zoom and sound. */
  controls?: React.ReactNode;
  /** Along the bottom. */
  children?: React.ReactNode;
};

const LOOKS_LIKE: Record<Sport, string> = {
  dogs: 'Six greyhounds racing on a floodlit sand track',
  horses: 'Horses and jockeys racing on floodlit grass',
  motorbikes: 'Six riders racing motorbikes on a floodlit circuit',
  cars: 'Six racing cars on a floodlit circuit',
};
const ZOOMS = [1, 1.3, 1.65, 2.1];

const lessMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Fetches the pictures and recordings for a race that is about to be shown. */
export function prepareRace(sport: Sport, runners: Runners) {
  preloadPictures(sport, runners.map(numberOf));
  if (soundChoice.read() && !lessMotion()) preloadSound(sport, runners.map((r) => voiceOf(sport, r, CLIPS[sport])));
}

export function RaceTrack({
  sport, raceId, runners, seconds, pace, result, clock, run = 0, live = false, full = false, heading, controls, children,
}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<RaceView>(null);
  const sound = useRef<RaceSound>(null);
  const time = useRef(clock);
  time.current = clock;
  const [order, setOrder] = useState<number[]>([]);
  const [caption, setCaption] = useState('');
  const [zoom, setZoom] = useState(0);
  const [audible, setAudible] = useState(false);
  const wanted = useSyncExternalStore(soundChoice.subscribe, soundChoice.read, () => true);
  const lines = useRef<ReturnType<typeof callRace>>([]);
  const shown = (trap: number) => numberOf(runners[trap - 1]);

  useEffect(() => {
    const now = () => time.current();
    const still = lessMotion();
    view.current = createRaceView(canvas.current!, {
      sport,
      traps: runners.map((r) => r.trap),
      numbers: runners.map(numberOf),
      seconds,
      pace,
      clock: now,
      still,
      onOrder: setOrder,
      onTime: (t) => {
        const line = lines.current.find((l) => t >= l.at && t < l.at + l.seconds + 0.6);
        setCaption(line?.text ?? '');
      },
    });
    // With nothing moving on screen, the race is not called either.
    if (!still) {
      sound.current = createRaceSound({
        sport,
        names: runners.map((r) => voiceOf(sport, r, CLIPS[sport])),
        muted: !soundChoice.read(),
        clock: now,
        ambient: live,
        onAudible: setAudible,
      });
    }
    return () => {
      view.current?.destroy();
      sound.current?.destroy();
      view.current = sound.current = null;
      lines.current = [];
      setOrder([]);
      setCaption('');
    };
    // Runners never change for a race, so its id and run are enough.
  }, [raceId, run, seconds, pace, live]);

  const started = result !== null;
  useEffect(() => {
    if (!result) return;
    const race = planRace(sport, result, seconds, pace);
    const clips = CLIPS[sport];
    lines.current = callRace(race, new Map(runners.map((r) => [r.trap, voiceOf(sport, r, clips)])), clips);
    view.current?.setResult(result);
    sound.current?.setRace(lines.current, seconds, race.last);
  }, [raceId, run, started, seconds, pace, live]);

  useEffect(() => sound.current?.setMuted(!wanted), [wanted]);

  useEffect(() => view.current?.setZoom(ZOOMS[zoom]), [zoom, raceId, run, seconds, pace, live]);

  return (
    <div className={full ? 'track track-full' : 'track'}>
      <canvas ref={canvas} role="img" aria-label={LOOKS_LIKE[sport]} />
      <div className="track-info">
        {heading}
        {order.length > 0 && (
          <div className="track-order">
            {full ? (
              <Board order={order.map(shown)} sport={sport} names={new Map(runners.map((r) => [numberOf(r), r.name]))} />
            ) : (
              <TrapList order={order.map(shown)} sport={sport} label="Running order, leader first" />
            )}
          </div>
        )}
        {caption && !full && <p className="track-caption">{caption}</p>}
      </div>
      {full && (
        <div className="track-foot">
          {caption && <p className="track-caption">{caption}</p>}
          {children}
        </div>
      )}
      <div className="track-controls">
        <button type="button" aria-label="Zoom out" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}>
          <Icon d="M5 12h14" />
        </button>
        <button
          type="button" aria-label="Zoom in" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)}
        >
          <Icon d="M5 12h14M12 5v14" />
        </button>
        <SoundButton audible={audible} onUnlock={() => sound.current?.setMuted(false)} />
        {controls}
      </div>
    </div>
  );
}
