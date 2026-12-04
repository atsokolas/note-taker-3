import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { listWikiChanges, listWikiPages } from '../../api/wiki';
import { getReadingContinuation } from '../../api/readingRoom';
import { fileReadingProposal, getDueView, getPushesAgainst } from '../../api/judgmentResolution';
import { formatLedgerDate } from '../../pages/judgmentModel';
import { wikiReadPath } from '../../utils/wikiFeatureFlags';
import { currentAccountId, purgeUnscopedKeys, scopedKey } from '../../utils/browserScope';
import { filterReturnViewItems } from '../../utils/cruftSuppression';
import { formatSurfaceDate } from '../../utils/dateDisplay';
import { buildCanonicalArticlePath, buildPassagePath } from '../../utils/sourceRoutes';
import { progressPhrase } from '../library/libraryReadingRoomModel';
import { useNoeisAgentSurface } from '../../agent/AgentRailContext';
import { AGENT_DISPLAY_NAME } from '../../constants/agentIdentity';
import WikiCreationComposer from './WikiCreationComposer';
import { WIKI_KINDS, WIKI_KIND_LABELS, wikiKindForPage, withoutHeldViews } from './wikiFacetModel';
import { readKept } from '../../api/home';
import { createKeptPage } from '../../api/wiki';
import { couldBeAPage } from '../home/homeModel';
import { buildSubjectPagePayload, subjectOfPage, threadOfPage } from '../../utils/wikiCreate';
import { buildWikiFrontSurfaceDescriptor } from './wikiSurfaceModel';
import { dedupePagesByRepoKey } from './wikiRepoDedupeModel';
import { displayWikiPageTitle } from './wikiRepoDossierModel';
import { canonicalWikiPages } from './wikiTitleGroupModel';
import {
  collectionRowCopy,
  collectionSearchHit,
  filterCollectionPages,
  pendingWikiProposal,
  WIKI_SHELVES
} from './wikiCollectionModel';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import { Button, EmptyState, PageHeader, buttonClass } from '../ui';
import '../../styles/wiki-critical.css';
import '../../styles/wiki-collection.css';

const INDEX_PAGE_LIMIT = 500;
const WIKI_FRONT_PAGE_CACHE_KEY = 'noeis.wiki.frontPageSnapshot.v1';
const frontPageCacheKey = () => scopedKey(WIKI_FRONT_PAGE_CACHE_KEY);

const ContinueReading = () => {
  const account = currentAccountId();
  const location = useLocation();
  const [place, setPlace] = useState(null);
  const link = useRef(null);
  const dismissalKey = scopedKey('noeis.wiki.readingDismissed');
  const visit = place && `${place.articleId}:${place.visitedAt}`;

  useEffect(() => {
    if (!account) return undefined;
    let live = true;
    getReadingContinuation().then(next => {
      if (!live || account !== currentAccountId() || !next?.articleId) return;
      try {
        if (localStorage.getItem(dismissalKey) === `${next.articleId}:${next.visitedAt}`) return;
      } catch (_) { /* The suggestion is still usable without browser storage. */ }
      setPlace({ ...next, account });
    }).catch(() => {});
    return () => { live = false; };
  }, [account, dismissalKey]);

  useEffect(() => {
    if (place?.articleId === location.state?.readingArticleId) link.current?.focus({ preventScroll: true });
  }, [location.state, place]);

  if (!place || place.account !== account) return null;
  const dismiss = () => {
    try { localStorage.setItem(dismissalKey, visit); } catch (_) {}
    setPlace(null);
    const index = document.querySelector('.wiki-collection__pages .wiki-collection__title')
      || document.querySelector('.wiki-collection__newpage');
    index?.focus({ preventScroll: true });
  };

  return (
    <section className="wiki-collection__resume" aria-labelledby="wiki-resume-title">
      <div>
        <h2 id="wiki-resume-title">Pick up where you left off</h2>
        <p>{place.title} <span>· {progressPhrase(place.ratio)}</span></p>
      </div>
      <div className="wiki-collection__resume-actions">
        <Link
          ref={link}
          to={buildCanonicalArticlePath(place.articleId)}
          state={{ fromWikiReading: true }}
        >Resume at passage <span aria-hidden="true">→</span></Link>
        <button type="button" onClick={dismiss}>Dismiss</button>
      </div>
    </section>
  );
};

