import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../api';
import { getArticleReadingState } from '../api/articleReadingState';
import { getAuthHeaders } from './useAuthHeaders';
import { endPerfTimer, logPerf, startPerfTimer } from '../utils/perf';
import { normalizeHighlights } from '../utils/highlightModel';
import { getStoredAuthScope } from '../system/authScopedSnapshotCache';

export const classifyArticleDetailError = (error) => {
  const status = Number(error?.response?.status || 0);
  if (status === 404) {
    return {
      kind: 'missing',
      message: 'This source is no longer available in your Library.'
    };
  }
  if (status === 401 || status === 403) {
    return {
      kind: 'unavailable',
      message: 'This source is not available to this account.'
    };
  }
  return {
    kind: 'failed',
    message: 'Library could not open this source.'
  };
};

// Limit how long Resume can hold the text, including any backend wake-up retries.
const resumePlace = (articleId, controller) => {
  const { signal } = controller;
  const cancelled = new Promise(resolve => {
    signal.addEventListener('abort', () => resolve(null), { once: true });
  });
  const timer = setTimeout(() => controller.abort(), 3000);
  return Promise.race([getArticleReadingState(articleId, signal), cancelled])
    .catch(() => null)
    .finally(() => clearTimeout(timer));
};

const useArticleDetail = (articleId, options = {}) => {
  const { enabled = true, showTextFirst = false } = options;
  const scope = getStoredAuthScope();
  const [{ article, initialPlace }, setDetail] = useState({ article: null });
  // A change of destination within the same article must not reload its source.
  const resume = useRef();
  resume.current = options.resumeReading;
  const [highlights, setHighlights] = useState(/** @type {Highlight[]} */ ([]));
  const [references, setReferences] = useState({ notebookBlocks: [], collections: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [errorKind, setErrorKind] = useState('');
  const requestSequence = useRef(0);
  const placeRequest = useRef(null);
  const removed = useRef(new Set());

  const fetchArticle = useCallback(async ({ clearCurrent = false } = {}) => {
    if (!articleId || !enabled) return;
    const requestId = ++requestSequence.current;
    placeRequest.current?.abort();
    const controller = resume.current ? new AbortController() : null;
    placeRequest.current = controller;
    const current = () => requestSequence.current === requestId && scope === getStoredAuthScope();
    const startedAt = startPerfTimer();
    if (clearCurrent) {
      removed.current = new Set();
      setDetail({ article: null });
      setHighlights([]);
      setReferences({ notebookBlocks: [], collections: [] });
    }
    setLoading(true);
    setError('');
    setErrorKind('');
    try {
      // What links here is asked at the same time but never holds the page up.
      const references = api.get(`/api/articles/${articleId}/backlinks`, getAuthHeaders())
        .then(res => res.data || { notebookBlocks: [], collections: [] })
        .catch(() => ({ notebookBlocks: [], collections: [] }));
      const place = controller ? resumePlace(articleId, controller) : undefined;
      const source = api.get(`/articles/${articleId}`, getAuthHeaders());
      const marks = api.get(`/api/articles/${articleId}/highlights`, getAuthHeaders()).catch(() => ({ data: [] }));
      const [response, initialPlace] = await Promise.all([source, place]);
      const articleData = response.data;
      if (!current()) return;
      if (!articleData) {
        const missing = new Error('Article response was empty.');
        missing.response = { status: 404 };
        throw missing;
      }
      // Books and saved links without body text need their marks on arrival.
      // Ordinary prose is ready as soon as the article itself is here.
      const early = showTextFirst && clearCurrent && Boolean(articleData.content);
      const detail = { article: articleData, initialPlace };
      if (early) setDetail(detail);
      references.then(found => { if (current()) setReferences(found); });
      const highlightRes = await marks;
      if (!current()) return;
      const highlightData = highlightRes.data?.length ? highlightRes.data : (articleData.highlights || []);
      if (!early) setDetail(detail);
      const saved = normalizeHighlights(highlightData, articleData);
      const deleted = removed.current;
      setHighlights(local => {
        if (!early || (!local.length && !deleted.size)) return saved;
        const byId = new Map(saved.map(mark => [mark._id, mark]));
        local.forEach(mark => byId.set(mark._id, mark));
        deleted.forEach(id => byId.delete(id));
        return [...byId.values()];
      });
      logPerf('library.article.detail.load', {
        articleId,
        highlights: highlightData.length,
        durationMs: endPerfTimer(startedAt)
      });
    } catch (err) {
      if (!current()) return;
      const failure = classifyArticleDetailError(err);
      setError(failure.message);
      setErrorKind(failure.kind);
    } finally {
      controller?.abort();
      if (current()) setLoading(false);
    }
  }, [articleId, enabled, scope, showTextFirst]);

  useEffect(() => {
    if (!articleId || !enabled) {
      requestSequence.current += 1;
      setDetail({ article: null });
      setHighlights([]);
      setReferences({ notebookBlocks: [], collections: [] });
      setLoading(false);
      setError('');
      setErrorKind('');
      return;
    }
    fetchArticle({ clearCurrent: true });
    return () => {
      requestSequence.current += 1;
      placeRequest.current?.abort();
    };
  }, [articleId, enabled, fetchArticle]);

  const retry = useCallback(() => fetchArticle({ clearCurrent: false }), [fetchArticle]);

  const addHighlightOptimistic = useCallback((highlight) => {
    setHighlights(prev => normalizeHighlights([...prev, highlight], article));
  }, [article]);

  const replaceHighlight = useCallback((tempId, highlight) => {
    setHighlights(prev => normalizeHighlights(
      prev.map(item => (item._id === tempId ? { ...item, ...highlight } : item)),
      article
    ));
  }, [article]);

  const removeHighlight = useCallback((id) => {
    removed.current.add(id);
    setHighlights(prev => prev.filter(item => item._id !== id));
  }, []);

  return {
    article,
    initialPlace,
    highlights,
    references,
    loading,
    error,
    errorKind,
    refresh: retry,
    addHighlightOptimistic,
    replaceHighlight,
    removeHighlight
  };
};

export default useArticleDetail;
