import api from '../api';
import { getAuthHeaders } from '../hooks/useAuthHeaders';

/* Work the reader hands to an agent before stepping away, and what came of it. */
export const handOff = async ({ ask, to, context }) => (await api.post('/api/handoffs', { ask, to, context }, getAuthHeaders())).data;
export const listHandoffs = async () => (await api.get('/api/handoffs', getAuthHeaders())).data.handoffs;
export const getHandoff = async id => (await api.get(`/api/handoffs/${id}`, getAuthHeaders())).data;
export const cancelHandoff = async id => (await api.post(`/api/handoffs/${id}/cancel`, {}, getAuthHeaders())).data;

export const readingAgents = async () => (await api.get('/api/handoffs/readers', getAuthHeaders())).data;
export const requestReading = async (articleId, to, detailed, { replace = false } = {}) =>
  (await api.post(`/api/articles/${articleId}/readings`, { to, detailed, ...(replace && { replace }) }, getAuthHeaders())).data;
export const reviewReading = async (id, change) =>
  (await api.post(`/api/handoffs/${id}/review`, change, getAuthHeaders())).data;
