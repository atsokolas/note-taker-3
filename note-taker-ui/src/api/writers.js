import api from '../api';
import { getAuthHeaders } from '../hooks/useAuthHeaders';

const at = id => `/api/writers/${encodeURIComponent(id)}`;

export const listWriters = async () => (await api.get('/api/writers', getAuthHeaders())).data?.writers || [];
export const readWriter = async id => (await api.get(at(id), getAuthHeaders())).data?.writer || null;
// Reading a whole site can take a few seconds; a site already on the shelf binds in what is new.
export const addWriter = async url => (await api.post('/api/writers', { url }, { ...getAuthHeaders(), timeout: 90000 })).data?.writer || null;
export const openPiece = async (id, index) => (await api.post(`${at(id)}/pieces/${index}/open`, null, { ...getAuthHeaders(), timeout: 30000 })).data?.articleId;
export const markPieceRead = async (id, index, read = true) => (await api.put(`${at(id)}/pieces/${index}/read`, { read }, getAuthHeaders())).data?.writer || null;
export const turnWriter = async (id, newestFirst) => (await api.put(at(id), { newestFirst }, getAuthHeaders())).data?.writer || null;
export const removeWriter = async id => api.delete(at(id), getAuthHeaders());
