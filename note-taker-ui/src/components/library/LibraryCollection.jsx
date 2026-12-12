import { useFirstContent } from '../../navigation/firstContent';
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from 'react';
import { Link } from 'react-router-dom';
import { getLibraryCollectionTraces } from '../../api/libraryCollection';
import {
  collectionFilters, firstPageSize, FIRST_BROWSE_SIZE, getSaved, MAX_RESTORED_ROWS, PAGE_LIMIT, PAGE_SIZE,
  readCollectionPage, restoredCount, returnKey
} from './collectionPage';
import LibrarySourcePeek, { sourceDestination } from './LibrarySourcePeek';
import { LibraryMenu } from './LibraryActions';
import { EmptyState, PageHeader } from '../ui';
import { SHELVES, sourceLabel } from './libraryColumnModel';
import {
  buildEvergreenIndex,
  evergreenHref,
  EVERGREEN_KIND_LABEL
} from '../../pages/evergreenModel';
import { getCached, setCached } from '../../utils/cache';
import { getLibraryScope, getStoredAuthScope } from '../../system/authScopedSnapshotCache';
import { beginArticleDrag } from '../../pages/dragGrammar';
import { sourceTitle } from '../../utils/sourceDisplayText';
import { hasWaitedLong, tonightFrom, waitingSince } from './nightstand';
import Pencil from '../pencil/Pencil';
import { inkPencil } from '../../api/pencil';

