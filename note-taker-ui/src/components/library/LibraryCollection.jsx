import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from 'react';
import { Link } from 'react-router-dom';
import {
  getLibraryCollection,
  getLibraryCollectionTraces,
  getLibraryPeek
} from '../../api/libraryCollection';
import LibrarySourcePeek, { sourcePassage } from './LibrarySourcePeek';
import { LibraryMenu } from './LibraryActions';
import { EmptyState, PageHeader } from '../ui';
import { SHELVES, sourceLabel } from './libraryColumnModel';
import {
  buildEvergreenIndex,
  evergreenHref,
  EVERGREEN_KIND_LABEL
} from '../../pages/evergreenModel';
import { scopedKey, currentAccountId } from '../../utils/browserScope';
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
const getSaved = (key) => {
  try {
    return JSON.parse(sessionStorage.getItem(key)) || {};
  } catch (_) {
    return {};
  }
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
  selectedArticleId,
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
    search = useRef(null),
    previousArticle = useRef('');
  const identity = JSON.stringify({
    scope,
    folderId,
    query,
    sort,
    showSuppressed
  });
  const storageKey = currentAccountId()
    ? scopedKey(`library.return:${identity}`)
    : '';
  const [state, setState] = useState({
    items: [],
    loading: true,
    total: 0,
    nextOffset: null,
    error: ''
  });
  const [peekId, setPeekId] = useState(() => getSaved(storageKey).peekId ?? null);
  const [returned, setReturned] = useState('');
  const [opening, setOpening] = useState('');
  const [released, setReleased] = useState(null);
  const [readingRoomOpen, setReadingRoomOpen] = useState(false);
  const placeRef = useRef(getSaved(storageKey));
  const loaded = useRef(40);
  const restore = useRef(false);
  const fetchPage = useCallback(
    async (offset = 0, refreshCount = 40) => {
      const generation = ++request.current;
      setState((current) => ({ ...current, loading: true, error: '' }));
      try {
        let items = [],
          payload,
          next = offset;
        do {
          payload = await getLibraryCollection({
            ...JSON.parse(identity),
            showSuppressed: showSuppressed ? '1' : '0',
            offset: next,
            limit: Math.min(100, refreshCount - items.length)
          });
          items.push(...payload.items);
          next = payload.nextOffset;
        } while (next != null && items.length < refreshCount);
        if (request.current !== generation) return;
        setState((current) => ({
          items: offset ? [...current.items, ...items] : items,
          loading: false,
          error: '',
          identity,
          total: payload.total,
          nextOffset: next
        }));
        loaded.current = offset + items.length;
        const traceGeneration = generation;
        getLibraryCollectionTraces(items.filter(item => !item.trace).map(item => item._id))
          .then((traces) => {
            if (request.current !== traceGeneration || !traces.length) return;
            const byId = new Map(traces.map(row => [String(row.articleId), row.trace]));
            setState(current => ({
              ...current,
              items: current.items.map(item => (
                byId.has(String(item._id)) ? { ...item, trace: byId.get(String(item._id)) } : item
              ))
            }));
          })
          .catch(() => {});
      } catch (_) {
        if (request.current === generation)
          setState((current) => ({
            ...current,
            ...(current.identity === identity ? {} : { items: [], nextOffset: null, total: 0 }),
            identity,
            loading: false,
            error: 'Your Library didn’t load. Try again.'
          }));
      }
    },
    [identity, showSuppressed]
  );
  useEffect(() => {
    const saved = getSaved(storageKey);
    placeRef.current = saved;
    setPeekId(saved.peekId ?? null);
    restore.current = Boolean(saved.focusId);
    const timer = window.setTimeout(
      () => fetchPage(0, Math.max(40, Math.min(saved.loaded || 40, 1000))),
      query ? 250 : 0
    );
    return () => {
      window.clearTimeout(timer);
      request.current += 1;
    };
  }, [fetchPage, query, storageKey]);
  useEffect(() => {
    if (previousArticle.current && !selectedArticleId) {
      restore.current = true;
      fetchPage(0, Math.max(40, loaded.current));
    }
    previousArticle.current = selectedArticleId;
  }, [selectedArticleId, fetchPage]);
  const lastRevision = useRef(revision);
  useEffect(() => {
    if (lastRevision.current === revision) return;
    lastRevision.current = revision;
    fetchPage(0, Math.max(40, loaded.current));
  }, [revision, fetchPage]);
  useLayoutEffect(() => {
    if (selectedArticleId || state.loading || state.error || state.identity !== identity || !restore.current) return;
    const held = placeRef.current;
    const frame = requestAnimationFrame(() => {
      restore.current = false;
      scrollerFor(root.current).scrollTo?.({
        top: held.top || 0,
        behavior: 'instant'
      });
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
  }, [identity, selectedArticleId, state.error, state.identity, state.loading]);
  useEffect(() => {
    const key = (event) => {
      if (
        selectedArticleId ||
        document.querySelector('[role="dialog"][aria-modal="true"]')
      )
        return;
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
  const open = async (row, destination = null) => {
    const scroller = scrollerFor(root.current);
    placeRef.current = {
      top: scroller === window ? window.scrollY : scroller.scrollTop,
      peekId: peek?._id || '',
      focusId: row._id,
      loaded: loaded.current
    };
    try {
      if (storageKey)
        sessionStorage.setItem(storageKey, JSON.stringify(placeRef.current));
    } catch (_) {}
    if (!destination && row.match?.kind === 'body') {
      setOpening(row._id);
      try {
        const article = await getLibraryPeek(row._id);
        const { anchor } = sourcePassage(article, row);
        destination = anchor ? { anchor } : { searchMissing: true };
      } catch (_) {
        destination = { searchMissing: true };
      }
      setOpening('');
    }
    const match = row.match;
    onSelectArticle?.(
      row._id,
      destination ||
        (match?.highlightId
          ? {
              highlightId: match.highlightId,
              thought: match.kind === 'thought'
            }
          : {})
    );
  };
  /* The nightstand reads by the evening, not the calendar: minutes on each
     row, one line naming what fits tonight, and a month's wait asked about
     at the bottom instead of left to pile up. Nothing leaves on its own. */
  const nightstand = scope === 'later';
  const now = Date.now();
  const current = state.identity === identity;
  const items = current ? state.items : [];
  const loading = state.loading || !current;
  const rows = nightstand
    ? [...items].sort((a, b) => hasWaitedLong(a, now) - hasWaitedLong(b, now))
    : items;
  const peek = !selectedArticleId
    ? (peekId === null ? rows[0] : rows.find(row => row._id === peekId))
    : null;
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
      hidden={Boolean(selectedArticleId)}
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
          {query ? (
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
              {state.error} <button onClick={() => fetchPage()}>Retry</button>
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
                              disabled={opening === row._id}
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
                  onClick={() => fetchPage(state.nextOffset)}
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
