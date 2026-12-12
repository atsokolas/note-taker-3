import React, { lazy, Suspense, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { listEditions } from '../api/editions';
import { roomModules } from '../navigation/roomModules';
import RouteLoadingFallback from '../layout/RouteLoadingFallback';

const EditionsView = lazy(roomModules['/editions']);

/* Keep the stand mounted while reading. Refresh on the way back, each
   visible minute and on return to the tab. */
const useStand = (reading) => {
  const [editions, setEditions] = useState(null);
  const [error, setError] = useState('');
  const loadOnEntry = !reading || !editions;

  useEffect(() => {
    let active = true;
    let loading = false;
    const refresh = async ({ first = false } = {}) => {
      if (loading || (!first && document.visibilityState !== 'visible')) return;
      loading = true;
      try {
        const rows = await listEditions({ limit: 500, open: 'newest' });
        if (active) { setEditions(rows); setError(''); }
      } catch (_error) {
        /* A failed refresh keeps the paper readable; only a first load says so. */
        if (active && first) setError('Your papers did not open. Please try again.');
      } finally {
        loading = false;
      }
    };
    if (loadOnEntry) refresh({ first: true });
    const interval = window.setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [loadOnEntry]);

  return { editions, error };
};

// Start the index alongside the layout download. An issue never waits on the index.
export default function Editions() {
  const { id } = useParams();
  const stand = useStand(Boolean(id));
  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <EditionsView key={id} id={id} {...stand} />
    </Suspense>
  );
}
