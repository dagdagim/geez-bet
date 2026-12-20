'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** Shown while racing is paused. Looks every few seconds for the next race. */
export function Waiting({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => !document.hidden && router.refresh(), 5000);
    return () => clearInterval(timer);
  }, [router]);
  return children;
}
