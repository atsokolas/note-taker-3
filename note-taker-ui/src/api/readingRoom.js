import api from '../api';
import { getAuthHeaders } from '../hooks/useAuthHeaders';

const tz = () => new Date().getTimezoneOffset();

export const getReadingRoom = async () =>
  (await api.get(`/api/library/reading-room?tz=${tz()}`, getAuthHeaders())).data;

export const getReadingContinuation = async () =>
  (await api.get('/api/library/reading-room/resume', getAuthHeaders())).data?.resume || null;

export const getWorthSayingPhrasing = async () =>
  (await api.get(`/api/library/reading-room/said?tz=${tz()}`, getAuthHeaders())).data?.said || null;

const explainPath = (articleId) => `/api/articles/${encodeURIComponent(articleId)}/explain-back`;

export const canExplainBack = async (articleId) =>
  Boolean((await api.get(explainPath(articleId), getAuthHeaders())).data?.available);

export const explainBack = async (articleId, text) =>
  (await api.post(explainPath(articleId), { text }, getAuthHeaders())).data;

const reading = '/api/library/reading';
export const restoreArticleMedia = async id =>
  (await api.post(reading + '/' + encodeURIComponent(id) + '/media', {}, getAuthHeaders())).data;
export const getReadingList = async () => (await api.get(reading, getAuthHeaders())).data;
export const getReaderQueue = async () => (await api.get(reading + '/next', getAuthHeaders())).data;
export const editUpNext = async (version, change) =>
  (await api.post(reading + '/up-next', { version, ...change }, getAuthHeaders())).data;
export const orderReading = async (lane, ids, version) => {
  if (lane === 'next') return editUpNext(version, { ids });
  await api.put(reading + '/order', { lane, ids }, getAuthHeaders());
};
export const declineWriter = site => api.put(reading + '/decline', { site }, getAuthHeaders());
export const questionSources = async ids =>
  (await api.get(reading + '/questions?ids=' + ids.join(','), getAuthHeaders())).data;
