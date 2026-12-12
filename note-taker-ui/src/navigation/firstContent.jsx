import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

const MAX_WAIT_MS = 3000;
const FirstPaint = createContext(null);

export const scheduleAfterFirstPaint = (callback) => {
  let frame = 0;
  let idle = 0;
  let timeout = 0;
  let fallback = 0;
  let didRun = false;
  const runCallback = () => {
    if (didRun) return;
    didRun = true;
    if (fallback) window.clearTimeout(fallback);
    callback();
  };
  const run = () => {
    if (typeof window.requestIdleCallback === 'function') {
      idle = window.requestIdleCallback(runCallback, { timeout: 250 });
      return;
    }
    timeout = window.setTimeout(runCallback, 0);
  };
  if (typeof window.requestAnimationFrame === 'function') frame = window.requestAnimationFrame(run);
  else timeout = window.setTimeout(runCallback, 0);
  fallback = window.setTimeout(runCallback, MAX_WAIT_MS);
  return () => {
    if (frame && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame);
    if (idle && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idle);
    if (timeout) window.clearTimeout(timeout);
    if (fallback) window.clearTimeout(fallback);
  };
};

// Wait once per signed-in startup. An unreported route, a stalled request
// or a suspended tab must never hold back storage and sync warnings forever.
export function FirstPage({ children }) {
  const [ready, setReady] = useState(false);
  const release = useCallback(() => setReady(true), []);
  useEffect(() => {
    if (ready) return;
    const deadline = window.setTimeout(release, MAX_WAIT_MS);
    return () => window.clearTimeout(deadline);
  }, [ready, release]);
  return <FirstPaint.Provider value={ready ? null : release}>{children}</FirstPaint.Provider>;
}

export function useFirstContent(visible) {
  const release = useContext(FirstPaint);
  const ready = Boolean(visible);
  useEffect(() => {
    if (ready && release) return scheduleAfterFirstPaint(release);
  }, [ready, release]);
}

export const useBackgroundReady = () => useContext(FirstPaint) === null;
