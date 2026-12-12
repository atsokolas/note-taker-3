import api from '../api';

// How your rooms are set, kept on the server so every device reads the same (see utils/readerState).
export const readReaderState = () => api.get('/api/reader-state').then(response => response?.data || {});
export const saveReaderState = (key, value) => api.put(`/api/reader-state/${encodeURIComponent(key)}`, { value });
