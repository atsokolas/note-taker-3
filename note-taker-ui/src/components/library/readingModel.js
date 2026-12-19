import { useEffect, useReducer, useState } from 'react';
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
      if (live && currentAccountId() === account) setResult({ account, list });
    }, () => {
      if (live) setResult(previous => ({ ...previous, failed: true }));
    });
    return () => { live = false; };
  }, [account, revision]);
  const applyOrder = (lane, rows) => {
    setResult(previous => previous.account === account
      ? { account, list: { ...previous.list, [lane]: rows, hasOrder: true } }
      : previous);
  };
  return { ...(account === result.account ? result : {}), refresh, applyOrder };
};

export const readPath = item => {
  if (item.book) return '/books/' + item.id;
  if (item.writer && item.id === item.writer._id) return '/library/writers/' + item.id + '?open=next';
  return buildCanonicalArticlePath(item.id);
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
