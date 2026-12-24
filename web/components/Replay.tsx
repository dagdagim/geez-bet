'use client';

import { useRef, useState } from 'react';
import type { RaceResult } from '@/lib/racing';
import type { Sport } from '@/lib/sports';
import { RaceTrack } from './RaceTrack';

type Props = {
  sport: Sport;
  raceId: number;
  runners: { trap: number; name: string }[];
  seconds: number;
  pace: number;
  result: RaceResult;
};

/** Seconds shown before the traps open. */
const LEAD_IN = 5.4;

export function Replay(props: Props) {
  const [plays, setPlays] = useState(0);
  const startedAt = useRef(0);
  return (
    <>
      <RaceTrack {...props} run={plays} result={plays > 0 ? props.result : null} 
        clock={() => (plays > 0 ? (performance.now() - startedAt.current) / 1000 - LEAD_IN : -Infinity)}
      />
      <button type="button" className="button" onClick={() => {
        startedAt.current = performance.now();
        setPlays(plays + 1);
      }}>
        {plays > 0 ? 'Play again' : 'Play race'}
      </button>
    </>
  );
}
