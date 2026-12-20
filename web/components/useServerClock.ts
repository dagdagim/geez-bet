'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import type { Schedule } from '@/lib/racing';

/** How often an open page looks for changes made by an admin, such as a void race or a notice. */
const LOOK_AGAIN = 15_000;
/** Asking again throws away an answer that is still on its way, so a slow one gets this long. */
const GIVE_UP = 10_000;

/** A race or a Keno draw, as the server last told it. */
type Timed = Schedule & { now: number; settled: boolean; void: boolean; result: unknown };

/** The server's time, ticking locally. Asks for new data when a race or draw changes phase. */
export function useServerClock(room: Timed) {
  const router = useRouter();
  const offset = useRef(-Infinity);
  const asked = useRef(0);
  const [asking, ask] = useTransition();
  const busy = useRef(false);
  busy.current = asking;
  const [now, setNow] = useState(room.now);

  useEffect(() => {
    // Answers take a while to arrive, so each one puts the server's time a little too early. The latest is nearest
    // the truth. Never change it while a race is on, or the dogs would jump.
    const measured = room.now - Date.now();
    const racing = room.now >= room.startsAt && room.now < room.settlesAt;
    if (offset.current === -Infinity || Math.abs(measured - offset.current) > 10_000) offset.current = measured;
    else if (!racing) offset.current = Math.max(offset.current, measured);
    const received = Date.now();
    asked.current = 0;
    const tick = () => {
      const time = Date.now() + offset.current;
      setNow(time);
      const behind =
        time >= room.endsAt ||
        (time >= room.settlesAt && !room.settled) ||
        (time >= room.startsAt && room.result === null && !room.void) ||
        (Date.now() - received > LOOK_AGAIN && !document.hidden);
      if (behind && Date.now() - asked.current > (busy.current ? GIVE_UP : 2000)) {
        asked.current = Date.now();
        ask(() => router.refresh());
      }
    };
    const timer = setInterval(tick, 200);
    return () => clearInterval(timer);
  }, [room, router]);

  return { now, serverTime: useCallback(() => Date.now() + offset.current, []) };
}

export const countdown = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
