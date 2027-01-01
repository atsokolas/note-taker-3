import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { articleDestination, libraryReturnLink } from '../utils/sourceRoutes';
import { Button } from './ui';
import { createHighlight, deleteHighlight } from '../api/highlights';
import { fileReadingProposal, getPushesAgainst } from '../api/judgmentResolution';
import EvergreenToggle from './EvergreenToggle';
import ReadingMove from './library/ReadingMove';
import PlacementSwitch from './PlacementSwitch';
import ReaderDetails from './reader/ReaderDetails';
import useTextSelection from './reader/useTextSelection';
import SelectionMenu from './reader/SelectionMenu';
import PassageThought from './reader/PassageThought';
import ReadFresh, { useReadFresh } from './reader/ReadFresh';
import { PASSAGES, walkPassages } from './reader/passageWalk';
import { previewPassage, scrollParentOf } from './reader/articleReadingPlace';
import useArticleReadingPlace from './reader/useArticleReadingPlace';
import ReadingRail from './reader/ReadingRail';
import ReturnGreeting from './reader/ReturnGreeting.jsx';
import FootnotePeek from './reader/FootnotePeek';
import { enlargeImage, ImageViewer, RestoreMedia } from './reader/ReaderMedia';
import OpenSource from './reader/OpenSource';
import usePassageOpens from './reader/usePassageOpens';
import { sourceKind } from './reader/readerDress';
import SecondReading, { AskForReading } from './reader/SecondReading';
import ExplainItBack, { useModelReads } from './reader/ExplainItBack';
import PassageDoor from './reader/PassageDoorView';
import { ArticleMargins, paragraphAt } from './margins/LibraryMargins';
import WhatItAdded from './added/WhatItAdded';
import SealedGuess from './reader/SealedGuess';
import { useMarginAsk } from './margins/MarginAnswer';
import useSourceWhereabouts from './reader/useSourceWhereabouts';
import OpenedLibraryPassage, { LibraryOriginReturn } from './wiki/open-sentence/OpenedLibraryPassage';
import { matchingReturnTicket } from './wiki/open-sentence/openSentenceJourney';
import {
  connectedJudgmentIds,
  pickFolioLine,
  rememberOpenedJudgment
} from './reader/folioModel';
import { handOffSentence, takeFirstPaint } from '../motion/columnMotion';
import { PLACES } from '../motion/crossings';
import { useFinePointer, usePrefersReducedMotion } from '../hooks/useMotionPreferences';
import { isGoToTypingTarget } from '../navigation/appNavigation';
import { knownHighlightColor } from '../constants/highlightColors';
import { placementOf, isParked } from '../pages/placementModel';
import { renderArticleContentWithHighlights } from '../utils/highlightMarkup';
import {
  markExactArticlePassage,
  readArticlePassageFragment
} from '../utils/articlePassageAnchor';
import { findExistingHighlightForSelection } from '../utils/libraryThinkSeam';
import { sourceLabel } from './library/libraryColumnModel';
import { formatCalendarDate } from '../utils/dateDisplay';
import { sourceTitle } from '../utils/sourceDisplayText';
import AddToProject from '../work/AddToProject';
import HangInMuseum from './museum/HangInMuseum';

const hasReadableContent = (value) => String(value || '').replace(/<[^>]*>/g, '').trim().length > 0;

const highlightIdsOf = (highlights = []) => (
  (Array.isArray(highlights) ? highlights : [])
    .map((item) => String(item?._id || item?.id || '').trim())
    .filter(Boolean)
);

const PASSAGE_SELECTOR = 'p, li, blockquote, h2, h3';

const passageText = (node) => String(node?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 180);

const revealCitedPassage = (target, reducedMotion, focusEvidence, focus = focusEvidence) => {
  target.scrollIntoView?.({ behavior: reducedMotion ? 'auto' : 'smooth', block: focusEvidence ? 'start' : 'center' });
  if (focus) {
    if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }
};

/* The passage on screen, before a highlight rewrites the article HTML.
   Replacing the body drops the scroll anchor, and the window jumps to the top. */
const holdReadingPlace = (root) => {
  if (!root || typeof window === 'undefined') return null;
  let held = null;
  [...root.querySelectorAll(PASSAGE_SELECTOR)].some((candidate) => {
    const rect = candidate.getBoundingClientRect();
    if (rect.height <= 0 || rect.bottom <= 96 || rect.top >= window.innerHeight) return false;
    held = { text: passageText(candidate), top: rect.top, scrollY: window.scrollY };
    return true;
  });
  return held || { text: '', top: null, scrollY: window.scrollY };
};

