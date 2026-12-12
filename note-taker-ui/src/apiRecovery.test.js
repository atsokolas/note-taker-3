import axios from 'axios';
import api from './api';
import { createBackendRecovery, shouldRecoverBackend } from './apiRecovery';

describe('backend wake recovery', () => {
  it('retries transient read failures but never mutations, auth failures, or replayed reads', () => {
    expect(shouldRecoverBackend({ config: { method: 'get' }, response: { status: 503 } })).toBe(true);
    expect(shouldRecoverBackend({ config: { method: 'head' }, code: 'ERR_NETWORK' })).toBe(true);
    expect(shouldRecoverBackend({ config: { method: 'post' }, response: { status: 503 } })).toBe(false);
    expect(shouldRecoverBackend({ config: { method: 'get' }, response: { status: 401 } })).toBe(false);
    expect(shouldRecoverBackend({ config: { method: 'get', __noeisWakeRetry: true }, response: { status: 503 } })).toBe(false);
  });

  it('coalesces concurrent callers into one wake cycle and clears after success', async () => {
    let probes = 0;
    const recover = createBackendRecovery({
      probe: jest.fn(async () => {
        probes += 1;
        if (probes < 2) throw new Error('sleeping');
      }),
      sleep: jest.fn(async () => {}),
      delays: [0, 1]
    });

    const first = recover();
    const second = recover();
    expect(first).toBe(second);
    await Promise.all([first, second]);
    expect(probes).toBe(2);
    await recover();
    expect(probes).toBe(3);
  });

  it('rejects after the bounded probe window', async () => {
    const recover = createBackendRecovery({
      probe: jest.fn(async () => { throw new Error('still sleeping'); }),
      sleep: jest.fn(async () => {}),
      delays: [0, 1, 2]
    });
    await expect(recover()).rejects.toThrow('still sleeping');
  });
});

describe('request recovery across reader sessions', () => {
  beforeEach(() => localStorage.setItem('token', 'first'));
  afterEach(() => {
    localStorage.removeItem('token');
    jest.restoreAllMocks();
  });

  it('keeps a request with its caller when the account changes in the same turn', async () => {
    const probe = jest.spyOn(axios, 'get').mockResolvedValue({});
    const adapter = jest.fn(async config => {
      throw Object.assign(new Error('Network Error'), { config });
    });
    const read = api.get('/api/editions', { adapter, headers: { Authorization: 'Bearer first' } });
    localStorage.setItem('token', 'next');
    await expect(read).rejects.toThrow('Network Error');
    expect(probe).not.toHaveBeenCalled();
    expect(adapter).toHaveBeenCalledTimes(1);
  });

  it.each([401, 503, 0])('ignores a late failure (%i) after the account changes', async status => {
    const probe = jest.spyOn(axios, 'get').mockResolvedValue({});
    const adapter = jest.fn(async config => {
      localStorage.setItem('token', 'next');
      throw Object.assign(new Error('Network Error'), { config, code: 'ERR_NETWORK', response: { status } });
    });
    await expect(api.get('/api/editions', { adapter })).rejects.toMatchObject({ code: 'ERR_NETWORK' });
    expect(probe).not.toHaveBeenCalled();
    expect(adapter).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('token')).toBe('next');
  });

  it.each([true, false])('checks the session again after recovery (signed out = %s)', async signedOut => {
    const probe = jest.spyOn(axios, 'get').mockImplementation(async () => {
      if (signedOut) localStorage.removeItem('token');
    });
    const adapter = jest.fn(async config => {
      if (config.__noeisWakeRetry) return { config, data: 'current' };
      throw Object.assign(new Error('Network Error'), { config, code: 'ERR_NETWORK' });
    });
    const read = api.get('/api/editions', { adapter });
    if (signedOut) await expect(read).rejects.toMatchObject({ code: 'ERR_NETWORK' });
    else await expect(read).resolves.toMatchObject({ data: 'current' });
    expect(probe).toHaveBeenCalledTimes(1);
    expect(adapter).toHaveBeenCalledTimes(signedOut ? 1 : 2);
  });
});
