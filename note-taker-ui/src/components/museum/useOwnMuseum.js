import { useEffect, useState } from 'react';
import { getStoredAuthScope } from '../../system/authScopedSnapshotCache';
import { onOwnMuseum, readOwnMuseum } from '../../api/museum';

const UNREAD = Object.freeze({ museum: null, kept: [] });

/** Your museum and the kept things not yet on it, kept current as pieces are hung anywhere. */
export default function useOwnMuseum(trigger) {
  const [state, setState] = useState(null);
  useEffect(() => {
    const owner = getStoredAuthScope();
    let initial = true;
    const show = data => {
      initial = false;
      if (owner === getStoredAuthScope()) setState(data);
    };
    let stop;
    const menu = trigger?.current?.closest('details');
    const start = () => {
      stop = onOwnMuseum(show);
      // A change to the wall can overtake the first request.
      readOwnMuseum().catch(() => UNREAD).then(data => { if (initial) show(data); });
    };
    if (menu && !menu.open) menu.addEventListener('toggle', start, { once: true });
    else start();
    return () => {
      initial = false;
      menu?.removeEventListener('toggle', start);
      stop?.();
    };
  }, [trigger]);
  return state;
}
