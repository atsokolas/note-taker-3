import { useEffect, useReducer, useState } from 'react';
import { cancelReadingPress, prepareReadingPlace } from '../../api/articleReadingState';
import { getReadingList } from '../../api/readingRoom';
import { createReadingSnapshot } from '../../system/authScopedSnapshotCache';
import { currentAccountId } from '../../utils/browserScope';
import { buildCanonicalArticlePath } from '../../utils/sourceRoutes';

const snapshot = createReadingSnapshot(getReadingList);
export const useReading = () => {
  const account = currentAccountId();
  const [result, setResult] = useState(() => ({ account, list: snapshot.peek() }));
  const [revision, refresh] = useReducer(value => value + 1, 0);
  useEffect(() => {
    if (!account) return undefined;
    let live = true;
    snapshot.read({ force: true }).then(list => {
      if (live && currentAccountId() === account) {
        setResult(previous => previous.account === account && previous.list?.upNext?.version > list?.upNext?.version
          ? previous : { account, list });
      }
    }, () => {
      if (live) setResult(previous => ({ ...previous, failed: true }));
    });
    // An agent can arrange the queue while the reader is in another app.
    window.addEventListener('focus', refresh);
    return () => {
      live = false;
      window.removeEventListener('focus', refresh);
    };
  }, [account, revision]);
  const applyOrder = (lane, rows, upNext) => {
    setResult(previous => previous.account === account && !(previous.list?.upNext?.version > upNext?.version)
      ? { account, list: { ...previous.list, [lane]: rows, upNext: upNext ?? previous.list.upNext, hasOrder: true } }
      : previous);
  };
  return { ...(account === result.account ? result : {}), refresh, applyOrder };
};

export const readingLink = item => {
  const state = { resumeReading: true };
  if (item.book) return { to: '/books/' + item.id, state };
  if (item.writer && item.id === item.writer._id) {
    return { to: '/library/writers/' + item.id + '?open=next', state };
  }
  const link = { to: buildCanonicalArticlePath(item.id), state };
  if (!item.ratio) return link;
  const prepare = event => {
    if (event.isPrimary === false || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    if (event.type === 'keydown' ? event.key !== 'Enter' || event.repeat : event.button !== 0) return;
    prepareReadingPlace(item.id);
  };
  return { ...link, onPointerDown: prepare, onPointerCancel: cancelReadingPress, onKeyDown: prepare };
};

export const duration = item => {
  if (item.book) return item.page ? 'Page ' + item.page : 'Book';
  if (item.left) return item.left + ' min left';
  return item.minutes ? item.minutes + ' min' : '';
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
