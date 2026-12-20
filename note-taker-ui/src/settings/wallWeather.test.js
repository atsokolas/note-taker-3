import { act, renderHook, waitFor } from '@testing-library/react';
import { existsSync } from 'fs';
import { join } from 'path';
import { LANDSCAPES, SKY_STYLES, backdropById, skyId } from './backdrops';
import { skyAt, useWallWeather } from './wallWeather';

const hour = 3600000;
const day = Date.UTC(2026, 11, 19);
const forecast = (code, now = Date.now()) => ({
  current: { time: Math.floor(now / 1000), weather_code: code, is_day: 1 },
  daily: { sunrise: [(day + 7 * hour) / 1000], sunset: [(day + 16 * hour) / 1000] }
});

test('time follows the sun through civil twilight, even while snowing', () => {
  const lights = [5, 6.5, 7.5, 8, 14, 15, 16.25, 17].map(h => {
    const now = day + h * hour;
    const sky = skyAt(forecast(85, now), now);
    expect(sky.condition).toBe('snow');
    return sky.light;
  });
  expect(lights).toEqual(['night', 'golden', 'golden', 'day', 'day', 'golden', 'golden', 'night']);
});

test('weather variants, stale data, polar nights and malformed responses', () => {
  expect([0, 2, 3, 45, 51, 67, 82, 95, 75, 86].map(code => skyAt(forecast(code)).condition))
    .toEqual(['clear', 'cloud', 'overcast', 'fog', 'rain', 'rain', 'rain', 'storm', 'snow', 'snow']);
  expect(skyAt(forecast(71, Date.now() - hour))).toBeNull();
  expect(skyAt({ current: {} })).toBeNull();
  expect(skyAt(forecast(101))).toBeNull();
  expect(skyAt({ current: { ...forecast(0).current, is_day: 0 } }).light).toBe('night');
});

describe('local weather', () => {
  const original = global.fetch;
  const root = document.documentElement;
  beforeEach(() => {
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => forecast(61) }));
    navigator.geolocation = { getCurrentPosition: jest.fn(done => done({ coords: { latitude: 41.8781, longitude: -87.6298 } })) };
    navigator.permissions = { query: jest.fn(async () => ({ state: 'prompt' })) };
  });
  afterEach(() => {
    global.fetch = original;
    delete navigator.geolocation;
    delete navigator.permissions;
    localStorage.clear();
  });
  test('only an explicit preview may prompt, rounds the location and restores the clock on Cancel', async () => {
    const { result } = renderHook(() => useWallWeather(true));
    expect(navigator.geolocation.getCurrentPosition).not.toHaveBeenCalled();
    act(() => result.current.toggle());
    await waitFor(() => expect(root.dataset.skyWeather).toBe('rain'));
    const url = new URL(global.fetch.mock.calls[0][0]);
    await waitFor(() => expect(result.current.precipitation?.condition).toBe('rain'));
    expect(url.searchParams.get('latitude')).toBe('41.9');
    expect(url.searchParams.get('longitude')).toBe('-87.6');
    act(() => result.current.cancel());
    expect(root.dataset.skyWeather).toBeUndefined();
    expect(result.current.precipitation).toBeNull();
    expect(localStorage.length).toBe(0);
  });
  test('only the browser opt-in survives, never a position or observation', async () => {
    const { result } = renderHook(() => useWallWeather(true));
    act(() => result.current.toggle());
    await waitFor(() => expect(root.dataset.skyWeather).toBe('rain'));
    act(() => result.current.save());
    expect({ ...localStorage }).toEqual({ 'noeis.wall-weather.v1': 'on' });
    act(() => result.current.toggle());
    act(() => result.current.save());
    expect(localStorage.length).toBe(0);
  });
  test('a saved preference cannot prompt after a permission change', async () => {
    localStorage.setItem('noeis.wall-weather.v1', 'on');
    const { result } = renderHook(() => useWallWeather(true));
    await waitFor(() => expect(result.current.status).toContain('Using your clock'));
    expect(navigator.geolocation.getCurrentPosition).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });
  test('a late position after leaving the sky is discarded', async () => {
    let finish;
    navigator.geolocation.getCurrentPosition = done => { finish = done; };
    const { result, rerender } = renderHook(active => useWallWeather(active), { initialProps: true });
    act(() => result.current.toggle());
    act(() => result.current.save());
    rerender(false);
    await act(async () => finish({ coords: { latitude: 40, longitude: 20 } }));
    expect(global.fetch).not.toHaveBeenCalled();
    expect(root.dataset.skyLight).toBeUndefined();
  });
});

test('every landscape and style has its own mask, and museum works have none', () => {
  const masks = LANDSCAPES.flatMap(land => SKY_STYLES.map(style => backdropById(skyId(land.id, style.id)).mask));
  expect(new Set(masks).size).toBe(LANDSCAPES.length * SKY_STYLES.length);
  expect(masks.filter(mask => !existsSync(join(__dirname, '../../public', mask)))).toEqual([]);
  expect(backdropById('great-wave').mask).toBeUndefined();
});
