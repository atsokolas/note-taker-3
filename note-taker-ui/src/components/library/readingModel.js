import { useEffect, useReducer, useRef, useState } from 'react';
import { cancelReadingPress, prepareReadingOpen, prepareReadingPlace } from '../../api/articleReadingState';
import { getReaderQueue, getReadingList } from '../../api/readingRoom';
import { createReadingSnapshot } from '../../system/authScopedSnapshotCache';
import { currentAccountId } from '../../utils/browserScope';
import { buildCanonicalArticlePath } from '../../utils/sourceRoutes';
import { prepareRoom } from '../../navigation/roomModules';

const snapshot = createReadingSnapshot(getReadingList);
const queue = createReadingSnapshot(getReaderQueue);
const cachedQueue = () => queue.peek() ?? snapshot.peek();

// An open reader can borrow Library's ordered rows. A cold open or a return
// from another app must never trigger Library's writer progress reconciliation.
export const useReading = ({ preview = false } = {}) => {
  const account = currentAccountId();
  const source = preview ? queue : snapshot;
  const [result, setResult] = useState(() => ({ account, list: preview ? cachedQueue() : snapshot.peek() }));
  const [revision, refresh] = useReducer(value => value + 1, 0);
  const pending = useRef(null);
  useEffect(() => {
    if (!account) return undefined;
    const warm = preview && !revision && cachedQueue();
    const read = warm ? Promise.resolve(warm) : source.read({ force: true });
    pending.current = read;
    const current = () => pending.current === read && currentAccountId() === account;
    read.then(list => {
      if (current()) {
        if (!preview) queue.reset();
        setResult(previous => {
          const sameAccount = previous.account === account;
          if (sameAccount && previous.list === list && !previous.failed) return previous;
          if (sameAccount && previous.list?.upNext?.version > list?.upNext?.version) return previous;
          return { account, list };
        });
      }
    }, () => {
      if (current()) setResult(previous => ({ account, list: previous.account === account ? previous.list : null, failed: true }));
    });
    // An agent can arrange the queue while the reader is in another app.
    window.addEventListener('focus', refresh);
    return () => {
      pending.current = null;
      window.removeEventListener('focus', refresh);
    };
  }, [account, revision, preview, source]);
  const applyOrder = (lane, rows, upNext) => {
    setResult(previous => previous.account === account && !(previous.list?.upNext?.version > upNext?.version)
      ? { account, list: { ...previous.list, [lane]: rows, upNext: upNext ?? previous.list.upNext, hasOrder: true } }
      : previous);
  };
  const applyRemoval = (item, articleId) => {
    // Placement changes don't bump the queue version. Discard any older read.
    pending.current = null;
    setResult(previous => {
      if (previous.account !== account || !previous.list) return previous;
      const next = previous.list.next.filter(row => row.id !== item.id);
      return { account, list: { ...previous.list, next }, removed: { articleId, item } };
    });
  };
  return { ...(account === result.account ? result : {}), refresh, applyOrder, applyRemoval };
};

export const readingLink = item => {
  const state = { resumeReading: true };
  if (item.book) return { to: '/books/' + item.id, state };
  if (item.writer && item.id === item.writer._id) {
    return { to: '/library/writers/' + item.id + '?open=next', state };
  }
  const modified = event => event.isPrimary === false || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey;
  const link = { to: buildCanonicalArticlePath(item.id), state, onClick: event => {
    if (event.defaultPrevented || modified(event) || event.button !== 0) return;
    prepareReadingOpen(item.id);
  } };
  if (!item.ratio) return link;
  const prepare = event => {
    if (modified(event)) return;
    if (event.type === 'keydown' && (event.key !== 'Enter' || event.repeat)) return;
    if (event.type === 'pointerdown' && event.button !== 0) return;
    if (event.type === 'pointerenter' && event.pointerType !== 'mouse') return;
    prepareReadingPlace(item.id);
    prepareRoom('/library');
  };
  return {
    ...link, onPointerEnter: prepare, onFocus: prepare, onPointerDown: prepare, onKeyDown: prepare,
    onPointerCancel: cancelReadingPress, onBlur: cancelReadingPress,
    // Touch pointer leaves on release before click; that is not abandoned intent.
    onPointerLeave: event => { if (event.pointerType === 'mouse') cancelReadingPress(); }
  };
};

export const duration = item => {
  if (item.book) return item.page ? 'Page ' + item.page : 'Book';
  if (Number.isFinite(item.left) && item.left > 0) return item.left + ' min left';
  return Number.isFinite(item.minutes) && item.minutes > 0 ? item.minutes + ' min' : '';
};

export const eveningChoices = (list, budget) => {
  const first = list.reading[0] || list.next[0];
  if (!first) return [];
  const time = item => item.left || item.minutes || Infinity;
  if (budget === 'order') return [first, ...list.next.filter(item => item !== first)];
  const available = budget - time(first);
  const rest = list.next.filter(item => item !== first && time(item) <= available);
  return [first, ...rest];
};
