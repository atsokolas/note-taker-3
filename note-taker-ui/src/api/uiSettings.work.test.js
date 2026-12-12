import api from '../api';
import { fetchUiSettings, saveUiSettings } from './uiSettings';
import { clearCached } from '../utils/cache';
jest.mock('../api', () => ({ __esModule: true, default: { get: jest.fn(), put: jest.fn() } }));
jest.mock('../hooks/useAuthHeaders', () => ({ getAuthHeaders: () => ({ headers: { Authorization: 'Bearer current' } }) }));
afterEach(() => { clearCached(); localStorage.clear(); });

test('Work appearance reads fresh human cosmetics without the shared cache or auth redirects', async () => {
  api.get.mockResolvedValue({ data: { theme: 'tokyo-midnight' } });
  const options = { skipAuthHandling: true, headers: { Authorization: 'Bearer captured-owner' } };
  expect(await fetchUiSettings({}, options)).toEqual({ theme: 'tokyo-midnight' });
  expect(api.get).toHaveBeenCalledWith('/api/ui-settings', expect.objectContaining(options));
  await fetchUiSettings({}, options);
  expect(api.get).toHaveBeenCalledTimes(2);
  api.put.mockResolvedValue({ data: { theme: 'nord' } }); await saveUiSettings({ theme: 'nord' }, {}, options);
  expect(api.put.mock.calls[0][2]).toMatchObject(options);
});

test('an immediate theme change joins the startup read and keeps the remote backdrop', async () => {
  api.get.mockResolvedValue({ data: { theme: 'light', backdrop: 'great-wave' } });
  api.put.mockImplementation(async (_, data) => ({ data }));
  const reading = fetchUiSettings();
  const saved = await saveUiSettings({ theme: 'nord' });
  expect((await reading).theme).toBe('light');
  expect(saved).toMatchObject({ theme: 'nord', backdrop: 'great-wave' });
  expect(await fetchUiSettings()).toEqual(saved);
  expect(api.get).toHaveBeenCalledTimes(1);
});

test('a failed read or a switch of accounts prevents the write', async () => {
  api.get.mockRejectedValueOnce(new Error('offline'));
  await expect(saveUiSettings({ theme: 'nord' })).rejects.toThrow('offline');
  api.get.mockImplementationOnce(async () => {
    localStorage.setItem('token', 'next');
    return { data: { theme: 'light' } };
  });
  await expect(saveUiSettings({ theme: 'nord' })).rejects.toThrow('Account changed');
  expect(api.put).not.toHaveBeenCalled();
});
