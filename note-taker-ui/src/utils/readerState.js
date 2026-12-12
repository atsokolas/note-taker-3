import { useCallback, useEffect, useState } from 'react';
import { readReaderState, saveReaderState } from '../api/readerState';
import { currentAccountId } from './browserScope';

// What you leave set in a room (a layout, a reading place, a private line on a page) lives on the server,
// so every device opens the same way. This browser keeps a copy only to paint before the server answers.
// Anything a browser once kept for itself under an older name goes up the first time the server has nothing.
const copyKey = key => `noeis:kept:${currentAccountId()}:${key}`;
// Older names sometimes held a bare word rather than JSON; it is read as that word.
const parse = text => { try { return text == null ? undefined : JSON.parse(text); } catch (_) { return text; } };
const local = key => { try { return parse(localStorage.getItem(key)); } catch (_) { return undefined; } };
const remember = (key, value) => { try { localStorage.setItem(copyKey(key), JSON.stringify(value)); } catch (_) { /* The server still has it. */ } };

const listeners = new Map(), timers = new Map();
let server = null, account = '';

// One read per page load and each time you come back to the tab, which is when another device may have moved things.
const read = () => {
  if (!server || account !== currentAccountId()) {
    account = currentAccountId();
    server = account ? Promise.resolve().then(readReaderState).then(saved => saved || {}, () => null) : Promise.resolve(null);
  }
  return server;
};
// What this tab last heard from the server, kept in step with what it has since sent.
const known = (key, value) => { if (server) server = server.then(saved => saved && { ...saved, [key]: value }); };
const announce = (key, value) => (listeners.get(key) || new Set()).forEach(listener => listener(value));
// A change stays marked unsent, on this browser, until the server takes it; until then it outranks the server's copy.
const unsentKey = () => `noeis:kept-unsent:${currentAccountId()}`;
const unsent = () => new Set(local(unsentKey()) || []);
const mark = (key, waiting) => {
  const keys = unsent(); if (waiting) keys.add(key); else keys.delete(key);
  try { localStorage.setItem(unsentKey(), JSON.stringify([...keys])); } catch (_) { /* The copy is still here. */ }
};
const send = (key, value) => Promise.resolve().then(() => saveReaderState(key, value))
  .then(() => { if (JSON.stringify(local(copyKey(key))) === JSON.stringify(value)) mark(key, false); }, () => { /* Still marked: sent again on the next look. */ });

export function readKept(key, fallback, legacy) {
  const value = local(copyKey(key)) ?? (legacy ? local(legacy) : undefined);
  return value === undefined ? fallback : value;
}

export function keep(key, value) {
  if (JSON.stringify(value) === JSON.stringify(local(copyKey(key)))) return;
  remember(key, value); announce(key, value);
  const owner = currentAccountId();
  if (!owner) return;
  known(key, value); mark(key, true);
  window.clearTimeout(timers.get(key));
  // Sent for the account that made the change, never for whoever signed in meanwhile.
  timers.set(key, window.setTimeout(() => { timers.delete(key); if (currentAccountId() === owner) send(key, value); }, 500));
}

// Bring the copy here up to date, or send up what only this browser had. Words a browser kept under the
// older name are joined to the saved ones by `join`, never dropped.
export async function settle(key, legacy, join) {
  const saved = await read();
  // A change of yours still on its way outranks what the server said before it.
  if (!saved || timers.has(key)) return;
  if (unsent().has(key)) { const mine = local(copyKey(key)); if (mine !== undefined) { known(key, mine); await send(key, mine); } return; }
  const older = legacy ? local(legacy) : undefined;
  const mine = local(copyKey(key)) ?? older;
  const value = !(key in saved) ? mine : older !== undefined && join ? join(saved[key], older) : saved[key];
  if (value !== undefined) { remember(key, value); announce(key, value); }
  if (value !== undefined && JSON.stringify(value) !== JSON.stringify(saved[key])) { known(key, value); await send(key, value); }
  if (legacy) try { localStorage.removeItem(legacy); } catch (_) { /* Harmless: the server answer wins next time. */ }
}

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  server = null; [...listeners.keys()].forEach(key => settle(key));
});

export function useReaderState(key, fallback, legacy) {
  const [value, setValue] = useState(() => readKept(key, fallback, legacy));
  useEffect(() => {
    setValue(readKept(key, fallback, legacy));
    const listen = next => setValue(next);
    listeners.set(key, (listeners.get(key) || new Set()).add(listen));
    settle(key, legacy);
    return () => { const held = listeners.get(key); held?.delete(listen); if (!held?.size) listeners.delete(key); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = useCallback(next => keep(key, typeof next === 'function' ? next(readKept(key, fallback, legacy)) : next), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return [value, set];
}