const readFrontPageCache = () => {
  try {
    purgeUnscopedKeys([WIKI_FRONT_PAGE_CACHE_KEY]);
    const raw = window.localStorage?.getItem(frontPageCacheKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.pages)) return null;
    return {
      pages: parsed.pages,
      hasAnyWikiContent: typeof parsed.hasAnyWikiContent === 'boolean'
        ? parsed.hasAnyWikiContent
        : parsed.pages.length > 0
    };
  } catch (_error) {
    return null;
  }
};

const writeFrontPageCache = ({ pages, hasAnyWikiContent }) => {
  try {
    window.localStorage?.setItem(frontPageCacheKey(), JSON.stringify({
      pages: Array.isArray(pages) ? pages : [],
      hasAnyWikiContent: typeof hasAnyWikiContent === 'boolean' ? hasAnyWikiContent : null
    }));
  } catch (_error) {
    // Cache is a perceived-speed affordance.
  }
};

/* When you last looked at the Wiki. A per-reader convenience: without it the
   front page reads the last week. */
const LAST_LOOKED_KEY = 'noeis.wiki.lastLooked.v1';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/* When the reader last opened the Wiki home. Read once on mount (pure, so a
   double render cannot move it), written after the page has shown it. */
const readLastLooked = () => {
  const firstLook = { at: new Date(Date.now() - WEEK_MS).toISOString(), first: true };
  try {
    const stored = window.localStorage?.getItem(scopedKey(LAST_LOOKED_KEY));
    return stored && Number.isFinite(new Date(stored).getTime()) ? { at: stored, first: false } : firstLook;
  } catch (_error) {
    return firstLook;
  }
};

const markLooked = () => {
  try {
    window.localStorage?.setItem(scopedKey(LAST_LOOKED_KEY), new Date().toISOString());
  } catch (_error) {
    // A private window keeps no memory; the home then reads as a first look.
  }
};

