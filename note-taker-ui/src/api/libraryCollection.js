import api from '../api';
import { getAuthHeaders } from '../hooks/useAuthHeaders';
export const getLibraryCollection = async (options = {}) => {
  const params = new URLSearchParams(
    Object.entries(options).filter(([, value]) => value !== '' && value != null)
  );
  // Offline Nightstand copies are keyed by the full request URL in sw.js.
  if (!options.query && options.scope !== 'later') {
    params.set('includeTotal', '0');
    params.set('includeMinutes', '0');
  }
  return (await api.get(`/api/library/collection?${params}`, getAuthHeaders()))
    .data;
};
export const getLibraryCollectionTraces = async (ids = []) => {
  const articleIds = [...new Set(ids.map(id => String(id || '').trim()).filter(Boolean))];
  if (!articleIds.length) return [];
  return (await api.get(
    `/api/library/collection/traces?ids=${encodeURIComponent(articleIds.join(','))}`,
    getAuthHeaders()
  )).data?.traces || [];
};
export const getLibraryTrail = async (subject) =>
  (await api.get(`/api/library/trail?subject=${encodeURIComponent(subject)}`, getAuthHeaders())).data;
