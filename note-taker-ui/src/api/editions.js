import api from '../api';
import { getAuthHeaders } from '../hooks/useAuthHeaders';

/**
 * The papers your agents maintain for you.
 *
 * Noeis does not write these. Whichever agent you already use — Claude,
 * Codex, Cursor, OpenClaw, Hermes — files them through the wiki MCP, and this
 * is the reader's side of that door.
 */

export const listEditionProfiles = async () => {
  const { data } = await api.get('/api/edition-profiles', getAuthHeaders());
  return data?.profiles || [];
};

export const createEditionProfile = async profile => {
  const { data } = await api.post('/api/edition-profiles', profile, getAuthHeaders());
  return data;
};

export const listEditions = async ({ profile = '', limit, open = '', backIssues = undefined } = {}) => {
  const params = new URLSearchParams();
  if (profile) params.set('profile', profile);
  if (limit) params.set('limit', String(limit));
  if (open) params.set('open', open);
  if (backIssues) params.set('backIssues', String(backIssues));
  const query = params.toString();
  const res = await api.get(`/api/editions${query ? `?${query}` : ''}`, getAuthHeaders());
  return Array.isArray(res.data?.editions) ? res.data.editions : [];
};

export const getEdition = async (id, signal) => {
  const res = await api.get(`/api/editions/${encodeURIComponent(id)}`, { ...getAuthHeaders(), signal });
  return res.data || null;
};

/** The crossing: an agent's source becomes a row in your own library. */
// Reading is transient. Only the explicit Keep or Later routes add to Library.
export const readEditionItem = async (editionId, itemId, signal) => {
  const { data } = await api.get(
    `/api/editions/${encodeURIComponent(editionId)}/items/${encodeURIComponent(itemId)}/read`,
    { ...getAuthHeaders(), signal }
  );
  return data;
};

export const saveEditionItem = async (editionId, itemId) => {
  const res = await api.post(
    `/api/editions/${encodeURIComponent(editionId)}/items/${encodeURIComponent(itemId)}/save`,
    {},
    getAuthHeaders()
  );
  return res.data || null;
};

export const getEditionInbox = async ({ cursor = '', limit, view = '', paper = '', by = '' } = {}) => {
  const params = new URLSearchParams();
  if (cursor) params.set('cursor', cursor);
  if (limit) params.set('limit', String(limit));
  if (view) params.set('view', view);
  if (paper) params.set('profile', paper);
  if (by) params.set('by', by);
  const query = params.toString();
  const res = await api.get(`/api/editions/inbox${query ? `?${query}` : ''}`, getAuthHeaders());
  return res.data || { items: [], hasMore: false, nextCursor: '' };
};

export const setEditionItemState = async (editionId, itemId, status) => {
  const res = await api.post(
    `/api/editions/${encodeURIComponent(editionId)}/items/${encodeURIComponent(itemId)}/state`,
    { status },
    getAuthHeaders()
  );
  return res.data || {};
};

export const saveEditionItemLater = async (editionId, itemId) => {
  const res = await api.post(
    `/api/editions/${encodeURIComponent(editionId)}/items/${encodeURIComponent(itemId)}/later`,
    {},
    getAuthHeaders()
  );
  return res.data || {};
};

/** The one highlight of yours a finding touches, when one clears the bar. */
export const getEditionHeld = async (editionId, itemId) => {
  const res = await api.get(
    `/api/editions/${encodeURIComponent(editionId)}/items/${encodeURIComponent(itemId)}/held`,
    getAuthHeaders()
  );
  return res.data || { held: null };
};

/** A paper someone published, read by a stranger. No auth: that is the point. */
export const getPublicEdition = async (slug) => {
  const res = await api.get(`/api/public/editions/${encodeURIComponent(slug)}`);
  return res.data || null;
};

export const getEditionShare = async (id) => {
  const res = await api.get(`/api/editions/${encodeURIComponent(id)}/share`, getAuthHeaders());
  return res.data || { shared: false };
};

export const shareEdition = async (id, body = {}) => {
  const res = await api.post(
    `/api/editions/${encodeURIComponent(id)}/share`,
    body,
    getAuthHeaders()
  );
  return res.data || {};
};

export const updateEditionShare = async (id, body = {}) => {
  const res = await api.put(
    `/api/editions/${encodeURIComponent(id)}/share`,
    body,
    getAuthHeaders()
  );
  return res.data || {};
};

export const revokeEditionShare = async (id) => {
  const res = await api.delete(`/api/editions/${encodeURIComponent(id)}/share`, getAuthHeaders());
  return res.data || { revoked: true };
};

/** Human-owned marginal notes are separate from the editorial snapshot. */
export const getEditionThoughts = async id => {
  const res = await api.get(`/api/editions/${encodeURIComponent(id)}/thoughts`, getAuthHeaders());
  return res.data.thoughts || [];
};
export const saveEditionThought = async (id, thought) => {
  const res = await api.put(`/api/editions/${encodeURIComponent(id)}/thoughts`, thought, getAuthHeaders());
  return res.data;
};
