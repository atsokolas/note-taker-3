export const EDITIONS_ROUTE = '/editions/:id?';

export const roomModules = {
  '/judgment': () => import('../pages/Judgment'),
  '/library': () => import('../pages/Library'),
  '/books': () => import('../pages/Books'),
  '/think': () => import('../pages/ThinkNotes'),
  '/work': () => import('../work/WorkNotes'),
  '/editions': () => import('../pages/EditionsView'),
  '/wiki': () => import('../components/wiki/WikiFrontPage'),
  '/museum': () => import('../pages/MuseumEditor')
};

export const prepareRoom = path => {
  if (navigator.connection?.saveData) return;
  // A speculative download may fail offline. Navigation still gets its own attempt.
  roomModules[path]?.().catch(() => {});
};
