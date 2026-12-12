import api from '../api';
import { createAuthScopedSnapshotCache, getStoredAuthScope } from '../system/authScopedSnapshotCache';

/* Your own museum is read once and shared by every "Hang in museum" on the
   page, so each one can say whether its piece is already on the wall. Any
   change re-reads it and tells them all. */
const wall = createAuthScopedSnapshotCache({
  ttlMs: Infinity,
  load: async () => (await api.get('/api/museum')).data
});
const listeners = new Set();
export const readOwnMuseum = wall.read;

export const onOwnMuseum = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const changed = async (request) => {
  const owner = getStoredAuthScope();
  const { data } = await request;
  if (owner !== getStoredAuthScope()) return data;
  wall.reset();
  readOwnMuseum().then(fresh => {
    if (owner === getStoredAuthScope() && wall.peek() === fresh) listeners.forEach(listener => listener(fresh));
  }).catch(() => {});
  return data;
};

export const readSource = async (kind, id) => (
  (await api.get(`/api/museum/sources/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`)).data
);

export const hangPiece = piece => changed(api.post('/api/museum/pieces', piece));
export const editPiece = (accession, detail) => changed(api.patch(`/api/museum/pieces/${encodeURIComponent(accession)}`, detail));
export const takeDown = accession => changed(api.delete(`/api/museum/pieces/${encodeURIComponent(accession)}`));
// A piece an agent hung waits in pencil: inking puts it on the public wall, striking takes it away.
export const inkPiece = accession => changed(api.post('/api/ink', { kind: 'piece', id: accession }));
export const strikePiece = accession => changed(api.post('/api/strike', { kind: 'piece', id: accession }));
export const rehang = order => changed(api.put('/api/museum/order', { order }));
export const saveMuseum = async settings => {
  const saved = await changed(api.put('/api/museum', settings));
  await readOwnMuseum().catch(() => {});
  return saved;
};

// A museum someone opened, read without an account.
export const readMuseum = async handle => (
  (await api.get(`/api/public/museums/${encodeURIComponent(handle)}`, { skipAuthHandling: true })).data?.museum || null
);
