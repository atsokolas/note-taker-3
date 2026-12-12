import React, { lazy, Suspense, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { readEditions } from '../components/editions/editionPages';
import { getEditionScope, getStoredAuthScope } from '../system/authScopedSnapshotCache';
import { getCached, setCached } from '../utils/cache';
import { roomModules } from '../navigation/roomModules';
import RouteLoadingFallback from '../layout/RouteLoadingFallback';

const LazyEditionsView = lazy(roomModules['/editions']);
const REFRESH_MS = 60_000;
const LAST_STAND = 'editions:last-stand';

/* Keep the stand mounted while reading. Refresh on the way back, each
   visible minute and on return to the tab. */
const useStand = (reading) => {
  // A direct issue starts with its own request, even when a stand is cached.
  const [stand, setStand] = useState(() => reading ? null : getCached(LAST_STAND));
  const account = getStoredAuthScope();
  const scope = getEditionScope();
  // Keep the run for previous/next navigation. A stale finding must never
  // seed another issue, even before the stand finishes refreshing.
  const editions = stand?.scope === scope ? stand.rows
    : reading && stand?.account === account ? stand.rows.map(row => ({ ...row, items: undefined })) : null;
  const [error, setError] = useState('');
  const loadOnEntry = !reading || !stand;

  useEffect(() => {
    let active = true;
    let loading = false;
    const refresh = async ({ first = false } = {}) => {
      if (loading || (!first && document.visibilityState !== 'visible')) return;
      loading = true;
      try {
        const rows = await readEditions();
        if (!active || account !== getStoredAuthScope()) return;
        // A write during this read changes scope. Rendering the tagged
        // response then starts a fresh read without showing stale results.
        const next = { account, scope, rows };
        if (scope === getEditionScope()) setCached(LAST_STAND, next, { ttlMs: REFRESH_MS });
        setStand(next);
        setError('');
      } catch (_error) {
        /* A failed refresh keeps the paper readable; only a first load says so. */
        if (active && first && account === getStoredAuthScope()) setError('Your papers did not open. Please try again.');
      } finally {
        loading = false;
      }
    };
    if (loadOnEntry) refresh({ first: true });
    const interval = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [account, scope, loadOnEntry]);

  return { editions, error };
};

// Start the index alongside the layout download. An issue never waits on the index.
export default function Editions({ View = LazyEditionsView }) {
  const { id } = useParams();
  const stand = useStand(Boolean(id));
  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <View key={id} id={id} {...stand} />
    </Suspense>
  );
}