// What an empty shelf says, where it has something of its own to say.
const QUIET = {
  'set-aside': 'A clear desk.',
  'for-now': 'Nothing read lately. What you save, read or mark stays here for a fortnight.',
  underneath: 'Nothing has sunk yet. What you read stays on For now for a fortnight first.'
};
const LABELS = {
  unfiled: 'Unfiled',
  ...Object.fromEntries(SHELVES)
};
const MATCH_LABELS = {
  title: 'In the title',
  thought: 'In your note',
  passage: 'In a highlight',
  body: 'In the text',
  record: 'In the details'
};
const TRACE_LABELS = {
  thought: 'Your thought',
  continue: 'Continue',
  passage: 'Marked passage'
};
const SORT_OPTIONS = [
  { value: 'recent', label: 'Recently saved' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'title', label: 'Title A–Z' }
];
const scrollerFor = (node) => {
  let parent = node?.parentElement;
  while (
    parent &&
    !(
      parent.scrollHeight > parent.clientHeight &&
      /(auto|scroll)/.test(getComputedStyle(parent).overflowY)
    )
  )
    parent = parent.parentElement;
  return parent || window;
};
const LAST_COLLECTION = 'library:last';
const scrollTopFor = node => {
  const scroller = scrollerFor(node);
  return scroller === window ? window.scrollY : scroller.scrollTop;
};
export default function LibraryCollection({
  scope,
  revision = 0,
  folderId,
  folderName,
  query,
  sort = 'recent',
  onQueryChange,
  onSortChange,
  showSuppressed,
  onSelectArticle,
  onPlace,
  onMove,
  keptPages,
  letGo,
  onUndoLetGo,
  tools,
  shelves,
  capture,
  readingRoom,
  writers
}) {
  const root = useRef(null),
    request = useRef(0),
    firstRequest = useRef(0),
    search = useRef(null);
  const minimum = firstPageSize(scope, query);
  const filters = collectionFilters(scope, folderId, query, sort, showSuppressed);
  const storageKey = returnKey(filters);
  const identity = `${getStoredAuthScope()}:${filters}`;
  const [initial] = useState(() => {
    const last = storageKey && getCached(LAST_COLLECTION);
    return last?.state?.identity === identity && last.state.libraryScope === getLibraryScope()
      ? last : { place: getSaved(storageKey) };
  });
  const [state, setState] = useState(initial.state || {
    items: [],
    loading: true,
    total: 0,
    nextOffset: null,
    error: ''
  });
  const [peekId, setPeekId] = useState(initial.place.peekId ?? null);
  const [returned, setReturned] = useState('');
  const [released, setReleased] = useState(null);
  const [readingRoomOpen, setReadingRoomOpen] = useState(false);
  const placeRef = useRef(initial.place);
  const lastPage = useRef(null);
  const restore = useRef(Boolean(initial.place.focusId || initial.place.top));
  const fetchPage = useCallback(
    async function readPage(offset = 0, refreshCount = offset ? PAGE_SIZE : minimum) {
      const generation = ++request.current;
      if (!offset) firstRequest.current = generation;
      const libraryScope = getLibraryScope();
      const stillCurrent = () => request.current === generation && libraryScope === getLibraryScope();
      // A later page supersedes a pending refresh but keeps marks from earlier rows.
      const sameList = () => generation >= firstRequest.current && libraryScope === getLibraryScope();
      setState(current => ({ ...current, loading: Boolean(offset || !current.items.length), error: '' }));
      try {
        let items = [],
          payload,
          next = offset;
        do {
          payload = await readCollectionPage(filters, next, Math.min(PAGE_LIMIT, refreshCount - items.length));
          if (!stillCurrent()) return;
          items.push(...payload.items);
          next = payload.nextOffset;
        } while (next != null && items.length < refreshCount);
        setState((current) => ({
          items: offset ? [...current.items, ...items] : items,
          loading: false,
          error: '',
          identity,
          libraryScope,
          total: payload.total,
          nextOffset: next
        }));
        const ids = items.filter(item => !item.trace && item.hasHighlights !== false).map(item => item._id);
        for (let start = 0; start < ids.length && sameList(); start += PAGE_LIMIT) {
          const traces = await getLibraryCollectionTraces(ids.slice(start, start + PAGE_LIMIT)).catch(() => []);
          if (!sameList() || !traces.length) continue;
          const byId = new Map(traces.map(row => [String(row.articleId), row.trace]));
          setState(current => ({
            ...current,
            items: current.items.map(item => (
              byId.has(String(item._id)) ? { ...item, trace: byId.get(String(item._id)) } : item
            ))
          }));
        }
      } catch (_) {
        if (stillCurrent())
          setState((current) => ({
            ...current,
            ...(current.identity === identity ? {} : { items: [], nextOffset: null, total: 0 }),
            identity,
            loading: false,
            retryFromStart: offset ? null : refreshCount,
            error: offset ? 'More sources couldn’t load.' : 'Your Library didn’t load.'
          }));
      } finally {
        if (generation === request.current && libraryScope !== getLibraryScope() &&
            identity === `${getStoredAuthScope()}:${filters}`) {
          readPage(0, offset + refreshCount);
        }
      }
    },
    [identity, filters, minimum]
  );
  useEffect(() => {
    const saved = initial.state?.identity === identity ? initial.place : getSaved(storageKey);
    placeRef.current = saved;
    setPeekId(saved.peekId ?? null);
    const count = restoredCount(saved, minimum);
    const timer = window.setTimeout(() => fetchPage(0, count), query ? 250 : 0);
    return () => {
      window.clearTimeout(timer);
      request.current += 1;
      firstRequest.current = request.current;
    };
  }, [fetchPage, identity, initial, minimum, query, storageKey]);
  // A save can move the first row while an earlier page is still visible.
  const loadMore = useCallback(() => {
    if (state.libraryScope !== getLibraryScope()) return fetchPage(0, state.nextOffset + PAGE_SIZE);
    return fetchPage(state.nextOffset);
  }, [fetchPage, state.libraryScope, state.nextOffset]);
  // Continue the first short page only when the reader scrolls toward its end.
  // The button stays available for keyboard use and every subsequent page.
  useEffect(() => {
    if (minimum !== FIRST_BROWSE_SIZE || state.nextOffset !== minimum ||
        state.identity !== identity || state.error || state.loading) return;
    const scroller = scrollerFor(root.current);
    const viewport = scroller === window ? document.documentElement : scroller;
    const continueBrowse = () => {
      const top = scroller === window ? window.scrollY : scroller.scrollTop;
      if (top <= 0 || viewport.scrollHeight - top > viewport.clientHeight * 1.5) return;
      scroller.removeEventListener('scroll', continueBrowse);
      loadMore();
    };
    scroller.addEventListener('scroll', continueBrowse, { passive: true });
    return () => scroller.removeEventListener('scroll', continueBrowse);
  }, [loadMore, identity, minimum, state.error, state.identity, state.loading, state.nextOffset]);
  // Capture scroll only on exit, before React removes the list. The last
  // collection is held in memory, never written to browser storage.
  useLayoutEffect(() => {
    lastPage.current = storageKey && state.identity === identity && !state.error &&
      state.items.length && state.items.length <= MAX_RESTORED_ROWS
      ? { state, peekId } : null;
  }, [identity, peekId, state, storageKey]);
  useLayoutEffect(() => {
    const node = root.current;
    return () => {
      const last = lastPage.current;
      if (!last || last.state.libraryScope !== getLibraryScope()) return;
      setCached(LAST_COLLECTION, {
        state: { ...last.state, loading: false },
        place: {
          focusId: placeRef.current.focusId,
          top: scrollTopFor(node),
          peekId: last.peekId,
          loaded: last.state.items.length
        }
      }, { ttlMs: 60_000 });
    };
  }, []);
  const lastRevision = useRef(revision);
  useEffect(() => {
    if (lastRevision.current === revision) return;
    lastRevision.current = revision;
    fetchPage(0, Math.max(minimum, state.items.length));
  }, [revision, fetchPage, minimum, state.items.length]);
  useLayoutEffect(() => {
    if (state.loading || state.error || state.identity !== identity || !restore.current) return;
    const held = placeRef.current;
    const frame = requestAnimationFrame(() => {
      restore.current = false;
      scrollerFor(root.current).scrollTo?.({
        top: held.top || 0,
        behavior: 'instant'
      });
      if (!held.focusId) return;
      placeRef.current = {};
      const row = Array.from(root.current?.querySelectorAll('[data-source-id]') || [])
        .find(item => item.dataset.sourceId === String(held.focusId || ''));
      const node = row?.querySelector('.library-source-title');
      (node || search.current)?.focus({ preventScroll: true });
      node?.scrollIntoView?.({ block: 'nearest' });
      setReturned(node ? held.focusId : '');
    });
    const timer = setTimeout(() => setReturned(''), 2200);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [identity, state.error, state.identity, state.loading]);
  useEffect(() => {
    const key = (event) => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (event.key === 'Escape') {
        const capturePane = event.target.closest?.('.library-catalogue-capture[open]');
        if (capturePane || peek) {
          event.preventDefault();
          event.stopPropagation();
          if (capturePane) {
            capturePane.open = false;
            capturePane.querySelector('summary')?.focus();
          } else {
            closePeek();
          }
        }
      }
      if (
        event.key === '/' &&
        !event.target.closest?.('input,textarea,[contenteditable="true"]')
      ) {
        event.preventDefault();
        search.current?.focus();
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  });
  const closePeek = () => {
    const id = peek?._id;
    setPeekId('');
    root.current
      ?.querySelector(`[data-source-id="${id}"] .library-peek-trigger`)
      ?.focus();
  };
  const open = (row, destination = sourceDestination(row.match)) => {
    placeRef.current = {
      top: scrollTopFor(root.current),
      peekId: peek?._id || '',
      focusId: row._id,
      loaded: state.items.length
    };
    try {
      if (storageKey)
        sessionStorage.setItem(storageKey, JSON.stringify(placeRef.current));
    } catch (_) {}
    onSelectArticle?.(row._id, destination);
  };
  /* The nightstand reads by the evening, not the calendar: minutes on each
     row, one line naming what fits tonight, and a month's wait asked about
     at the bottom instead of left to pile up. Nothing leaves on its own. */
  const nightstand = scope === 'later';
  const now = Date.now();
  const current = state.identity === identity;
  const items = current ? state.items : [];
  const loading = state.loading || !current;
  useFirstContent(!loading);
  const rows = nightstand
    ? [...items].sort((a, b) => hasWaitedLong(a, now) - hasWaitedLong(b, now))
    : items;
  const peek = peekId === null ? rows[0] : rows.find(row => row._id === peekId);
  const togglePeek = (id) => {
    if (peek?._id === id) {
      closePeek();
      return;
    }
    setPeekId(id);
    requestAnimationFrame(() => document.getElementById(`peek-${id}`)?.focus());
  };
  const firstLong = nightstand ? rows.find(row => hasWaitedLong(row, now)) : null;
  const { tonight, weekend } = nightstand && !query ? tonightFrom(items) : {};
  const pick = (label, row) => row ? (
    <>
      {label}:{' '}
      <button type="button" className="library-tonight__title" onClick={() => open(row)}>{sourceTitle(row)}</button>
      {` (${row.minutes} min).`}
    </>
  ) : null;
  const keep = row => onPlace(row._id, 'later');
  /* Inked, it is yours: off the agents' shelf, and plain everywhere else. */
  const ink = async (row) => {
    await inkPencil({ kind: 'article', id: row._id });
    setState(current => ({
      ...current,
      items: scope === 'pencil'
        ? current.items.filter(item => item._id !== row._id)
        : current.items.map(item => (item._id === row._id ? { ...item, pencil: null } : item))
    }));
  };
  const letGoOf = async (row) => {
    await onPlace(row._id, 'stream');
    setReleased(row);
  };
  const pages =
    scope === 'kept'
      ? buildEvergreenIndex({ articles: [], pages: keptPages || [] }).filter(
          (row) =>
            !query || row.title.toLowerCase().includes(query.toLowerCase())
        )
      : [];
  return (
    <section
      ref={root}
      className="library-collection"
      aria-label="Source collection"
    >
      <PageHeader
        className="library-collection-head"
        title="Library"
        actions={(
          <>
            {capture ? (
              <details className="library-catalogue-capture">
                <summary>Save a source</summary>
                {capture}
              </details>
            ) : null}
            {tools}
          </>
        )}
      />
      <label className="library-collection-search">
        <span className="sr-only">Find a title, passage, or thought</span>
        <input
          ref={search}
          aria-label="Find a title, passage, or thought"
          type="search"
          value={query}
          maxLength={200}
          placeholder="Find a title, a passage, a thought…"
          onChange={(event) => onQueryChange(event.target.value)}
        />
        <kbd>/</kbd>
      </label>
      <div className="library-catalogue-layout">
        {shelves}
        <div className="library-collection-controls">
          <span>{LABELS[scope] || folderName || 'All sources'}</span>
          <LibraryMenu
            className="library-sort"
            label={SORT_OPTIONS.find(option => option.value === sort)?.label || 'Sort sources'}
            menuLabel="Sort sources"
            actions={SORT_OPTIONS.map(option => ({
              id: option.value,
              label: option.label,
              current: option.value === sort,
              onSelect: () => onSortChange(option.value)
            }))}
          />
        </div>
        <div className="library-catalogue-main">
          <div className="library-browse">
            {writers}
            {readingRoom ? (
              <details className="library-catalogue-reading" open={readingRoomOpen} onToggle={event => setReadingRoomOpen(event.currentTarget.open)}>
                <summary>Reading room</summary>
                {readingRoomOpen ? readingRoom : null}
              </details>
            ) : null}
          </div>
          {query && !state.error ? (
            <p className="library-search-coverage">
              {loading
                ? 'Searching saved sources…'
                : `${state.total} matching sources in ${scope === 'all' ? 'your Library' : 'this collection'}.`}{' '}
              Searches titles, text, highlights and notes.{' '}
              <Link className="library-search-trail" to={`/library/trail?subject=${encodeURIComponent(query.trim())}`}>
                What to read next on it →
              </Link>
            </p>
          ) : null}
          {current && state.error ? (
            <p role="alert">
              {state.error} <button onClick={state.retryFromStart ? () => fetchPage(0, state.retryFromStart) : loadMore}>Retry</button>
            </p>
          ) : null}
          {!query && !items.length && loading ? (
            <p role="status">Opening your collection…</p>
          ) : null}
          {!loading &&
          !items.length &&
          !pages.length &&
          !state.error &&
          (scope !== 'kept' || keptPages !== null) ? (
            <EmptyState
              title={query ? 'Nothing matches that yet.' : QUIET[scope] || 'Nothing here yet.'}
            />
          ) : null}
          {scope === 'kept' && letGo ? (
            <p className="library-placement-receipt">
              Let go of {letGo.title || 'a source'}.{' '}
              <button onClick={() => onUndoLetGo(letGo).then(() => fetchPage())}>
                Undo
              </button>
            </p>
          ) : null}
          {tonight || weekend ? (
            <p className="library-tonight">
              {pick('Tonight', tonight)}{tonight && weekend ? ' ' : ''}{pick('For the weekend', weekend)}
            </p>
          ) : null}
          {nightstand && released ? (
            <p className="library-placement-receipt" role="status">
              Let go of {sourceTitle(released)}. It stays in your Library.{' '}
              <button onClick={() => onPlace(released._id, 'later').then(() => setReleased(null))}>Undo</button>
            </p>
          ) : null}
          <div className="library-catalogue-results">
            <div>
              <ul className="library-source-collection">
                {rows.map((row) => {
                  const trace = row.match || row.trace;
                  const waitedLong = nightstand && hasWaitedLong(row, now);
                  return (
                    <React.Fragment key={row._id}>
                      {row === firstLong ? <li className="library-waited-long">{waitingSince(row, now)}</li> : null}
                      <li
                        data-source-id={row._id}
                        className={`library-collection-row${returned === row._id ? ' is-returned' : ''}`}
                        data-previewed={peek?._id === row._id || undefined}
                        draggable
                        onDragStart={(event) => beginArticleDrag(event, row._id)}
                      >
                        <div className="library-source-face" onClick={event => {
                          if (!event.target.closest('button, a, input, summary') && !window.getSelection()?.toString()) open(row);
                        }}>
                          <div>
                            <button
                              className="library-source-title"
                              data-noeis-item
                              onClick={() => open(row)}
                            >
                              {sourceTitle(row)}
                            </button>
                            <p className="library-source-meta">
                              {[
                                sourceLabel(row),
                                row.folder?.name,
                                row.placement === 'later' && !nightstand
                                  ? 'On the nightstand'
                                  : row.placement === 'setAside'
                                    ? 'On the desk'
                                    : '',
                                nightstand && row.minutes ? `${row.minutes} min` : '',
                                !nightstand && row.createdAt
                                  ? new Date(row.createdAt).toLocaleDateString(
                                      undefined,
                                      { month: 'short', day: 'numeric', year: 'numeric' }
                                    )
                                  : ''
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                            {row.placementReason && row.placement !== 'stream' ? (
                              <p className="library-source-why">{row.placementReason}</p>
                            ) : null}
                            <Pencil pencil={row.pencil} did="Saved" onInk={() => ink(row)} />
                            {waitedLong ? (
                              <p className="library-still">
                                Still want this?{' '}
                                <button type="button" onClick={() => keep(row)}>Keep it</button>
                                {' · '}
                                <button type="button" onClick={() => letGoOf(row)}>Let it go</button>
                              </p>
                            ) : null}
                            {trace?.kind === 'title' ? (
                              <p className="library-row-label">Matched title</p>
                            ) : trace || !query ? (
                              <p
                                className={`library-personal-trace${query ? '' : ' library-personal-trace--reserved'}`}
                                title={!query ? trace?.text : undefined}
                              >
                                {trace ? <><span>{(row.match ? MATCH_LABELS : TRACE_LABELS)[trace.kind]}</span>{trace.text}</> : null}
                              </p>
                            ) : null}
                          </div>
                          <button
                            className="library-peek-trigger"
                            aria-expanded={peek?._id === row._id}
                            aria-controls={peek?._id === row._id ? `peek-${row._id}` : undefined}
                            aria-label={`${peek?._id === row._id ? 'Close Peek' : 'Peek'}: ${sourceTitle(row)}`}
                            onClick={() => togglePeek(row._id)}
                          >
                            {peek?._id === row._id ? 'Close' : 'Peek'}
                          </button>
                        </div>
                      </li>
                    </React.Fragment>
                  );
                })}
                {pages.map((row) => (
                  <li
                    className={`library-collection-row${row.retiredAt ? ' is-retired' : ''}`}
                    key={`${row.kind}:${row.targetId}`}
                  >
                    <Link className="library-source-title" data-noeis-item to={evergreenHref(row)}>
                      {row.title}
                    </Link>
                    <p className="library-source-meta">
                      {EVERGREEN_KIND_LABEL[row.kind]}
                      {row.retiredAt ? ' · retired' : ''}
                    </p>
                  </li>
                ))}
              </ul>
              {current && state.nextOffset != null ? (
                <button
                  className="library-load-more"
                  disabled={loading}
                  onClick={loadMore}
                >
                  {' '}
                  {loading ? 'Opening…' : 'More sources'}{' '}
                </button>
              ) : null}
            </div>
            {peek ? <LibrarySourcePeek key={peek._id} row={peek} onRead={open} onPlace={onPlace} onMove={onMove} onClose={closePeek} /> : null}
          </div>
        </div>
      </div>
    </section>
  );
}
