import { getStoredAuthScope } from '../system/authScopedSnapshotCache';
import api from '../api';
import { getAuthHeaders } from '../hooks/useAuthHeaders';
import { clearCached, fetchWithCache, setCached } from '../utils/cache';

const normalizeScope = (scope = {}) => {
  const workspaceType = String(scope.workspaceType || 'global').trim().toLowerCase() || 'global';
  const workspaceId = workspaceType === 'global'
    ? ''
    : String(scope.workspaceId || '').trim();
  return { workspaceType, workspaceId };
};

const TTL_MS = 30_000;
const settingsKey = ({ workspaceType, workspaceId }) =>
  `ui-settings:${workspaceType}:${workspaceId}:${getStoredAuthScope()}`;

export const fetchUiSettings = async (scope = {}, requestOptions = {}) => {
  const normalizedScope = normalizeScope(scope);
  const cacheKey = settingsKey(normalizedScope);
  const read = async () => {
    const response = await api.get('/api/ui-settings', { ...getAuthHeaders(), ...requestOptions, params: normalizedScope });
    return response.data;
  };
  return requestOptions.skipAuthHandling ? read() : fetchWithCache(cacheKey, read, { ttlMs: TTL_MS });
};

export const saveUiSettings = async (settings, scope = {}, requestOptions = {}) => {
  const normalizedScope = normalizeScope(scope);
  const cacheKey = settingsKey(normalizedScope);
  // PUT replaces all fields. A quick choice may beat the startup read, so
  // share that read and preserve the other settings from this account.
  const current = requestOptions.skipAuthHandling ? {} : await fetchUiSettings(normalizedScope);
  if (cacheKey !== settingsKey(normalizedScope)) throw new Error('Account changed');
  const response = await api.put(
    '/api/ui-settings',
    {
      ...current,
      ...settings,
      ...normalizedScope
    },
    { ...getAuthHeaders(), ...requestOptions }
  );
  if (requestOptions.skipAuthHandling) clearCached(cacheKey);
  else setCached(cacheKey, response.data, { ttlMs: TTL_MS });
  return response.data;
};

const uiSettingsApi = {
  fetchUiSettings,
  saveUiSettings
};

export default uiSettingsApi;
