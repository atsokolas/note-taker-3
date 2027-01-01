import api from '../api';
import { getReadingScope, recordReadingProgress } from '../system/authScopedSnapshotCache';
import { getAuthHeaders } from '../hooks/useAuthHeaders';

export const getArticleReadingState = async (articleId, signal) =>
  (
    await api.get(
      `/api/articles/${encodeURIComponent(articleId)}/reading-state`,
      { ...getAuthHeaders(), signal }
    )
  ).data?.readingState || null;

// Intent can start the read-only place lookup. Only activation may
// request the article, because that endpoint records a visit.
let pressed;

const requestPlace = articleId => {
  const controller = new AbortController();
  const { signal } = controller;
  const timer = setTimeout(() => controller.abort(), 3000);
  const cancelled = new Promise(resolve => {
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      if (pressed?.controller === controller && !pressed.source) pressed = null;
      resolve(null);
    }, { once: true });
  });
  const place = Promise.race([getArticleReadingState(articleId, signal), cancelled])
    .catch(() => {
      // A failed press must leave activation free to retry.
      controller.abort();
      return null;
    });
  return { articleId, scope: getReadingScope(), controller, place };
};

const matches = (request, articleId) =>
  request?.articleId === articleId && request.scope === getReadingScope();

const discard = request => {
  if (!request) return;
  if (pressed === request) pressed = null;
  clearTimeout(request.sourceTimer);
  request.controller.abort();
  request.sourceController?.abort();
};

export const cancelReadingPress = () => {
  if (!pressed?.source) discard(pressed);
};

export const prepareReadingPlace = articleId => {
  if (!matches(pressed, articleId)) {
    discard(pressed);
    pressed = requestPlace(articleId);
  }
  const prepared = pressed;
  return () => {
    if (pressed === prepared && !prepared.source) discard(prepared);
  };
};

export const prepareReadingOpen = articleId => {
  prepareReadingPlace(articleId);
  if (pressed.source) return;
  const sourceController = new AbortController();
  pressed.sourceController = sourceController;
  pressed.source = api.get(`/articles/${encodeURIComponent(articleId)}`, {
    ...getAuthHeaders(), signal: sourceController.signal
  });
  // The route may not have mounted yet. Its consumer still receives the error.
  pressed.source.catch(() => {});
  const activation = pressed;
  pressed.sourceTimer = setTimeout(() => discard(activation), 3000);
};

export const resumeReadingPlace = articleId => {
  const request = pressed;
  pressed = null;
  if (matches(request, articleId)) {
    clearTimeout(request.sourceTimer);
    return request;
  }
  discard(request);
  return requestPlace(articleId);
};

export const saveArticleReadingState = async (
  articleId,
  place,
  { keepalive = false } = {}
) => {
  const path = `/api/articles/${encodeURIComponent(articleId)}/reading-state`;
  recordReadingProgress();
  if (keepalive) {
    // fetch keepalive survives pagehide; a beacon cannot carry our auth header.
    const response = await fetch(`${api.defaults.baseURL || ''}${path}`, {
      method: 'PUT',
      keepalive: true,
      headers: {
        ...getAuthHeaders().headers,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(place)
    });
    if (!response.ok) throw new Error('Reading place did not sync.');
  } else {
    await api.put(path, place, getAuthHeaders());
  }
  // A refresh begun while the write was in flight may still have the old place.
  recordReadingProgress();
};

/* Opening a passage again; the reader inks it a little deeper. */
export const markPassageOpened = async (articleId, highlightId) => {
  await api.post(
    `/api/articles/${encodeURIComponent(articleId)}/highlights/${encodeURIComponent(highlightId)}/opened`,
    null,
    getAuthHeaders()
  );
};

/* Open source was pressed. The server looks once (a HEAD, at most daily) and
   answers when, if ever, the original was found gone. */
export const checkOriginalSource = async (articleId) => (
  await api.post(`/api/articles/${encodeURIComponent(articleId)}/source-check`, null, getAuthHeaders())
).data?.sourceGoneAt || null;

/* The sealed guess: the first open of an unmarked piece seals it; breaking
   the seal shows what it held. Neither ever carries the guess early. */
const sealPath = (articleId) => `/api/articles/${encodeURIComponent(articleId)}/seal`;
export const sealArticle = async (articleId) => (await api.post(sealPath(articleId), null, getAuthHeaders())).data?.seal || null;
export const breakSeal = async (articleId) => (await api.post(`${sealPath(articleId)}/open`, null, getAuthHeaders())).data?.seal || null;
