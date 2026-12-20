import { useEffect, useRef, useState } from 'react';

const KEY = 'noeis.wall-weather.v1';
const MINUTE = 60_000;
const weatherOn = () => {
  try { return localStorage.getItem(KEY) === 'on'; } catch { return false; }
};

export function skyAt(reading, now = Date.now()) {
  const { current, daily } = reading || {};
  const age = now - current?.time * 1000;
  if (!Number.isFinite(age) || age < -5 * MINUTE || age > 30 * MINUTE) return null;
  const code = current.weather_code;
  let condition = 'clear';
  if ([71, 73, 75, 77, 85, 86].includes(code)) condition = 'snow';
  else if ([95, 96, 99].includes(code)) condition = 'storm';
  else if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) condition = 'rain';
  else if ([45, 48].includes(code)) condition = 'fog';
  else if (code === 3) condition = 'overcast';
  else if (code === 1 || code === 2) condition = 'cloud';
  else if (code !== 0) return null;

  const dawn = (now - daily?.sunrise?.[0] * 1000) / MINUTE;
  const dusk = (now - daily?.sunset?.[0] * 1000) / MINUTE;
  let light = current.is_day === 1 ? 'day' : 'night';
  if (daily?.sunrise?.[0] && daily?.sunset?.[0] && dawn > dusk) {
    if ((dawn >= -30 && dawn < 60) || (dusk >= -60 && dusk < 30)) light = 'golden';
    else light = dawn < 0 || dusk > 0 ? 'night' : 'day';
  } else if (![0, 1].includes(current.is_day)) return null;
  return { condition, light };
}

// The only stored value is a device preference. A preview can ask for permission
// on a click. All subsequent reads require an existing grant.
export function useWallWeather(active) {
  const [enabled, setEnabled] = useState(weatherOn);
  const [status, setStatus] = useState('');
  const [precipitation, setPrecipitation] = useState(null);
  const requested = useRef(false);
  const toggle = () => {
    requested.current = !enabled;
    setEnabled(!enabled);
  };
  const save = () => {
    try {
      if (enabled) localStorage.setItem(KEY, 'on');
      else localStorage.removeItem(KEY);
    } catch { /* Storage unavailable. */ }
  };

  useEffect(() => {
    if (!enabled || !active) {
      setStatus('');
      setPrecipitation(null);
      return undefined;
    }
    const root = document.documentElement;
    const controller = new AbortController();
    const { signal } = controller;
    let reading;
    let busy = false;
    let lastAttempt = -Infinity;
    const clear = () => {
      root.removeAttribute('data-sky-light');
      root.removeAttribute('data-sky-weather');
    };
    const paint = () => {
      const sky = skyAt(reading);
      if (!sky) {
        clear();
        setPrecipitation(null);
        if (!busy) setStatus('Weather unavailable · Using your clock');
        return;
      }
      const wet = ['rain', 'snow', 'storm'].includes(sky.condition);
      const windKmh = reading.current.wind_speed_10m;
      setPrecipitation(last => {
        if (!wet) return null;
        if (last?.condition === sky.condition && last.light === sky.light && last.windKmh === windKmh) return last;
        return { ...sky, windKmh };
      });
      root.dataset.skyLight = sky.light;
      root.dataset.skyWeather = sky.condition;
      const names = { clear: 'Clear', cloud: 'Cloudy', overcast: 'Overcast', fog: 'Fog', storm: 'Storm', rain: 'Rain', snow: 'Snow' };
      setStatus(names[sky.condition] + ' · ' + (sky.light === 'golden' ? 'Golden hour' : sky.light === 'day' ? 'Daytime' : 'Night'));
    };
    const refresh = async () => {
      if (busy || document.hidden) return;
      paint();
      const elapsed = Date.now() - lastAttempt;
      if (elapsed >= 0 && elapsed < (skyAt(reading) ? 15 : 5) * MINUTE) return;
      busy = true;
      lastAttempt = Date.now();
      if (!reading) setStatus('Checking local weather…');
      const ask = requested.current;
      requested.current = false;
      try {
        if (!ask) {
          const permission = await navigator.permissions?.query({ name: 'geolocation' });
          if (permission?.state !== 'granted') throw new Error('Location unavailable');
        }
        if (signal.aborted) return;
        const { coords } = await new Promise((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, { maximumAge: 10 * MINUTE, timeout: 8000 })
        );
        if (signal.aborted) return;
        const query = new URLSearchParams({
          latitude: coords.latitude.toFixed(1), longitude: coords.longitude.toFixed(1),
          current: 'weather_code,is_day,wind_speed_10m', daily: 'sunrise,sunset', timezone: 'auto',
          timeformat: 'unixtime', forecast_days: '1'
        });
        const timeout = new AbortController();
        const cancel = () => timeout.abort();
        signal.addEventListener('abort', cancel);
        const timer = setTimeout(cancel, 10000);
        try {
          const response = await fetch('https://api.open-meteo.com/v1/forecast?' + query, {
            signal: timeout.signal, referrerPolicy: 'no-referrer', credentials: 'omit', cache: 'no-store'
          });
          if (response.ok) reading = await response.json();
        } finally {
          clearTimeout(timer);
          signal.removeEventListener('abort', cancel);
        }
      } catch { /* Keep a fresh reading until it expires. */ }
      finally {
        busy = false;
        if (!signal.aborted) paint();
      }
    };
    refresh();
    const timer = setInterval(refresh, MINUTE);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      clear();
    };
  }, [enabled, active]);

  return { enabled, toggle, save, status, precipitation: enabled && active ? precipitation : null, cancel: () => setEnabled(weatherOn()) };
}
