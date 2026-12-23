import { currentAccountId, scopedKey } from '../utils/browserScope';

const emptySnapshot = (scope = '') => ({
  scope,
  value: undefined,
  cachedAt: 0,
  pending: null
});

const fingerprint = (value) => {
  const text = String(value || '');
  let first = 2166136261;
  let second = 5381;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second, 33) ^ code;
  }
  return `${text.length}:${first >>> 0}:${second >>> 0}`;
};

// The cache needs to notice an account switch, not retain the credential that
// proves the account. A short-lived dual fingerprint gives it that boundary
// without copying the bearer token into another long-lived module variable.
let session = 0;
let libraryRevision = 0;
let editionRevision = 0;
let readingRevision = 0;

// Unlike the in-memory revisions, the last closed rack can survive a reload.
export const COVER_SNAPSHOT = 'noeis:edition-covers:v1';
export const forgetCovers = () => {
  try { sessionStorage.removeItem(COVER_SNAPSHOT); } catch (_) { /* Storage is optional. */ }
};

export const endSession = () => { session += 1; forgetCovers(); };
export const getTokenFingerprint = () => fingerprint(typeof window === 'undefined' ? '' : window.localStorage?.getItem('token'));
export const getStoredAuthScope = () => `${session}:${getTokenFingerprint()}`;

export const getLibraryScope = () => `${getStoredAuthScope()}:${libraryRevision}`;

export const getEditionScope = () => `${getLibraryScope()}:${editionRevision}`;

// Reading further changes Resume and today's shelf, without discarding the catalogue.
export const recordReadingProgress = () => { readingRevision += 1; };
export const getReadingScope = () => [getLibraryScope(), readingRevision, new Date().toDateString()].join(':');

// The collection can change outside Library, including from an import or an issue.
export const recordLibraryWrite = ({ method, url = '' } = {}) => {
  if (!/^(post|patch|put|delete)$/i.test(method)) return;
  // Opening or dismissing a finding only changes the paper. Keep and Later change both.
  if (/^\/api\/editions\/[^/]+\/items\/[^/]+\/state$/.test(url)) editionRevision += 1;
  else if (/^\/(?:api\/)?articles\/[^/]+\/(?:reading-state|highlights\/[^/]+\/opened)(?:\?|$)/.test(url)) return;
  else if (/^\/(?:api\/)?(?:articles?|writers|library|folders|import|kept|threads|books|highlights|ink|strike)(?:[/?]|$)/.test(url)
    || /^\/api\/forum\/[^/]+\/save$/.test(url)
    || /^\/api\/editions\/[^/]+\/items\/[^/]+\/(?:save|later)$/.test(url)) libraryRevision += 1;
  else return;
  forgetCovers();
};

// A kept snapshot also paints the next visit at once, for this account only, while the server is asked again.
const keptKey = name => scopedKey(`noeis.snapshot.${name}`);

export const createAuthScopedSnapshotCache = ({ ttlMs, load, normalize = value => value, getScope = getStoredAuthScope, keep = '' }) => {
  let snapshot = emptySnapshot();

  const last = () => {
    if (!keep || !currentAccountId()) return undefined;
    try { return JSON.parse(window.localStorage.getItem(keptKey(keep))) ?? undefined; } catch (_) { return undefined; }
  };

  const peek = () => {
    const scope = getScope();
    if (snapshot.scope !== scope) snapshot = emptySnapshot(scope);
    return Date.now() - snapshot.cachedAt < ttlMs ? snapshot.value : undefined;
  };

  const read = async ({ force = false } = {}) => {
    const current = peek();
    if (!force && current !== undefined) return current;
    const scopedSnapshot = snapshot;
    if (scopedSnapshot.pending) return scopedSnapshot.pending;
    // Kept under the account that asked: a sign-in elsewhere meanwhile keeps nothing.
    const keptAt = keep && currentAccountId() ? keptKey(keep) : '';

    scopedSnapshot.pending = Promise.resolve()
      .then(load)
      .then(normalize)
      .then((value) => {
        if (snapshot === scopedSnapshot) {
          scopedSnapshot.value = value;
          scopedSnapshot.cachedAt = Date.now();
          if (keptAt && keptAt === keptKey(keep)) try { window.localStorage.setItem(keptAt, JSON.stringify(value)); } catch (_) { /* Only a head start. */ }
        }
        return value;
      })
      .finally(() => { scopedSnapshot.pending = null; });
    return scopedSnapshot.pending;
  };

  return Object.freeze({
    read,
    peek,
    last,
    reset: () => { snapshot = emptySnapshot(); }
  });
};

export const createReadingSnapshot = (load, keep) => createAuthScopedSnapshotCache({
  ttlMs: 60_000, getScope: getReadingScope, load, keep
});