const restoreReadingPlace = (root, held) => {
  if (!held || typeof window === 'undefined') return;
  const match = held.text
    ? [...(root?.querySelectorAll(PASSAGE_SELECTOR) || [])].find((node) => passageText(node) === held.text)
    : null;
  if (match && held.top != null) {
    const delta = match.getBoundingClientRect().top - held.top;
    if (Math.abs(delta) < 1) return;
    const scroller = scrollParentOf(match);
    if (scroller === window) window.scrollBy({ top: delta, behavior: 'instant' });
    else if (typeof scroller.scrollBy === 'function') scroller.scrollBy({ top: delta, behavior: 'instant' });
    else scroller.scrollTop += delta;
    return;
  }
  if (Number.isFinite(held.scrollY) && Math.abs(window.scrollY - held.scrollY) > 1) {
    window.scrollTo({ top: held.scrollY, left: window.scrollX, behavior: 'instant' });
  }
};

const ArticleFolioLine = ({ line, articleId }) => {
  const reduced = usePrefersReducedMotion();
  const finePointer = useFinePointer();
  const arriving = useMemo(
    () => Boolean(articleId) && takeFirstPaint(`article-folio:${articleId}`),
    [articleId]
  );
  if (!line?.text || !line?.href) return null;
  const motion = arriving
    ? (reduced || !finePointer ? ' is-arriving is-reduced' : ' is-arriving')
    : '';
  return (
    <Link
      to={line.href}
      className={`article-folio${motion}`}
      data-testid="article-folio"
      onClick={(event) => {
        rememberOpenedJudgment(line.id);
        handOffSentence(line.text, event.currentTarget);
      }}
    >
      {line.text}
    </Link>
  );
};

/* When this source bears against a view you hold, one quiet line under the
   source record. It is the passage reading-talks-back already proposed on
   the view; filing it here is filing it there. */
export const PushesAgainst = ({ reading, onSettled }) => {
  const [filed, setFiled] = useState(false);
  const view = String(reading.view || '').replace(/[.\s]+$/, '');
  const file = async () => {
    setFiled(true);
    try {
      await fileReadingProposal({ pageId: reading.pageId, proposalId: reading.proposal.id, field: 'against' });
    } catch (_error) {
      setFiled(false);
    }
  };
  if (filed) {
    return <li>Added against <Link to={`/judgment/${encodeURIComponent(reading.pageId)}`}>your view</Link>.</li>;
  }
  return (
    <li className="article-pushes-against">
      This pushes against your view that <Link to={`/judgment/${encodeURIComponent(reading.pageId)}`}>{view}</Link>.{' '}
      <Button variant="quiet" onClick={file}>Add as “against”</Button>
      <Button variant="quiet" onClick={onSettled}>Not now</Button>
    </li>
  );
};

// Filing and undo are explicit. Scrolling only saves the paragraph.
function FinishReading({ placement, reason, onMove }) {
  const [receipt, setReceipt] = useState(null);
  const [status, setStatus] = useState('');
  const undo = placement === 'stream' && receipt;
  if (!undo && !isParked({ placement }) && placement !== 'reading') return null;

  const save = async () => {
    if (status === 'saving') return;
    setStatus('saving');
    try {
      if (undo) {
        await onMove(receipt.placement, receipt.reason);
        setReceipt(null);
      } else {
        const saved = await onMove('stream');
        setReceipt({ placement, reason: saved?.previousReason ?? reason });
      }
      setStatus('');
    } catch {
      setStatus('failed');
    }
  };
  return <span className="article-finish">
    <button type="button" aria-disabled={status === 'saving'} onClick={save}>{undo ? 'Put it back' : 'Mark as read'}</button>
    <span role="status">{status === 'saving' ? 'Saving…' : status === 'failed' ? 'Couldn’t save. Try again.' : undo ? 'Marked as read.' : ''}</span>
  </span>;
}

