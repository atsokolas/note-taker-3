import { useLayoutEffect, useRef, useState } from 'react';
import {
  getArticleReadingState,
  saveArticleReadingState
} from '../../api/articleReadingState';
import { canonicalArticleSnapshot } from '../../utils/articlePassageAnchor';
import {
  anchorForReadingNode,
  readingCandidates,
  resolveReadingPlace,
  stoppedHereLine
} from './articleReadingPlace';

const keyOf = (place) => (place ? JSON.stringify(place.anchor) : '');
/* How long the line stays before it fades. The marks stay until you read on. */
const LINE_MS = 5000;

/* Where a place sits on the page decides whether it is worth returning to:
   on the first screen the page already opens there; on the last screen you
   finished the piece. Either way, no line. */
export const placeWorthReturning = (root, node) => {
  const top = node.getBoundingClientRect().top + window.scrollY;
  const end = root.getBoundingClientRect().bottom + window.scrollY;
  if (top < window.innerHeight) return false;
  const candidates = readingCandidates(root);
  if (candidates[candidates.length - 1] === node) return false;
  return end - top > window.innerHeight;
};

export default function useArticleReadingPlace({
  articleId,
  contentRef,
  contentKey,
  initialPlace,
  explicitDestination,
  focusOnArrival,
  flushRef,
  enabled
}) {
  const explicit = useRef(explicitDestination);
  explicit.current = explicitDestination;
  /* What this open did with your place: 'pending' until it knows, 'shown'
     when it returned you there, 'explicit' when a link chose the passage,
     'none' otherwise. A return greeting waits for 'none'. */
  const [arrival, setArrival] = useState({ articleId, value: 'pending' });
  useLayoutEffect(() => {
    if (!enabled || !articleId || !contentRef.current) return undefined;
    const root = contentRef.current;
    const arrive = (value) => setArrival((current) => (
      current.articleId === articleId && current.value !== 'pending' ? current : { articleId, value }
    ));

    let active = true,
      armed = false,
      moved = false,
      timer,
      fade,
      frame,
      marked = [],
      focused,
      lastKey = '',
      pending = null,
      inFlight = null;
    // Highlighting replaces the article DOM. Keep only the current passage list.
    let passages, stabilize, resize;
    const release = () => {
      resize?.disconnect();
      resize = null;
      stabilize = null;
    };
    const invalidate = records => {
      if (records.some(record => root.contains(record.target))) passages = null;
      stabilize?.();
    };
    const changes = new MutationObserver(invalidate);
    changes.observe(root, { childList: true, subtree: true });
    // Start where the last frame left off. Walk back to the top edge on
    // reverse scroll, then skip hidden passages and those above the edge.
    let first = 0;
    const visible = () => {
      if (!passages || changes.takeRecords().length) {
        passages = readingCandidates(root);
        first = 0;
      }
      const edge = 140;
      while (first > 0) {
        const previous = passages[first - 1].getBoundingClientRect();
        if (previous.height && previous.bottom <= edge) break;
        first--;
      }
      for (; first < passages.length; first++) {
        const rect = passages[first].getBoundingClientRect();
        if (rect.height > 0 && rect.bottom > edge) {
          return rect.top < window.innerHeight ? passages[first] : null;
        }
      }
      return null;
    };
    let initial = initialPlace ? null : visible();
    let lastVisible = null;
    let baselineKey = initial
      ? keyOf({ anchor: anchorForReadingNode(root, initial) })
      : '';
    let leftBaseline = false;
    const position = () => {
      if (!moved) return null;
      const node = visible() || lastVisible;
      if (!node || !root.contains(node)) return null;
      moved = false;
      const snapshot = canonicalArticleSnapshot(root);
      const anchor = anchorForReadingNode(root, node, snapshot);
      if (anchor && keyOf({ anchor }) !== baselineKey) leftBaseline = true;
      if (!leftBaseline) return null;
      return anchor
        ? {
            anchor,
            ratio:
              anchor.startOffsetApprox / Math.max(1, snapshot.fullText.length)
          }
        : null;
    };
    const persist = async (keepalive = false) => {
      const next = position();
      if (next) pending = next;
      if (!pending || keyOf(pending) === lastKey || inFlight) return;
      const place = pending;
      pending = null;
      try {
        inFlight = saveArticleReadingState(articleId, place, { keepalive });
        await inFlight;
        lastKey = keyOf(place);
      } catch (_) {
        // A failed background write never interrupts reading. Retain for a
        // later settled movement, visibility flush, or a return to this tab.
        pending = pending || place;
      } finally {
        inFlight = null;
        if (pending && keyOf(pending) !== keyOf(place)) persist(!active);
      }
    };
    // Save the paragraph before a manual move, even inside the scroll debounce.
    if (flushRef) flushRef.current = async () => {
      while (inFlight) await inFlight;
      await persist();
      if (pending && keyOf(pending) !== lastKey) throw new Error('Could not save your place.');
    };
    /* The marks say where you were until you start reading again. */
    const unmark = () => {
      release();
      window.clearTimeout(fade);
      marked.forEach((node) => {
        node.classList.remove('is-reading-place', 'is-reading-before', 'is-stopped-faded');
        delete node.dataset.stopped;
      });
      marked = [];
    };
    const restore = place => {
      if (!active) return;
      if (explicit.current) return arrive('explicit');
      if (!place || moved || leftBaseline) return arrive('none');
      const snapshot = canonicalArticleSnapshot(root);
      const found = resolveReadingPlace(root, place, snapshot);
      if (!found) return arrive('none');
      lastKey = keyOf(place);
      if (!focusOnArrival && !placeWorthReturning(root, found.node)) return arrive('none');
      passages = readingCandidates(root);
      const index = passages.indexOf(found.node);
      first = Math.max(0, index);
      const line = stoppedHereLine(place.visitedAt, { exact: found.exact });
      const mark = node => {
        initial = node;
        const before = passages[index - 1];
        node.classList.add('is-reading-place');
        node.dataset.stopped = line;
        before?.classList.add('is-reading-before');
        marked = [node, before].filter(Boolean);
        if (focusOnArrival) {
          if (!node.hasAttribute('tabindex')) {
            node.tabIndex = -1;
            focused = node;
          }
          node.focus({ preventScroll: true });
        }
      };
      mark(found.node);
      const align = () => initial.scrollIntoView?.({ block: 'start', behavior: 'instant' });
      align();
      baselineKey = keyOf({ anchor: anchorForReadingNode(root, initial, snapshot) });

      // Late highlights replace the nodes. Headers and images can also move
      // the passage in browsers without scroll anchoring. Never fight input.
      if (initialPlace && index >= 0) {
        const top = initial.getBoundingClientRect().top;
        stabilize = () => {
          if (explicit.current) return release();
          if (!root.contains(initial)) {
            passages = readingCandidates(root);
            const replacement = passages[index];
            if (replacement?.textContent !== initial.textContent) return release();
            mark(replacement);
          }
          if (Math.abs(initial.getBoundingClientRect().top - top) > 1) align();
        };
        // WebKit can swap the italic face before the first resize callback.
        document.fonts?.ready?.then(() => stabilize?.());
        const reader = root.parentElement;
        if (reader) changes.observe(reader, { childList: true });
        if (reader && typeof ResizeObserver !== 'undefined') {
          resize = new ResizeObserver(() => stabilize?.());
          resize.observe(reader);
        }
      }
      fade = window.setTimeout(() => {
        release();
        initial.classList.add('is-stopped-faded');
      }, LINE_MS);
      arrive('shown');
    };
    // Continue has already fetched a place (including a definite null).
    // Restore synchronously before the first paint, without a second request.
    if (explicit.current || initialPlace !== undefined) restore(initialPlace);
    else getArticleReadingState(articleId).then(restore).catch(() => { if (active) arrive('none'); });
    const arm = (event) => {
      release();
      if (
        event.type === 'pointerdown' &&
        event.clientX < document.documentElement.clientWidth &&
        !event.target?.closest?.('[data-reading-rail]')
      )
        return;
      if (
        event.type === 'keydown' &&
        ![
          'ArrowDown',
          'ArrowUp',
          'PageDown',
          'PageUp',
          'Home',
          'End',
          ' '
        ].includes(event.key)
      )
        return;
      if (
        event.target?.closest?.(
          'input, textarea, select, [contenteditable="true"], [role="dialog"]'
        )
      )
        return;
      armed = true;
    };
    const scroll = () => {
      if (!armed) return;
      moved = true;
      unmark();
      // A route change can detach the page before cleanup. Remember the node
      // while it is visible, but build its full source anchor only on flush.
      if (!frame) frame = window.requestAnimationFrame(() => {
        frame = null;
        const node = visible();
        if (node && node !== initial) leftBaseline = true;
        if (node) lastVisible = node;
      });
      window.clearTimeout(timer);
      timer = window.setTimeout(() => persist(), 1200);
    };
    const hide = () => {
      if (document.visibilityState === 'hidden') persist(true);
    };
    const pagehide = () => persist(true);
    const resume = () => {
      if (document.visibilityState === 'visible' && pending) persist();
    };
    window.addEventListener('pointerdown', arm, { passive: true });
    window.addEventListener('wheel', arm, { passive: true });
    window.addEventListener('touchmove', arm, { passive: true });
    window.addEventListener('keydown', arm);
    window.addEventListener('scroll', scroll, { passive: true, capture: true });
    document.addEventListener('visibilitychange', hide);
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('pagehide', pagehide);
    return () => {
      if (flushRef) flushRef.current = null;
      persist(true);
      active = false;
      changes.disconnect();
      window.clearTimeout(timer);
      window.cancelAnimationFrame(frame);
      unmark();
      focused?.removeAttribute('tabindex');
      window.removeEventListener('pointerdown', arm);
      window.removeEventListener('wheel', arm);
      window.removeEventListener('touchmove', arm);
      window.removeEventListener('keydown', arm);
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('pagehide', pagehide);
      document.removeEventListener('visibilitychange', hide);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [articleId, contentKey, contentRef, enabled, focusOnArrival, flushRef, initialPlace]);
  return arrival.articleId === articleId ? arrival.value : 'pending';
}
