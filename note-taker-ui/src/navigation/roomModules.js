export const EDITIONS_ROUTE = '/editions/:id?';

export const roomModules = {
  '/judgment': () => import('../pages/Judgment'),
  '/library': () => import('../pages/Library'),
  '/books': () => import('../pages/Books'),
  '/think': () => import('../pages/ThinkNotes'),
  '/work': () => import('../work/WorkNotes'),
  '/editions': () => import('../pages/EditionsView'),
  '/forum': () => import('../pages/Forum'),
  '/wiki': () => import('../components/wiki/WikiFrontPage'),
  '/museum': () => import('../pages/MuseumEditor')
};

// Once a signed-in room has painted, use idle time to fetch the other
// navigation chunks one at a time. This never requests the reader's data.
export const prepareNavigation = current => {
  const connection = navigator.connection;
  if (connection?.saveData || /2g|3g/.test(connection?.effectiveType) || navigator.onLine === false) return;
  const remaining = Object.keys(roomModules).filter(path => path !== current);
  let stopped = false;
  let timer;
  let idle;
  const schedule = () => {
    if (stopped || !remaining.length) return;
    timer = window.setTimeout(() => {
      if (document.visibilityState !== 'visible') return;
      const next = () => {
        if (!stopped) roomModules[remaining.shift()]().then(schedule, () => {});
      };
      if (window.requestIdleCallback) idle = window.requestIdleCallback(next);
      else next();
    }, 1200);
  };
  schedule();
  return () => { stopped = true; window.clearTimeout(timer); window.cancelIdleCallback?.(idle); };
};

export const prepareRoom = path => {
  if (navigator.connection?.saveData) return;
  // A speculative download may fail offline. Navigation still gets its own attempt.
  roomModules[path]?.().catch(() => {});
};