const ArticleReader = ({
  article: savedArticle,
  initialPlace,
  highlights = [],
  marksPending = false,
  focusedHighlightId = '',
  graphConnections = null,
  preferredClaimId = '',
  onMove,
  onHighlightOptimistic,
  onHighlightReplace,
  onHighlightRemove,
  onToggleEvergreen,
  onTogglePlacement,
  onOpenedSentence,
  onSelectPassage,
  onQuotePassage,
  onDraftPassage,
  onNext,
  onPrevious,
  sourceTrace = null
}) => {
  const [restored, setRestored] = useState(null);
  const [image, showImage] = useState(null);
  useEffect(() => { showImage(null); }, [savedArticle?._id]);
  const article = useMemo(() => restored && restored.id === savedArticle?._id
    ? { ...savedArticle, readerMedia: restored.readerMedia } : savedArticle, [savedArticle, restored]);
  const contentRef = useRef(null);
  const navigate = useNavigate();
  const location = useLocation() || { search: '', hash: '' };
  const titleRef = useRef(null);
  const readerRootRef = useRef(null);
  const menuRef = useRef(null);
  const reducedMotion = usePrefersReducedMotion();
  const [saveError, setSaveError] = useState('');
  const [undoable, setUndoable] = useState(null);
  useEffect(() => {
    if (!undoable) return undefined;
    const timer = window.setTimeout(() => setUndoable(null), 5000);
    return () => window.clearTimeout(timer);
  }, [undoable]);
  const [saving, setSaving] = useState(false);
  const [thought, setThought] = useState(null);
  const thoughtRequest = useRef('');
  useEffect(() => { setThought(null); }, [article?._id]);
  const articleId = article?._id;
  const [requested, setRequested] = useState(null);
  const request = requested?.context.id === articleId ? requested : null;
  const latest = request?.id || article?.readingHandoff;
  const readerReturn = libraryReturnLink(location.state, articleId);
  const focusEvidence = Boolean(readerReturn && location.state?.evidenceOrigin);
  const modelReads = useModelReads(articleId);
  const asking = useMarginAsk(articleId, modelReads);
  const reading = useReadFresh(readerRootRef, articleId, PASSAGES);
  const articlePlacement = article?.placement;
  /* Kept lives here rather than being read straight off the prop, so pressing
     it settles immediately instead of waiting for the article list to refetch.
     It resets when a different source is opened. */
  const [kept, setKept] = useState(Boolean(article?.evergreen));
  const [placement, setPlacement] = useState(() => placementOf(article));
  const [reason, setReason] = useState(article?.placementReason);
  /* When the reader last decided what this piece is, if it was in this sitting. */
  const [closedOn, setClosedOn] = useState(null);
  const [against, setAgainst] = useState(null);
  const [passageLocation, setPassageLocation] = useState(() => ({
    hash: typeof window === 'undefined' ? '' : window.location.hash,
    articleId: typeof window === 'undefined'
      ? ''
      : new URLSearchParams(window.location.search).get('articleId') || ''
  }));
  useEffect(() => { setKept(Boolean(article?.evergreen)); }, [article?._id, article?.evergreen]);
  useEffect(() => { setClosedOn(null); }, [articleId]);
  useEffect(() => {
    setPlacement(placementOf({ placement: articlePlacement }));
    setReason(article?.placementReason);
  }, [articleId, articlePlacement, article?.placementReason]);
  const { pages: folioPages, whereabouts, held: heldPassages } = useSourceWhereabouts(articleId, highlights);
  const inkedHighlights = usePassageOpens({ articleId, highlightId: focusedHighlightId, highlights });
  const html = useMemo(
    () => renderArticleContentWithHighlights(article, inkedHighlights, focusedHighlightId),
    [article, inkedHighlights, focusedHighlightId]
  );
  const dress = useMemo(() => sourceKind(article), [article]);
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const readLocation = () => setPassageLocation({
      hash: window.location.hash,
      articleId: new URLSearchParams(window.location.search).get('articleId') || ''
    });
    readLocation();
    window.addEventListener('hashchange', readLocation);
    return () => window.removeEventListener('hashchange', readLocation);
  }, [articleId, location.hash, location.search]);
  const passageFragment = useMemo(
    () => (String(articleId || '') === passageLocation.articleId
      ? readArticlePassageFragment(passageLocation.hash, articleId)
      : { status: 'absent', anchor: null }),
    [articleId, passageLocation]
  );
  const passageQuery = !location.hash && location.state?.passageQuery;
  const passageReturn = useMemo(() => {
    if ((!passageQuery && passageFragment.status !== 'ready') || focusedHighlightId) {
      return { html, status: passageFragment.status };
    }
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const anchor = passageQuery ? previewPassage(doc.body, { query: passageQuery }) : passageFragment.anchor;
    if (!anchor) return { html, status: 'missing' };
    const resolved = markExactArticlePassage(doc.body, anchor);
    return { html: doc.body.innerHTML, status: resolved.status };
  }, [html, passageFragment, passageQuery, focusedHighlightId]);
  const contentMarkup = useMemo(() => ({ __html: passageReturn.html }), [passageReturn.html]);
  const focusedHighlight = useMemo(() => (
    highlights.find((item) => String(item?._id || item?.id || '') === String(focusedHighlightId)) || null
  ), [focusedHighlightId, highlights]);
  useEffect(() => {
    const requested = new URLSearchParams(location.search).get('thought') === '1';
    const request = `${articleId}:${focusedHighlightId}:${location.key || location.search}`;
    if (!requested) { thoughtRequest.current = ''; return; }
    if (focusedHighlight && thoughtRequest.current !== request) {
      thoughtRequest.current = request;
      setThought(focusedHighlight);
    }
  }, [articleId, focusedHighlightId, focusedHighlight, location.key, location.search]);
  const focusedPassageIsInArticle = Boolean(focusedHighlightId)
    && html.includes(`data-highlight-id="highlight-${focusedHighlightId}"`);
  /* A source with no text of its own, a book above all, is read elsewhere
     and written about at its desk, on a page of its own. A second copy of a
     book that went onto the shelf opens the book it went into. */
  const atDesk = Boolean(article) && (Boolean(article.mergedInto) || (
    !hasReadableContent(article.content)
    && (highlights.length > 0 || /^import:\/\//.test(article.url || ''))
  ));
  const focusedPassage = focusedHighlight && !focusedPassageIsInArticle
    ? focusedHighlight
    : null;
  const { selectionState, clearSelection } = useTextSelection({
    containerRef: contentRef,
    menuRef
  });
  const selectionKey = `${selectionState.text || ''}:${selectionState.anchor?.startOffsetApprox ?? ''}`;
  const folioLine = useMemo(() => pickFolioLine(folioPages, {
    articleId: article?._id,
    highlightIds: highlightIdsOf(highlights),
    connectedPageIds: connectedJudgmentIds(graphConnections),
    preferredId: preferredClaimId,
    search: typeof window === 'undefined' ? '' : window.location.search
  }), [article?._id, folioPages, graphConnections, highlights, preferredClaimId]);

  useEffect(() => {
    let live = true;
    setAgainst(null);
    if (articleId) getPushesAgainst(articleId).then((reading) => { if (live) setAgainst(reading); }).catch(() => {});
    return () => { live = false; };
  }, [articleId]);


  const keep = async (next) => {
    const saved = await onToggleEvergreen(article._id, next);
    setKept(Boolean(saved?.evergreen ?? next));
    setClosedOn(new Date());
  };

  const flushReadingPlace = useRef(null);
  const park = async (next, note) => {
    if (next === 'later' || next === 'setAside') {
      const origin = titleRef.current;
      /* A source leaving the reading for a pile: the first of the four
         crossings, and the one a reader makes most often. */
      if (origin) {
        handOffSentence(sourceTitle(article), origin, {
          from: PLACES.READER,
          to: PLACES.PILE
        });
      }
    }
    const saved = note ? await onTogglePlacement(articleId, next, note) : await onTogglePlacement(articleId, next);
    setReason(saved?.placementReason ?? note);
    setPlacement(placementOf({ placement: saved?.placement ?? next }));
    setClosedOn(new Date());
    return saved;
  };
  const move = async (next, note) => {
    await flushReadingPlace.current?.();
    return park(next, note);
  };

  const passageDoorFor = (highlight, index) => {
    const highlightId = highlight?._id || highlight?.id || '';
    if (!highlightId) return null;
    return (
      <PassageDoor
        key={`passage-door-${highlightId}-${index}`}
        articleId={article?._id || ''}
        highlightId={highlightId}
        pages={folioPages}
        preferredId={preferredClaimId}
        text={highlight?.text || ''}
      />
    );
  };

  /* The reader's one keyboard. J and K walk the paragraphs, N and P turn to
     the next and previous piece in the list it was opened from, and H, T and
     A act on a selection while its menu is open. Typing and shortcuts are
     left alone. On the document, so the reader claims these before the
     app's own moves hear them. */
  const keys = useRef({});
  useEffect(() => {
    const press = (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isGoToTypingTarget(event.target)) return;
      const action = keys.current[String(event.key || '').toLowerCase()];
      if (!action) return;
      event.preventDefault();
      action();
    };
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, []);

  useEffect(() => {
    if (!selectionState.isOpen) return;
    setSaveError('');
  }, [selectionKey, selectionState.isOpen]);

  const passageIsInteractive = Boolean(onSelectPassage && !reading.readFresh);
  useEffect(() => {
    const marks = contentRef.current?.querySelectorAll('mark[data-highlight-id]');
    marks?.forEach(mark => {
      if (passageIsInteractive) {
        mark.tabIndex = 0;
        mark.setAttribute('role', 'button');
      } else {
        mark.removeAttribute('tabindex');
        mark.removeAttribute('role');
      }
    });
  }, [contentMarkup, passageIsInteractive]);

  const chooseMarkedPassage = event => {
    if (enlargeImage(event, showImage)) return;
    if (!passageIsInteractive || event.target.closest?.('a, button, [data-reader-control]')) return;
    const mark = event.target.closest?.('mark[data-highlight-id]');
    if (!mark || mark.getAttribute('role') !== 'button' || window.getSelection()?.toString()) return;
    const id = mark.dataset.highlightId.replace(/^highlight-/, '');
    if (event.type === 'keydown') event.preventDefault();
    if (id !== String(focusedHighlightId)) onSelectPassage(id);
    else readerRootRef.current?.querySelector('.article-passage-use > summary')?.focus();
  };

  useEffect(() => {
    if (!focusedHighlightId || !readerRootRef.current) return undefined;
    const target = readerRootRef.current.querySelector(
      `[data-highlight-id="highlight-${focusedHighlightId}"]`
    );
    if (!target) return undefined;
    revealCitedPassage(target, reducedMotion, focusEvidence, true);
    target.classList.add('is-cited-passage');
    const timeout = window.setTimeout(() => target.classList.remove('is-cited-passage'), 1600);
    return () => window.clearTimeout(timeout);
  }, [focusedHighlightId, focusedPassage, html, focusEvidence, reducedMotion]);

  useEffect(() => {
    if (passageReturn.status !== 'found' || !contentRef.current) return undefined;
    const targets = [...contentRef.current.querySelectorAll('[data-transient-passage="true"]')];
    const target = targets[0];
    if (!target) return undefined;
    revealCitedPassage(target, reducedMotion, focusEvidence);
    const timeout = window.setTimeout(() => {
      targets.forEach((node) => node.classList.remove('is-cited-passage'));
    }, 1600);
    return () => window.clearTimeout(timeout);
  }, [passageReturn, focusEvidence, reducedMotion]);

  const passageReturnStatus = (() => {
    if (passageReturn.status === 'missing') {
      return 'This passage is no longer present exactly as it was selected. The article is still here.';
    }
    if (passageReturn.status === 'ambiguous') {
      return 'This passage appears more than once and its exact place could not be confirmed. The article is still here.';
    }
    if (passageReturn.status === 'malformed' || passageReturn.status === 'oversize') {
      return 'This passage link could not be read. The article is still here.';
    }
    return '';
  })();

  const readingContent = article?.readerMedia?.article || article?.content;
  const arrival = useArticleReadingPlace({
    articleId, contentRef, initialPlace, contentKey: readingContent,
    flushRef: flushReadingPlace,
    ...articleDestination(location, focusedHighlightId),
    enabled: Boolean(articleId && hasReadableContent(readingContent))
  });
  // The URL changes a render before the old article leaves the screen.
  const fromQueue = Boolean(location.state?.readingTrail && new URLSearchParams(location.search).get('articleId') === articleId);
  useLayoutEffect(() => {
    if (fromQueue && arrival === 'none' && document.activeElement === document.body) {
      titleRef.current?.focus({ preventScroll: true });
    }
  }, [articleId, arrival, fromQueue]);
  const highlightSignature = highlightIdsOf(highlights).join('\n') + (article?.readerMedia ? ':media' : '');
  const seenHighlights = useRef(highlightSignature);
  const readingAnchor = useRef(null);
  if (seenHighlights.current !== highlightSignature) {
    readingAnchor.current = holdReadingPlace(contentRef.current);
    seenHighlights.current = highlightSignature;
  }
  useLayoutEffect(() => {
    const held = readingAnchor.current;
    readingAnchor.current = null;
    if (held) restoreReadingPlace(contentRef.current, held);
  }, [highlightSignature]);

  if (!article) {
    keys.current = {};
    return (
      <div className="article-reader-empty">
        <p className="muted">Select an article to start reading.</p>
      </div>
    );
  }

  const moveReading = onTogglePlacement && (
    <ReadingMove key={'move-' + articleId} title={article.title} onMove={move} />
  );
  const forumLink = article.importMeta?.provider === 'forum' && !hasReadableContent(readingContent);
  const discussion = forumLink && article.importMeta.sourceType === 'discussion'
    && /^\/forum\/[a-f\d]{24}$/i.test(article.importMeta.sourcePath);
  const published = formatCalendarDate(article.publicationDate);
  const closedDate = (at) => formatCalendarDate(closedOn || at);
  const closingLine = kept
    ? `Kept for good${closedDate(article.evergreenAt) ? ` on ${closedDate(article.evergreenAt)}` : ''}.`
    : placement === 'setAside'
      ? `Added to Up next${closedDate(article.placementAt) ? ` on ${closedDate(article.placementAt)}` : ''}.`
      : '';

  const persistHighlight = async (afterSave, inkChoice) => {
    if (!article || !selectionState.text) {
      setSaveError('That selection was lost before it could be saved. Select the sentence again.');
      return;
    }
    const highlightText = selectionState.text;
    const highlightAnchor = selectionState.anchor;
    const existingHighlight = findExistingHighlightForSelection({
      highlights,
      text: highlightText,
      anchor: highlightAnchor
    });
    if (existingHighlight) {
      clearSelection();
      afterSave?.(existingHighlight);
      return;
    }
    setSaveError('');
    setUndoable(null);
    setSaving(true);
    /* A colour the reader picked, or the default. Never one from nowhere. */
    const ink = knownHighlightColor(inkChoice);
    const tempId = `temp-${Date.now()}`;
    const optimisticHighlight = {
      _id: tempId,
      text: highlightText,
      tags: [],
      color: ink,
      articleId: article._id,
      articleTitle: article.title,
      createdAt: new Date().toISOString(),
      anchor: highlightAnchor
    };
    onHighlightOptimistic?.(optimisticHighlight);
    clearSelection();
    try {
      const created = await createHighlight({
        articleId: article._id,
        text: highlightText,
        tags: [],
        anchor: highlightAnchor,
        color: ink
      });
      if (created?._id) {
        const normalizedCreated = {
          ...optimisticHighlight,
          ...created,
          _id: created._id
        };
        onHighlightReplace?.(tempId, normalizedCreated);
        if (afterSave) afterSave(normalizedCreated);
        else if (highlightAnchor) setUndoable({ articleId, highlightId: created._id });
      } else {
        throw new Error('Missing highlight');
      }
    } catch (err) {
      onHighlightRemove?.(tempId);
      setSaveError(err.response?.data?.error || 'That did not save.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateHighlight = ink => persistHighlight(undefined, ink);
  const undoHighlight = async () => {
    setUndoable(null);
    try {
      await deleteHighlight(undoable);
      onHighlightRemove?.(undoable.highlightId);
    } catch {
      setSaveError('Could not undo. Your highlight is still here.');
    }
  };

  /* Asking about a selection keeps nothing: the answer opens in the margin
     beside the paragraph the selection begins in. */
  const askAboutSelection = () => {
    const selection = window.getSelection?.();
    const { rect } = selectionState;
    const node = selection?.rangeCount
      ? selection.getRangeAt(0).startContainer
      : rect && document.elementFromPoint?.(rect.left + 1, rect.top + rect.height / 2);
    const at = paragraphAt(contentRef.current, node);
    if (!at) return;
    asking.ask({ ...at, selection: selectionState.text });
    clearSelection();
  };

  const leaveThought = () => persistHighlight(highlight => {
    setThought(highlight);
    const params = new URLSearchParams(location.search);
    params.set('articleId', articleId);
    params.set('highlightId', highlight._id);
    params.delete('exploration');
    params.set('thought', '1');
    navigate({ pathname: '/library', search: params.toString(), hash: '' });
  });
  const ask = asking.available ? askAboutSelection : undefined;
  const menuOpen = selectionState.isOpen && !reading.readFresh && !marksPending;
  const walk = (step) => () => walkPassages(readerRootRef.current, step, { reducedMotion });
  keys.current = {
    j: walk(1),
    k: walk(-1),
    n: onNext,
    p: onPrevious,
    ...(menuOpen && !saving ? { h: handleCreateHighlight, t: leaveThought, a: ask } : {})
  };

  if (atDesk) {
    return <Navigate replace to={`/books/${article.mergedInto || article._id}${focusedHighlightId ? `?highlight=${focusedHighlightId}` : ''}`} />;
  }

  return (
    <div className="article-reader" ref={readerRootRef} data-read-fresh={reading.readFresh || undefined} data-source-kind={dress || undefined}>
      {menuOpen && (
        <SelectionMenu
          ref={menuRef}
          rect={selectionState.rect}
          saving={saving}
          onHighlight={handleCreateHighlight}
          onClose={clearSelection}
          onWorkWithPassage={() => {
            if (selectionState.text.trim().length > 4000) {
              setSaveError('Choose a passage of 4000 characters or fewer to start writing.');
              return;
            }
            return persistHighlight(highlight => {
              const params = new URLSearchParams(location.search);
              params.set('articleId', articleId);
              params.set('highlightId', highlight._id);
              params.set('exploration', '1');
              navigate({ pathname: '/library', search: params.toString(), hash: '' });
            });
          }}
          onThought={leaveThought}
          onAsk={ask}
        />
      )}
      <div className="article-reader-header">
        <div>
          {/* Provenance as typography: where a piece came from sits above its
              title in small caps, the way a masthead names its paper. It was
              buried in the meta row below, reading as one more link. */}
          {sourceLabel(article) ? (
            <p className="article-reader-provenance">{sourceLabel(article)}</p>
          ) : null}
          <h1 ref={titleRef} tabIndex={fromQueue ? -1 : undefined} className="article-reader-title">{article.readerMedia?.title || article.title || 'Untitled article'}</h1>
          <p className="article-reader-meta" hidden={!published}>{published}</p>
          {placement !== 'stream' && reason ? <p className="article-reader-why">{reason}</p> : null}
          {folioLine ? <ArticleFolioLine line={folioLine} articleId={article._id} /> : null}
        </div>
        <div className="article-reader-decisions">
          {forumLink && (discussion
            ? <Link to={article.importMeta.sourcePath}>Open discussion</Link>
            : <OpenSource key={articleId} article={article} />)}
          {moveReading}
          {!forumLink && <ReadFresh {...reading} />}
          <ReaderDetails key={'actions-' + articleId} summary="Article actions" className="article-source-actions" data-reader-control>
            <div className="article-source-actions__items">
              {!forumLink && <OpenSource article={article} />}
              <RestoreMedia article={article} onRestored={setRestored} />
              <AddToProject kind="article" id={article._id} title={article.title} />
              <HangInMuseum kind="article" id={article._id} />
              {/^https?:\/\//i.test(article.url) && <Link to={`/forum/share/article/${article._id}`}>Discuss in Forum</Link>}
              {onTogglePlacement ? (
                <PlacementSwitch reminderOnly
                  articleId={article?._id}
                  placement={placement}
                  folderName={article?.folder?.name}
                  asFeed={Boolean(article?.folder?.asFeed)}
                  onChange={park}
                />
              ) : null}
              {onToggleEvergreen ? (
                <EvergreenToggle
                  evergreen={kept}
                  label={kept ? 'Kept for good' : 'Keep for good'}
                  onChange={keep}
                />
              ) : null}
              {onMove ? <button type="button" className="source-decision" onClick={onMove}>Move</button> : null}
            </div>
          </ReaderDetails>
        </div>
      </div>
      {latest && <SecondReading key={latest} articleId={articleId} latest={latest} initial={request} hidden={reading.readFresh} onRequested={setRequested} />}
      {new URLSearchParams(location.search).has('searchMissing') ? <p role="status">The matching text could not be located in the readable source. Your source record is still here.</p> : null}
      {passageReturnStatus ? (
        <p className="status-message" role="status">{passageReturnStatus}</p>
      ) : null}
      {!focusedHighlight && passageFragment.status === 'ready' ? (
        <LibraryOriginReturn ticket={matchingReturnTicket({ articleId, passage: passageFragment.anchor.text, anchor: passageFragment.anchor })} />
      ) : null}
      <ReturnGreeting key={`greeting:${articleId}`} article={article} highlights={highlights} arrival={arrival} contentRef={contentRef} />
      {articleId ? (
        <OpenedLibraryPassage
          key={`passage:${articleId}`}
          article={article}
          readFresh={reading.readFresh}
          highlight={focusedHighlight}
          highlights={highlights}
          focusedHighlightId={focusedHighlightId}
          rootRef={readerRootRef}
          contentHtml={html}
          inArticle={!focusedPassage}
          onOpenedText={onOpenedSentence}
          onQuotePassage={onQuotePassage}
          onDraftPassage={onDraftPassage}
        />
      ) : null}
      <div
        className="article-reader-content reader"
        ref={contentRef}
        onClick={chooseMarkedPassage}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') chooseMarkedPassage(event);
        }}
        dangerouslySetInnerHTML={contentMarkup}
      />
      {image && <ImageViewer image={image} close={() => showImage(null)} />}
      <FootnotePeek contentRef={contentRef} />
      <ArticleMargins
        articleId={articleId}
        contentRef={contentRef}
        frameRef={readerRootRef}
        contentKey={readingContent}
        layoutKey={contentMarkup.__html}
        hidden={Boolean(reading.readFresh)}
        asking={asking}
      />
      <div className="article-passage-threads" aria-label="Connections to held judgments">
        {highlights
          .filter((highlight) => !heldPassages.has(String(highlight?._id || highlight?.id || '')))
          .map(passageDoorFor)}
      </div>
      {/* The source record — who wrote it, when it was saved, where else it is
          used — sat between the headline and the first paragraph, so every
          article opened onto a panel instead of onto its text. It is the same
          record; it is now at the end, where you read it after the piece
          rather than instead of starting it. */}
      {thought ? <PassageThought key={thought._id} articleId={articleId} highlight={thought} contentRef={contentRef}
        contentHtml={contentMarkup.__html} onSaved={onHighlightReplace} onClose={() => setThought(null)} /> : null}
      {focusedHighlight?.note && !thought ? <button className="article-thought-reopen" onClick={() => setThought(focusedHighlight)}>Your thought: {focusedHighlight.note}</button> : null}
      <SealedGuess articleId={articleId} contentRef={contentRef} layoutKey={contentMarkup.__html} hidden={Boolean(reading.readFresh)} />
      {onToggleEvergreen && onTogglePlacement ? (
        /* Done reading: what this piece is now, in one line. No modal. */
        <p className={`article-done${kept || placement === 'setAside' ? ' is-settled' : ''}`} data-reader-control>
          <button type="button" aria-pressed={kept} onClick={() => keep(!kept)}>Keep for good</button>
          {moveReading}
          <FinishReading key={articleId} placement={placement} reason={reason} onMove={move} />
        </p>
      ) : null}
      {articleId && article.content && !reading.readFresh && (
        <AskForReading key={articleId} articleId={articleId} again={Boolean(latest)} onRequested={handoff => {
          setRequested(handoff);
          titleRef.current?.scrollIntoView?.({ block: 'start' });
        }} />
      )}
      <WhatItAdded articleId={articleId} contentKey={highlights.length} hidden={Boolean(reading.readFresh)} />
      <ExplainItBack articleId={articleId} available={modelReads} />
      {sourceTrace}
      {closingLine || whereabouts.length || against ? (
        <ul className="article-whereabouts" aria-label="Where this piece went">
          {against ? <PushesAgainst key={against.proposal.id} reading={against} onSettled={() => setAgainst(null)} /> : null}
          {closingLine ? <li>{closingLine}</li> : null}
          {whereabouts.map((line) => (
            <li key={line.id}>{line.lead} <Link to={line.href}>{line.title}</Link>.</li>
          ))}
        </ul>
      ) : null}
      <ReadingRail
        layoutKey={contentMarkup.__html}
        readFresh={reading.readFresh}
        contentRef={contentRef}
        action={moveReading}
        notice={saveError || (undoable?.articleId === articleId && !reading.readFresh && !menuOpen && !focusedHighlightId && (
          <>Highlighted <button type="button" onClick={undoHighlight}>Undo</button></>
        ))}
        returnLink={readerReturn ? (
          <Link
            to={readerReturn.to}
            state={readerReturn.state}
          >{readerReturn.label}</Link>
        ) : null}
      />
    </div>
  );
};

export default ArticleReader;
