'use client';

import { useEffect, useRef } from 'react';
import { createSpinView, preloadWheel, type SpinScene, type SpinView } from '@/lib/spin-view';
import { colourOf } from '@/lib/spin-rules';

type Props = SpinScene & { clock: () => number; className?: string };

/** The wheel, turning. During a spin the ball rolls round it; between spins it lies where it last stopped. */
export function SpinWheel({ spin, resting, clock, className }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<SpinView>(null);
  useEffect(() => {
    preloadWheel();
    view.current = createSpinView(canvas.current!, clock);
    return () => view.current?.destroy();
  }, [clock]);
  const id = spin?.id, result = spin?.result, startsAt = spin?.startsAt;
  useEffect(() => {
    view.current?.set({ spin: id === undefined ? null : { id, result: result!, startsAt: startsAt! }, resting });
  }, [id, result, startsAt, resting]);
  const said = resting === null ? 'The wheel is turning.' : `The ball lies on ${resting} ${colourOf(resting)}.`;
  return <canvas ref={canvas} className={className ? `spin-wheel ${className}` : 'spin-wheel'} role="img" aria-label={said} />;
}
