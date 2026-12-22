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

// A press can start the read-only place lookup. Only an actual open may
// request the article, because that endpoint records a visit.
let pressed;

const requestPlace = articleId => {
  const controller = new AbortController();
  const { signal } = controller;
  const timer = setTimeout(() => controller.abort(), 3000);
  const cancelled = new Promise(resolve => {
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      if (pressed?.controller === controller) pressed = null;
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

export const cancelReadingPress = () => pressed?.controller.abort();

export const prepareReadingPlace = articleId => {
  cancelReadingPress();
  pressed = requestPlace(articleId);
};

export const resumeReadingPlace = articleId => {
  const request = pressed;
  pressed = null;
  if (request?.articleId === articleId && request.scope === getReadingScope()) return request;
  request?.controller.abort();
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
