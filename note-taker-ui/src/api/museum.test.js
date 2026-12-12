import api from '../api';
import { readOwnMuseum, saveMuseum, onOwnMuseum } from './museum';

jest.mock('../api', () => ({ __esModule: true, default: { get: jest.fn(), put: jest.fn() } }));

afterEach(() => localStorage.clear());

test('opening a wall during startup shares the read and a new account gets its own wall', async () => {
  localStorage.setItem('token', 'first');
  let finish;
  api.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const early = readOwnMuseum();
  const view = readOwnMuseum();
  await Promise.resolve();
  expect(api.get).toHaveBeenCalledTimes(1);
  localStorage.setItem('token', 'second');
  api.get.mockResolvedValueOnce({ data: 'second wall' });
  expect(await readOwnMuseum()).toBe('second wall');
  finish({ data: 'first wall' });
  expect(await Promise.all([early, view])).toEqual(['first wall', 'first wall']);
  expect(await readOwnMuseum()).toBe('second wall');
});

test('failed preparation permits retry and a saved change refreshes the shared wall once', async () => {
  api.get.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ data: 'old' });
  await expect(readOwnMuseum()).rejects.toThrow('offline');
  expect(await readOwnMuseum()).toBe('old');
  const listener = jest.fn();
  const stop = onOwnMuseum(listener);
  api.put.mockResolvedValueOnce({ data: 'saved' });
  api.get.mockResolvedValueOnce({ data: 'new' });
  expect(await saveMuseum({})).toBe('saved');
  expect(await readOwnMuseum()).toBe('new');
  expect(listener).toHaveBeenCalledWith('new');
  expect(api.get).toHaveBeenCalledTimes(3);
  stop();
});
