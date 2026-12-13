import { createAuthScopedSnapshotCache, getStoredAuthScope, endSession, getLibraryScope, recordLibraryWrite } from './authScopedSnapshotCache';

describe('authScopedSnapshotCache', () => {
  it('can display a fresh shelf during refresh but never after expiry, writes or logout', async () => {
    const load = jest.fn().mockResolvedValue(['first']);
    const cache = createAuthScopedSnapshotCache({ load, ttlMs: 1000, getScope: getLibraryScope });
    localStorage.setItem('token', 'reader');
    await cache.read();
    load.mockResolvedValue(['next']);
    const refresh = cache.read({ force: true });
    expect(cache.peek()).toEqual(['first']);
    await refresh;
    recordLibraryWrite({ method: 'get', url: '/articles/123' });
    recordLibraryWrite({ method: 'patch', url: '/api/articles/123/reading-state' });
    recordLibraryWrite({ method: 'post', url: '/api/articles/123/highlights/456/opened' });
    recordLibraryWrite({ method: 'post', url: '/api/editions/1/items/2/state' });
    expect(cache.peek()).toEqual(['next']);
    recordLibraryWrite({ method: 'post', url: '/api/editions/1/items/2/save' });
    expect(cache.peek()).toBeUndefined();
    await cache.read();
    endSession();
    expect(cache.peek()).toBeUndefined();
    jest.useFakeTimers();
    try {
      await cache.read();
      jest.advanceTimersByTime(1000);
      expect(cache.peek()).toBeUndefined();
    } finally {
      jest.useRealTimers();
      localStorage.clear();
    }
  });

  it('uses an opaque account scope instead of retaining the bearer token', () => {
    localStorage.setItem('token', 'private-bearer-token');
    expect(getStoredAuthScope()).not.toContain('private-bearer-token');
  });

  it('cannot let an old account request replace the current account snapshot', async () => {
    let scope = 'account-a';
    const releases = {};
    const load = jest.fn(() => new Promise(resolve => { releases[scope] = resolve; }));
    const cache = createAuthScopedSnapshotCache({ ttlMs: 60_000, load, getScope: () => scope });

    const accountA = cache.read();
    await Promise.resolve();
    scope = 'account-b';
    const accountB = cache.read();
    await Promise.resolve();

    releases['account-a']('A');
    releases['account-b']('B');
    await expect(accountA).resolves.toBe('A');
    await expect(accountB).resolves.toBe('B');
    await expect(cache.read()).resolves.toBe('B');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('a kept snapshot paints the next visit for the same account only', async () => {
    const token = id => `x.${btoa(JSON.stringify({ id }))}.y`;
    localStorage.setItem('token', token('reader-a'));
    await createAuthScopedSnapshotCache({ load: async () => ({ kept: 1 }), ttlMs: 1000, keep: 'home' }).read();
    const nextVisit = createAuthScopedSnapshotCache({ load: async () => ({}), ttlMs: 1000, keep: 'home' });
    expect(nextVisit.peek()).toBeUndefined();
    expect(nextVisit.last()).toEqual({ kept: 1 });
    localStorage.setItem('token', token('reader-b'));
    expect(nextVisit.last()).toBeUndefined();
  });
});