export const sinceLabel = (iso, now = new Date()) => {
  const then = new Date(iso);
  const days = Math.floor((new Date(now).setHours(0, 0, 0, 0) - new Date(then).setHours(0, 0, 0, 0)) / 86400000);
  if (days <= 0) return 'earlier today';
  if (days === 1) return 'yesterday';
  if (days < 7) return then.toLocaleDateString(undefined, { weekday: 'long' });
  return then.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

/* Who wrote it, truthfully: a page taken from someone else says where from,
   a page Noeis drafts says so, and only the rest are yours. */
export const bylineFor = (page = {}) => {
  if (page?.adoptedFrom?.adoptedAt) {
    return page.adoptedFrom.originTitle ? `taken from ${page.adoptedFrom.originTitle}` : 'taken from a shared page';
  }
  return page?.aiState?.lastDraftedAt ? `kept by ${AGENT_DISPLAY_NAME}` : 'written by you';
};

const openExistingAgent = () => {
  window.dispatchEvent(new Event('noeis:open-agent'));
};

const CollectionNavButton = ({ active, onClick, children }) => (
  <button
    type="button"
    className={`wiki-collection__nav-btn${active ? ' is-active' : ''}`}
    aria-pressed={active}
    onClick={onClick}
  >
    {children}
  </button>
);

const SHELF_NAMES = { yours: 'Your pages', papers: 'Papers', proposed: 'Proposed changes', all: 'All pages' };

const CollectionNav = ({
  wikiFilter,
  proposedCount,
  onSelect,
  onNavigate
}) => (
  <>
    <p className="wiki-collection__nav-title">Wiki</p>
    <div className="wiki-collection__nav-group">
      {WIKI_SHELVES.map(shelf => (
        <CollectionNavButton key={shelf} active={wikiFilter === shelf} onClick={() => onSelect(shelf)}>
          <span>{SHELF_NAMES[shelf]}</span>
          {shelf === 'proposed' && proposedCount > 0 ? <span className="wiki-collection__nav-count">{proposedCount}</span> : null}
        </CollectionNavButton>
      ))}
    </div>
    <div className="wiki-collection__nav-group">
      <Link
        className="wiki-collection__nav-btn wiki-collection__nav-btn--link"
        to="/wiki/workspace?view=graph"
        onClick={onNavigate}
      >
        Map
      </Link>
      <Link
        className="wiki-collection__nav-btn wiki-collection__nav-btn--link"
        to="/wiki/workspace?view=list"
        onClick={onNavigate}
      >
        Full workspace
      </Link>
    </div>
  </>
);

/* The one thing only your own reading can tell you, said where you land: a
   piece you saved argues with a view you hold. It is the passage reading
   talks back already proposed on the view; filing it here is filing it
   there. Silence when nothing waits. */
export const ArguesWithYou = ({ reading, onSettled }) => {
  const [filed, setFiled] = useState(false);
  const { proposal, pageId } = reading;
  const { after, author, articleId } = proposal.provenance || {};
  const who = author || proposal.sourceLabel || 'Something you saved';
  const view = String(reading.view || '').replace(/[.\s]+$/, '');
  const viewLink = <Link to={`/judgment/${encodeURIComponent(pageId)}`}>{view}</Link>;
  const file = async () => {
    setFiled(true);
    try {
      await fileReadingProposal({ pageId, proposalId: proposal.id, field: 'against' });
    } catch (_error) {
      setFiled(false);
    }
  };
  return (
    <section className="wiki-collection__argues" aria-label="Your reading argues with you">
      {filed ? (
        <p role="status">Added against your view that {viewLink}.</p>
      ) : (
        <>
          <p>
            {articleId ? <Link to={buildPassagePath({ articleId, text: after })}>{who}</Link> : who} pushes against
            your view that {viewLink}:
          </p>
          {after ? <blockquote>{after}</blockquote> : null}
          <p className="wiki-collection__argues-actions">
            <Button variant="quiet" onClick={file}>Add as “against”</Button>
            <Button variant="quiet" onClick={onSettled}>Not now</Button>
          </p>
        </>
      )}
    </section>
  );
};

/* The day a view comes due: what you said you would know by now, and the
   test you set for it, one step from the verdict. */
export const ComesDue = ({ due, onSettled }) => {
  const href = `/judgment/${encodeURIComponent(due.pageId)}`;
  return (
    <section className="wiki-collection__argues" aria-label="A view has come due">
      <p>
        You said you would know by {formatLedgerDate(due.by)} whether{' '}
        <Link to={href}>{String(due.view).replace(/[.\s]+$/, '')}</Link>.
      </p>
      {due.test ? <blockquote>{due.test}</blockquote> : null}
      <p className="wiki-collection__argues-actions">
        <Link className={buttonClass('quiet')} to={href}>Did it hold up?</Link>
        <Button variant="quiet" onClick={onSettled}>Not now</Button>
      </p>
    </section>
  );
};

/* Pages that grew out of your reading lead: a kept thread with a page of
   its own, and in pencil, a kept thread that could have one, or kept
   passages that share a subject. */
const FromKeptThreads = ({ pages }) => {
  const navigate = useNavigate();
  const [kept, setKept] = useState([]);
  const [making, setMaking] = useState(false);
  useEffect(() => {
    let live = true;
    readKept().then(found => { if (live) setKept(found); }).catch(() => {});
    return () => { live = false; };
  }, []);
  const made = new Map(pages.map(page => [threadOfPage(page), page]).filter(([threadId]) => threadId));
  const waiting = kept.filter(held => held.kind === 'thread' && !made.has(held.threadId));
  const offer = couldBeAPage(kept, pages.flatMap(page => [page.title, subjectOfPage(page)]));
  const makePage = async () => {
    setMaking(true);
    try {
      navigate(wikiReadPath((await createKeptPage(buildSubjectPagePayload(offer)))._id));
    } finally {
      setMaking(false);
    }
  };
  if (!made.size && !waiting.length && !offer) return null;
  return (
    <section className="wiki-collection__threads" aria-labelledby="wiki-threads-title">
      <h2 id="wiki-threads-title">Made from kept threads</h2>
      <ul>
        {[...made.values()].map(page => (
          <li key={page._id}><Link to={wikiReadPath(page._id)}>{displayWikiPageTitle(page)}</Link><small>A page from a thread you kept</small></li>
        ))}
        {waiting.map(thread => (
          <li key={thread.threadId} className="wiki-collection__could">
            <Link to={`/threads/${thread.threadId}`}>{thread.title}</Link><small>{thread.marks} passages you kept together. Make it a page?</small>
          </li>
        ))}
        {offer ? (
          <li className="wiki-collection__could">
            <button type="button" disabled={making} onClick={makePage}>Could be a page: {offer.title}</button>
            <small>Your kept “{offer.subject}” passages, {offer.marks.length} of them. Make it a page?</small>
          </li>
        ) : null}
      </ul>
    </section>
  );
};

/* What moved since you last looked. Silence is a state: when nothing moved,
   one line says so and the list follows. */
const SinceYouLooked = ({ since, changes, pageCount, proposedCount }) => {
  if (!since || !changes || (!pageCount && !changes.length)) return null;
  const when = since.first ? 'this week' : `since ${sinceLabel(since.at)}`;
  if (!changes.length) {
    return (
      <p className="wiki-collection__since-quiet" role="status">
        Nothing has changed {when}. {pageCount} page{pageCount === 1 ? '' : 's'}, {proposedCount
          ? `${proposedCount} with a proposed change`
          : 'all current'}.
      </p>
    );
  }
  return (
    <section className="wiki-collection__since" aria-labelledby="wiki-since-title">
      <h2 id="wiki-since-title" className="wiki-collection__since-title">{since.first ? 'This week' : `Since you looked ${sinceLabel(since.at)}`}</h2>
      <ul>
        {changes.map(change => (
          <li key={change.pageId}>
            <Link className="wiki-collection__since-page" to={wikiReadPath(change.pageId)}>{change.title}</Link>
            <p className="wiki-collection__since-sentence">{change.sentence}</p>
            <p className="wiki-collection__meta">
              <span>
                {change.changeSource?.title ? `when you saved ${change.changeSource.title}` : (change.by === 'you' ? 'by you' : `by ${AGENT_DISPLAY_NAME}`)}
              </span>
              {change.at ? <span>{formatSurfaceDate(change.at, { includeYear: true })}</span> : null}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
};

const WikiFrontPage = ({ initialKind = '' }) => {
  useDocumentTitle('Wiki');
  const location = useLocation();
  const navigate = useNavigate();
  useNoeisAgentSurface('agent-surface.wiki', buildWikiFrontSurfaceDescriptor(), {
    subject: 'Your Wiki.'
  }, {});
  const pageIndexRequestRef = useRef(null);
  const searchTimerRef = useRef(null);
  const [seed] = useState(() => readFrontPageCache());
  const [pages, setPages] = useState(() => seed?.pages || []);
  const [hasAnyWikiContent, setHasAnyWikiContent] = useState(() => seed?.hasAnyWikiContent ?? null);
  const [loading, setLoading] = useState(() => !seed);
  const [error, setError] = useState('');
  const [availabilityNotice, setAvailabilityNotice] = useState('');
  const [wikiSearch, setWikiSearch] = useState('');
  const [searchPages, setSearchPages] = useState(null);
  const searchParams = new URLSearchParams(location.search);
  // "Track a company" (?new=dossier) opens the composer on an investment dossier.
  const requestedMode = searchParams.get('new') === 'dossier' ? 'dossier' : 'wiki';
  const [composerMode, setComposerMode] = useState(requestedMode);
  const [composerOpen, setComposerOpen] = useState(requestedMode === 'dossier');
  const composerRef = useRef(null);

  // "+ New page" opens the composer where it was asked for, ready to type in.
  useEffect(() => {
    if (composerOpen) composerRef.current?.querySelector('textarea, input:not([type="hidden"])')?.focus();
  }, [composerOpen]);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const requestedKind = searchParams.get('kind') || initialKind;
  const requestedView = searchParams.get('view');
  const kind = WIKI_KINDS.includes(requestedKind) ? requestedKind : '';
  const wikiFilter = requestedView === 'review' ? 'proposed' : WIKI_SHELVES.includes(requestedView) ? requestedView : 'yours';
  const [since] = useState(readLastLooked);
  useEffect(markLooked, []);
  const [changes, setChanges] = useState(null);
  const [argues, setArgues] = useState(null);
  const [due, setDue] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const keep = set => value => { if (!cancelled) set(value); };
    getPushesAgainst().then(keep(setArgues)).catch(() => {});
    getDueView().then(keep(setDue)).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const setQuery = (key, value) => {
    const next = new URLSearchParams(location.search);
    if (initialKind && key !== 'kind' && !next.has('kind')) next.set('kind', initialKind);
    if (value) next.set(key, value);
    else next.delete(key);
    const query = next.toString();
    navigate(`/wiki${query ? `?${query}` : ''}`, { replace: true });
    setMobileNavOpen(false);
  };
  const selectWikiFilter = value => setQuery('view', value === 'yours' ? '' : value);

  useEffect(() => {
    let cancelled = false;
    listWikiChanges(since.at)
      .then(result => { if (!cancelled) setChanges(result.changes); })
      .catch(() => { if (!cancelled) setChanges(null); });
    return () => { cancelled = true; };
  }, [since]);

  useEffect(() => {
    let cancelled = false;
    const cached = seed || readFrontPageCache();
    const snapshot = {
      pages: cached?.pages || [],
      hasAnyWikiContent: cached?.hasAnyWikiContent ?? null
    };
    if (cached) {
      setPages(cached.pages);
      setHasAnyWikiContent(cached.hasAnyWikiContent);
      setLoading(false);
    }
    setError('');
    setAvailabilityNotice('');
    if (!pageIndexRequestRef.current) {
      pageIndexRequestRef.current = listWikiPages({
        limit: INDEX_PAGE_LIMIT,
        summary: 1
      });
    }
    const pageIndexRequest = pageIndexRequestRef.current;
    pageIndexRequest
      .then((nextPages) => {
        if (cancelled) return;
        snapshot.pages = withoutHeldViews(nextPages);
        snapshot.hasAnyWikiContent = snapshot.pages.length > 0;
        setPages(snapshot.pages);
        setHasAnyWikiContent(snapshot.hasAnyWikiContent);
        writeFrontPageCache(snapshot);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        if (cached) {
          setAvailabilityNotice('Showing your saved Wiki view because the latest page index could not be refreshed.');
        } else {
          setError('Failed to load wiki pages.');
        }
        setLoading(false);
      })
      .finally(() => {
        if (pageIndexRequestRef.current === pageIndexRequest) {
          pageIndexRequestRef.current = null;
        }
      });
    return () => { cancelled = true; };
  }, [seed]);

  useEffect(() => {
    const query = wikiSearch.trim();
    if (!query) {
      setSearchPages(null);
      return undefined;
    }
    searchTimerRef.current = window.setTimeout(() => {
      listWikiPages({ limit: INDEX_PAGE_LIMIT, summary: 1, q: query })
        .then((rows) => setSearchPages(withoutHeldViews(rows)))
        .catch(() => setSearchPages(null));
    }, 180);
    return () => window.clearTimeout(searchTimerRef.current);
  }, [wikiSearch]);

  const curatedPages = useMemo(
    () => dedupePagesByRepoKey(filterReturnViewItems(pages)),
    [pages]
  );
  const canonicalPages = useMemo(() => canonicalWikiPages(curatedPages), [curatedPages]);
  const searchedPages = useMemo(
    () => (searchPages ? canonicalWikiPages(dedupePagesByRepoKey(filterReturnViewItems(searchPages))) : null),
    [searchPages]
  );

  const proposedCount = useMemo(
    () => canonicalPages.filter(pendingWikiProposal).length,
    [canonicalPages]
  );

  // A kind asked for by name is shown whole, whoever made its pages.
  const scope = kind && wikiFilter === 'yours' ? 'all' : wikiFilter;
  const presentKinds = useMemo(
    () => WIKI_KINDS.filter(item => canonicalPages.some(page => wikiKindForPage(page) === item)),
    [canonicalPages]
  );
  /* Changes are shown only for pages this list would show: suppressed and
     held pages never surface here by another door. */
  const visibleChanges = useMemo(() => {
    if (!changes) return null;
    const ids = new Set(canonicalPages.map(page => String(page?._id || page?.id || '')));
    return changes.filter(change => ids.has(String(change.pageId)));
  }, [canonicalPages, changes]);
  const sourcePages = searchedPages || canonicalPages;
  const showingSince = scope === 'yours' && !kind && !wikiSearch.trim();
  /* A page told above as what moved is not listed again under it. */
  const visiblePages = useMemo(() => {
    const filtered = filterCollectionPages({ pages: sourcePages, query: wikiSearch, scope, kind });
    if (!showingSince) return filtered;
    // Told above, as what moved or as made from a thread, it is not listed again.
    const told = new Set((visibleChanges || []).map(change => String(change.pageId)));
    return filtered.filter(page => !threadOfPage(page) && !told.has(String(page?._id || page?.id || '')));
  }, [kind, scope, showingSince, sourcePages, visibleChanges, wikiSearch]);
  const toldAbove = showingSince && visibleChanges?.length > 0;
  const countedAbove = showingSince && Boolean(since) && Array.isArray(visibleChanges) && !visibleChanges.length;

  const nav = (
    <CollectionNav
      wikiFilter={wikiFilter}
      proposedCount={proposedCount}
      onSelect={selectWikiFilter}
      onNavigate={() => setMobileNavOpen(false)}
    />
  );

  // "+ New page" and "Track a company" open the one composer on their own kind
  // of page; asking again for the kind already open closes it.
  const openComposer = (mode, emptyComposer) => {
    setComposerMode(mode);
    if (emptyComposer) {
      composerRef.current?.querySelector('textarea, input:not([type="hidden"])')?.focus();
      return;
    }
    setComposerOpen(open => !(open && composerMode === mode));
  };

  const renderCollection = (emptyComposer = false) => (
    <div className="wiki-collection__shell">
      <nav
        className={`wiki-collection__nav wall-shelf${mobileNavOpen ? ' is-open' : ''}`}
        aria-label="Wiki navigation"
      >
        {nav}
      </nav>

      <section className="wiki-collection__stage on-wall" aria-labelledby="wiki-collection-title">
        <PageHeader
          titleId="wiki-collection-title"
          title="Wiki"
          actions={(
            <>
              {proposedCount ? (
                <Button className="wiki-collection__pending" onClick={() => selectWikiFilter('proposed')}>
                  {proposedCount} proposed change{proposedCount === 1 ? '' : 's'}
                </Button>
              ) : null}
              <Button
                className="wiki-collection__newpage"
                aria-expanded={emptyComposer || (composerOpen && composerMode === 'wiki')}
                onClick={() => openComposer('wiki', emptyComposer)}
              >
                + New page
              </Button>
              <Button
                className="wiki-collection__track"
                aria-expanded={composerOpen && composerMode === 'dossier'}
                onClick={() => openComposer('dossier', emptyComposer)}
              >
                Track a company
              </Button>
              <Button onClick={openExistingAgent}>Ask</Button>
              <button
                type="button"
                className="wiki-collection__nav-toggle"
                aria-label="Wiki navigation"
                aria-expanded={mobileNavOpen}
                onClick={() => setMobileNavOpen(value => !value)}
              >
                ☰
              </button>
            </>
          )}
        />

        {showingSince && !composerOpen && !error ? <ContinueReading /> : null}

        {composerOpen && !emptyComposer ? (
          <section ref={composerRef} className="wiki-collection__composer" aria-label="Build a wiki page">
            <WikiCreationComposer key={composerMode} initialMode={composerMode} />
          </section>
        ) : null}

        {emptyComposer ? null : (
          <div className="wiki-collection__search">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m16 16 4.5 4.5" />
            </svg>
            <input
              id="wikiQuery"
              type="search"
              aria-label="Search current Wiki pages"
              placeholder="Find an idea, a page, a sentence…"
              value={wikiSearch}
              onChange={(event) => setWikiSearch(event.target.value)}
            />
            {presentKinds.length > 1 || kind ? (
              <select
                className="wiki-collection__kind-filter"
                aria-label="Kind of page"
                value={kind}
                onChange={(event) => setQuery('kind', event.target.value)}
              >
                <option value="">Every kind</option>
                {WIKI_KINDS.map(item => <option key={item} value={item}>{WIKI_KIND_LABELS[item]}</option>)}
              </select>
            ) : null}
          </div>
        )}

        {availabilityNotice ? <p className="wiki-collection__status" role="status">{availabilityNotice}</p> : null}
        {error ? <div className="wiki-index__error" role="alert">{error}</div> : null}

        {showingSince ? <FromKeptThreads pages={canonicalPages} /> : null}

        {showingSince && due ? <ComesDue due={due} onSettled={() => setDue(null)} /> : null}
        {showingSince && argues ? <ArguesWithYou reading={argues} onSettled={() => setArgues(null)} /> : null}

        {showingSince ? (
          <SinceYouLooked
            since={since}
            changes={visibleChanges}
            pageCount={canonicalPages.length}
            proposedCount={proposedCount}
          />
        ) : null}

        {emptyComposer || countedAbove || (toldAbove && !visiblePages.length) ? null : (
          <div className="wiki-collection__label">
            <span>
              {wikiSearch.trim()
                ? `${visiblePages.length} matching page${visiblePages.length === 1 ? '' : 's'}`
                : toldAbove
                  ? `${visiblePages.length} more page${visiblePages.length === 1 ? '' : 's'}`
                  : `${visiblePages.length} page${visiblePages.length === 1 ? '' : 's'}${scope === 'proposed' ? ' with a proposed change' : scope === 'papers' ? ' made for you' : kind ? ` · ${WIKI_KIND_LABELS[kind]}` : ''}`}
            </span>
          </div>
        )}

        {toldAbove && !visiblePages.length ? null : visiblePages.length ? (
          <ul className="wiki-collection__pages">
            {visiblePages.map((page) => {
              const row = collectionRowCopy(page, wikiSearch);
              const hit = collectionSearchHit(page, wikiSearch);
              return (
                <li key={row.id} className="wiki-collection__row" id={`row-${row.id}`}>
                  <div className="wiki-collection__row-line">
                    <Link className="wiki-collection__title" id={`open-${row.id}`} data-noeis-item to={wikiReadPath(row.id)}>
                      {row.title}
                    </Link>
                    <Link className="wiki-collection__open" to={wikiReadPath(row.id)} aria-label={`Read ${row.title}`}>
                      Read →
                    </Link>
                  </div>
                  {row.dek ? <p className="wiki-collection__dek">{row.dek}</p> : null}
                  {hit ? (
                    <div className="wiki-collection__hit">
                      <span className="wiki-collection__hit-kicker">In the current page</span>
                      {hit}
                    </div>
                  ) : null}
                  <div className="wiki-collection__meta">
                    <span className="wiki-collection__meta-left">
                      <span>{bylineFor(page)}</span>
                      {row.updatedAt ? <span>{formatSurfaceDate(row.updatedAt, { includeYear: true })}</span> : null}
                    </span>
                    {row.pending ? (
                      <Link className="wiki-collection__pending" to={wikiReadPath(row.id, 'review=1')}>
                        Proposed change
                      </Link>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          /* An empty Wiki needs no notice that it is empty: the composer
             below is the whole page. */
          emptyComposer ? null : (
            <EmptyState
              title={wikiSearch.trim() ? 'No pages match.' : 'No pages in this view.'}
              actions={wikiSearch.trim() ? <Button onClick={() => setWikiSearch('')}>Clear the search</Button> : null}
            >
              Search looks through the current text of pages in this view. Private thoughts and unaccepted proposals are separate.
            </EmptyState>
          )
        )}

        {pages.length >= INDEX_PAGE_LIMIT ? (
          <p className="wiki-collection__status">
            Showing the first {INDEX_PAGE_LIMIT} pages. Open the full workspace for the complete index.
          </p>
        ) : null}

        {emptyComposer ? (
          <section ref={composerRef} className="wiki-collection__composer" aria-label="Build a wiki page">
            <WikiCreationComposer key={composerMode} initialMode={composerMode} kinds={[composerMode]} />
          </section>
        ) : null}
      </section>
    </div>
  );

  if (loading || (hasAnyWikiContent == null && !curatedPages.length && !error)) {
    return (
      <main className="wiki-page wiki-collection" aria-busy="true">
        <h1 className="sr-only">Opening Wiki</h1>
        <p className="wiki-collection__status" role="status">Opening your pages…</p>
      </main>
    );
  }

  if (!loading && hasAnyWikiContent != null && !curatedPages.length) {
    return (
      <main className="wiki-page wiki-collection">
        {renderCollection(true)}
      </main>
    );
  }

  return (
    <main className="wiki-page wiki-collection">
      {renderCollection(false)}
    </main>
  );
};

export default WikiFrontPage;
