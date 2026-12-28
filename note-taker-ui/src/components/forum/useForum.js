import { useEffect, useState } from 'react';
import api, { hasUsableStoredToken } from '../../api';
import { getStoredAuthScope } from '../../system/authScopedSnapshotCache';

export const kinds = { article: 'Reading', wiki: 'Wiki', note: 'Writing', edition: 'Edition', writing: 'Writing', finding: 'Finding', quote: 'Quote' };
export const dateOf = value => new Date(value).toLocaleDateString('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
});

export function useForum(path, publicOnly = false) {
  const signedIn = !publicOnly && hasUsableStoredToken();
  const [result, setResult] = useState({});
  const [revision, refresh] = useState(0);
  const scope = getStoredAuthScope();
  const url = (signedIn ? '/api/forum' : '/api/public/forum') + path;
  useEffect(() => {
    if (path == null || (!signedIn && path.startsWith('/options/'))) return undefined;
    const abort = new AbortController();
    const receive = value => {
      if (!abort.signal.aborted && scope === getStoredAuthScope()) setResult({ ...value, url, scope });
    };
    api.get(url, { skipAuthHandling: !signedIn, signal: abort.signal })
      .then(({ data }) => receive({ data }))
      .catch(e => receive({ error: e.response?.data?.error || 'Could not open this page.' }));
    return () => abort.abort();
  }, [url, path, signedIn, scope, revision]);
  const current = result.scope === scope && result.url === url ? result : {};
  const markInLibrary = (id, libraryArticleId) => setResult(previous => {
    if (previous.scope !== scope || previous.url !== url || !previous.data?.posts) return previous;
    const { posts } = previous.data;
    const source = posts.find(post => post.id === id)?.url;
    return { ...previous, data: { ...previous.data, posts: posts.map(post =>
      post.id === id || (source && post.url === source) ? { ...post, libraryArticleId } : post
    ) } };
  });
  return { ...current, signedIn, markInLibrary, reload: () => refresh(n => n + 1) };
}
