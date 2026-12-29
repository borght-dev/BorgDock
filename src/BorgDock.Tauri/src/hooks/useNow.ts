import { useEffect, useState } from 'react';

/** The current time, read again every `everyMs`: for countdowns and "N min ago". */
export function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(timer);
  }, [everyMs]);
  return now;
}

const MINUTE_MS = 60_000;

/**
 * Now, to the minute, for lists that tell ages: every row gets the same time
 * and it moves on once a minute. Don't call `minuteNow()` in a component
 * instead: the React Compiler keeps what it returned at the first render.
 */
export function useMinuteNow(): number {
  return Math.floor(useNow(MINUTE_MS) / MINUTE_MS) * MINUTE_MS;
}
