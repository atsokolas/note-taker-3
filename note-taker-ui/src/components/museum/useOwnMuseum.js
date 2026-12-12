import { useEffect, useState } from 'react';
import { getStoredAuthScope } from '../../system/authScopedSnapshotCache';
import { onOwnMuseum, readOwnMuseum } from '../../api/museum';

const UNREAD = Object.freeze({ museum: null, kept: [] });

/** Your museum and the kept things not yet on it, kept current as pieces are hung anywhere. */
export default function useOwnMuseum() {
  const [state, setState] = useState(null);
  useEffect(() => {
    const owner = getStoredAuthScope();
    let initial = true;
    const show = data => {
      initial = false;
      if (owner === getStoredAuthScope()) setState(data);
    };
    const stop = onOwnMuseum(show);
    // A change to the wall can overtake the first request.
    readOwnMuseum().catch(() => UNREAD).then(data => { if (initial) show(data); });
    return () => { initial = false; stop(); };
  }, []);
  return state;
}
