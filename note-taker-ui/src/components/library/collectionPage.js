import { getLibraryCollection } from '../../api/libraryCollection';
import { getLibraryScope } from '../../system/authScopedSnapshotCache';
import { currentAccountId, scopedKey } from '../../utils/browserScope';
import { clearCached, getCached, setCached } from '../../utils/cache';

export const PAGE_SIZE = 40;
export const PAGE_LIMIT = 100;
export const MAX_RESTORED_ROWS = 1000;
export const restoredCount = saved => Math.max(PAGE_SIZE, Math.min(saved.loaded || 0, MAX_RESTORED_ROWS));
const preparedKey = (filters, limit) => `library:first-page:${getLibraryScope()}:${filters}:${limit}`;

export const collectionRoute = searchParams => {
  const scope = searchParams.get('scope') || 'all';
  const folderId = searchParams.get('folderId') || '';
  const topicId = searchParams.get('topic') || '';
  const shelfFolderId = scope === 'feed' ? topicId : folderId;
  const requestedArticleId = searchParams.get('articleId') || '';
  const articleQuery = searchParams.get('aq') || '';
  const showSuppressedItems = searchParams.get('showSuppressed') === '1';
  const sourceView = ['recent', 'active', 'needs_review', 'unconnected']
    .includes(searchParams.get('sourceView'))
    ? searchParams.get('sourceView')
    : 'recent';
  const collectionView = scope !== 'highlights' && sourceView === 'recent';
  const collectionSort = ['oldest', 'title'].includes(searchParams.get('sort')) ? searchParams.get('sort') : 'recent';
  return {
    scope, folderId, shelfFolderId, requestedArticleId, articleQuery, showSuppressedItems,
    sourceView, collectionView, collectionSort
  };
};

export const collectionFilters = (scope, folderId, query, sort, showSuppressed) =>
  JSON.stringify({ scope, folderId, query, sort, showSuppressed });

export const returnKey = filters => currentAccountId() ? scopedKey(`library.return:${filters}`) : '';
export const getSaved = (key) => {
  try {
    return JSON.parse(sessionStorage.getItem(key)) || {};
  } catch (_) {
    return {};
  }
};

const pageOptions = (filters, offset, limit) => {
  const options = JSON.parse(filters);
  return { ...options, showSuppressed: options.showSuppressed ? '1' : '0', offset, limit };
};

// A direct visit can start its page while the router downloads. Only the matching
// mount may take it, once. A write, sign-out or different page always reads afresh.
export const prepareCollection = searchParams => {
  const {
    scope, shelfFolderId, articleQuery, collectionSort, showSuppressedItems, collectionView, requestedArticleId
  } = collectionRoute(searchParams);
  if (!collectionView || requestedArticleId || articleQuery) return;
  const filters = collectionFilters(scope, shelfFolderId, articleQuery, collectionSort, showSuppressedItems);
  const saved = getSaved(returnKey(filters));
  const limit = Math.min(PAGE_LIMIT, restoredCount(saved));
  const key = preparedKey(filters, limit);
  if (getCached(key)) return;
  const request = getLibraryCollection(pageOptions(filters, 0, limit));
  setCached(key, request, { ttlMs: 30_000 });
  request.catch(() => clearCached(key));
};

export const readCollectionPage = (filters, offset, limit) => {
  if (offset === 0) {
    const key = preparedKey(filters, limit);
    const pending = getCached(key);
    if (pending) {
      clearCached(key);
      return pending;
    }
  }
  return getLibraryCollection(pageOptions(filters, offset, limit));
};
