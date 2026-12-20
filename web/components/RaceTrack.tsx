'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { callRace, voiceOf } from '@/lib/commentary';
import clips from '@/lib/commentary-clips.json';
import { planRace } from '@/lib/race-plan';
import { createRaceSound, preloadSound, type RaceSound } from '@/lib/race-sound';
import { createRaceView, preloadPictures, type RaceView } from '@/lib/race-view';
import type { RaceResult } from '@/lib/racing';
import { Icon } from './Icon';
import { Board, TrapList } from './Trap';

type Runners = { trap: number; name: string }[];
type Props = {
  raceId: number;
  runners: Runners;
  seconds: number;
  /** Dogs wait in the traps until there is a result to run to. */
  result: RaceResult | null;
  /** Seconds since the traps opened on screen. Negative before that. */
  clock: () => number;
  /** Changes when the same race is to be run again. */
  run?: number;
  /** Crowd noise before and after the race too. */
  live?: boolean;
  /** Fills whatever it is put in, with the dogs' names beside the running order. */
  full?: boolean;
  /** Above the running order. */
  heading?: React.ReactNode;
  /** More buttons after zoom and sound. */
  controls?: React.ReactNode;
  /** Along the bottom. */
  children?: React.ReactNode;
};

const ZOOMS = [1, 1.3, 1.65, 2.1];

// The sound choice is kept in the browser and shared by every track on the page.
const listeners = new Set<() => void>();
const soundChoice = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  read: () => localStorage.getItem('sound') !== 'off',
  set(on: boolean) {
    localStorage.setItem('sound', on ? 'on' : 'off');
    listeners.forEach((listener) => listener());
  },
};

const lessMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Fetches the pictures and recordings for a race that is about to be shown. */
export function prepareRace(runners: Runners) {
  preloadPictures();
  if (soundChoice.read() && !lessMotion()) preloadSound(runners.map((r) => voiceOf(r, clips)));
}

export function RaceTrack({
  raceId, runners, seconds, result, clock, run = 0, live = false, full = false, heading, controls, children,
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

  useEffect(() => {
    const now = () => time.current();
    const still = lessMotion();
    view.current = createRaceView(canvas.current!, {
      traps: runners.map((r) => r.trap),
      seconds,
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
        names: runners.map((r) => voiceOf(r, clips)),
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
  }, [raceId, run, seconds, live]);

  const started = result !== null;
  useEffect(() => {
    if (!result) return;
    const race = planRace(result, seconds);
    lines.current = callRace(race, new Map(runners.map((r) => [r.trap, voiceOf(r, clips)])), clips);
    view.current?.setResult(result);
    sound.current?.setRace(lines.current, seconds, race.last);
  }, [raceId, run, started, seconds, live]);

  useEffect(() => sound.current?.setMuted(!wanted), [wanted]);

  useEffect(() => view.current?.setZoom(ZOOMS[zoom]), [zoom, raceId, run, seconds, live]);

  return (
    <div className={full ? 'track track-full' : 'track'}>
      <canvas ref={canvas} role="img" aria-label="Six greyhounds racing on a floodlit sand track" />
      <div className="track-info">
        {heading}
        {order.length > 0 && (
          <div className="track-order">
            {full ? (
              <Board order={order} names={new Map(runners.map((r) => [r.trap, r.name]))} />
            ) : (
              <TrapList order={order} label="Running order, leader first" />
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
        <button
          type="button" data-sound aria-label="Sound" aria-pressed={audible}
          title={audible ? 'Turn sound off' : 'Turn sound on'}
          onClick={() => {
            // Sound can be wanted but still held back by the browser. The click itself sets it free.
            soundChoice.set(!audible);
            if (!audible) sound.current?.setMuted(false);
          }}
        >
          <Icon d={audible ? 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11' : 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5'} />
        </button>
        {controls}
      </div>
    </div>
  );
}
