import React, { lazy, Suspense, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useEdition } from '../components/editions/editionReadingState';
import { readEditions, standPage } from '../components/editions/editionPages';
import { getEditionScope, getStoredAuthScope } from '../system/authScopedSnapshotCache';
import { getCached, setCached } from '../utils/cache';
import { roomModules } from '../navigation/roomModules';
import RouteLoadingFallback from '../layout/RouteLoadingFallback';

const LazyEditionsView = lazy(roomModules['/editions']);
const REFRESH_MS = 60_000;
const LAST_STAND = 'editions:last-stand';

/* Keep the stand mounted while reading. Refresh on the way back, each
   visible minute and on return to the tab. */
const useStand = (reading, page) => {
  // A direct issue starts with its own request, even when a stand is cached.
  const [stand, setStand] = useState(() => reading ? null : getCached(LAST_STAND));
  const account = getStoredAuthScope();
  const scope = getEditionScope();
  // The front page already contains everything we need to hang the covers.
  const open = page === 'covers' && stand?.open === 'front' && stand.scope === scope ? 'front' : page;
  // Keep the run for previous/next navigation. A stale finding must never
  // seed another issue, even before the stand finishes refreshing.
  // Keep the rack and its paper editor mounted while the front page loads.
  const onRack = stand?.scope === scope && stand.open === 'covers' && open === 'front';
  const usable = stand?.scope === scope && (reading || onRack || stand.open === open);
  const editions = usable ? stand.rows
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
        const rows = await readEditions(null, open);
        if (!active || account !== getStoredAuthScope()) return;
        // A write during this read changes scope. Rendering the tagged
        // response then starts a fresh read without showing stale results.
        const next = { account, scope, open, rows };
        if (!reading && scope === getEditionScope()) setCached(LAST_STAND, next, { ttlMs: REFRESH_MS });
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
  }, [account, scope, loadOnEntry, open, reading]);

  return { editions, error: open === stand?.open && usable ? '' : error, onRack };
};

// Start the index alongside the layout download. An issue never waits on the index.
export default function Editions({ View = LazyEditionsView }) {
  const { id } = useParams();
  const [params] = useSearchParams();
  const [view, setView] = useEdition('stand', 'view');
  const reading = Boolean(id) && params.get('power') !== '1';
  const { onRack, ...stand } = useStand(reading, reading ? 'directory' : standPage(params, view));
  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <View key={id} id={id} {...stand} view={onRack ? 'stand' : view} setView={setView} />
    </Suspense>
  );
}
