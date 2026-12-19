import { useEffect, useReducer, useState } from 'react';
import { getReadingList } from '../../api/readingRoom';
import { createReadingSnapshot } from '../../system/authScopedSnapshotCache';
import { currentAccountId } from '../../utils/browserScope';
import { buildCanonicalArticlePath } from '../../utils/sourceRoutes';

export const readingSections = {
  reading: { id: 'reading-now', label: 'Reading now' },
  next: { id: 'up-next', label: 'Up next' },
  saw: { id: 'inbox', label: 'Inbox' }
};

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
  return { ...(account === result.account ? result : {}), refresh };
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
  const available = budget - (first.left || first.minutes || Infinity);
  const rest = list.next.filter(item => item !== first && item.minutes && item.minutes <= available);
  return [first, ...rest];
};
