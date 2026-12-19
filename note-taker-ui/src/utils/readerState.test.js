import fs from 'fs';
import path from 'path';
import { act, renderHook, waitFor } from '@testing-library/react';
import api from '../api';
import { readKept, settle, useReaderState } from './readerState';

jest.unmock('../api/readerState');
jest.mock('../api', () => ({ get: jest.fn(), put: jest.fn().mockResolvedValue({}) }));
const token = id => `x.${btoa(JSON.stringify({ id }))}.x`;

// Coming back to the tab is when Work asks the server again; each test starts there.
Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
beforeEach(() => { localStorage.clear(); localStorage.setItem('token', token('me')); api.put.mockResolvedValue({}); });
const serverHas = data => { api.get.mockResolvedValue({ data }); document.dispatchEvent(new Event('visibilitychange')); };

test('a setting made on one device opens the same on the next', async () => {
  serverHas({ 'work.panes': { direction: 'stacked' } });
  const { result } = renderHook(() => useReaderState('work.panes', { direction: 'across' }));
  await waitFor(() => expect(result.current[0]).toEqual({ direction: 'stacked' }));
  act(() => result.current[1](current => ({ ...current, project: 'bms' })));
  expect(result.current[0]).toEqual({ direction: 'stacked', project: 'bms' });
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/reader-state/work.panes', { value: { direction: 'stacked', project: 'bms' } }));
});

test('what a browser kept for itself goes up once, then leaves that browser; words are joined, never dropped', async () => {
  serverHas({ 'wiki.private.p': 'from the iPad' });
  localStorage.setItem('old.panes', JSON.stringify({ direction: 'stacked' }));
  localStorage.setItem('old.note', JSON.stringify('from the laptop'));
  await settle('books.place', 'old.panes');
  await settle('wiki.private.p', 'old.note', (saved, older) => `${saved} / ${older}`);
  expect(api.put).toHaveBeenCalledWith('/api/reader-state/books.place', { value: { direction: 'stacked' } });
  expect(api.put).toHaveBeenCalledWith('/api/reader-state/wiki.private.p', { value: 'from the iPad / from the laptop' });
  expect(readKept('wiki.private.p')).toBe('from the iPad / from the laptop');
  expect(localStorage.getItem('old.panes')).toBeNull();
  expect(localStorage.getItem('old.note')).toBeNull();
  await settle('wiki.private.p');
  expect(readKept('wiki.private.p')).toBe('from the iPad / from the laptop');
});

test('a change the server never took is not replaced by its older copy, and goes again', async () => {
  serverHas({ 'wiki.private.w': 'old reason' });
  const { result } = renderHook(() => useReaderState('wiki.private.w', ''));
  await waitFor(() => expect(result.current[0]).toBe('old reason'));
  api.put.mockRejectedValueOnce(new Error('offline'));
  act(() => result.current[1]('new reason, written offline'));
  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
  await act(async () => { serverHas({ 'wiki.private.w': 'old reason' }); await new Promise(resolve => setTimeout(resolve, 0)); });
  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
  expect(api.put).toHaveBeenLastCalledWith('/api/reader-state/wiki.private.w', { value: 'new reason, written offline' });
  expect(result.current[0]).toBe('new reason, written offline');
});

test('a late read cannot replace another account’s copy or notify its mounted reader', async () => {
  const key = 'edition.e.draft:i';
  serverHas({ [key]: 'my own words' });
  let finish;
  api.get.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const first = renderHook(() => useReaderState(key, null));
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
  first.unmount();
  localStorage.setItem('token', token('other'));
  const second = renderHook(() => useReaderState(key, null));
  await waitFor(() => expect(second.result.current[0]).toBe('my own words'));
  await act(async () => finish({ data: { [key]: 'someone else’s draft' } }));
  expect(second.result.current[0]).toBe('my own words');
  expect(readKept(key)).toBe('my own words');
  expect(api.put).not.toHaveBeenCalled();
});

test('a late save cannot acknowledge the next reader’s identical pending change', async () => {
  const key = 'edition.stand.view';
  serverHas({});
  localStorage.setItem('old.stand', 'stand');
  let finish;
  api.put.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const saving = settle(key, 'old.stand');
  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
  localStorage.setItem('token', token('other'));
  localStorage.setItem(`noeis:kept:other:${key}`, '"stand"');
  localStorage.setItem('noeis:kept-unsent:other', JSON.stringify([key]));
  finish({});
  await saving;
  expect(JSON.parse(localStorage.getItem('noeis:kept-unsent:other'))).toEqual([key]);
});

test('a change still waiting to be sent is dropped if another account signs in first', async () => {
  serverHas({});
  const { result } = renderHook(() => useReaderState('edition.e.draft:i', null));
  act(() => result.current[1]({ content: 'mine' }));
  localStorage.setItem('token', token('someone else'));
  api.get.mockResolvedValue({ data: { 'edition.e.draft:i': 'their draft' } });
  const second = renderHook(() => useReaderState('edition.e.draft:i', null));
  await waitFor(() => expect(second.result.current[0]).toBe('their draft'));
  act(() => result.current[1]('a late edit from the first reader'));
  expect(readKept('edition.e.draft:i')).toBe('their draft');
  await new Promise(resolve => setTimeout(resolve, 600));
  expect(api.put).not.toHaveBeenCalled();
});

/* Nothing you set or write may live only in the browser you made it in: it goes through readerState
   (or, for Work writing, the Work session) so it reaches every device. The files below keep only what
   truly belongs to one browser. A new entry needs a reason a person would accept. */
const BROWSER_ONLY = {
  'Entry.jsx': 'local development sign-in',
  'api.js': 'the sign-in token',
  'components/auth/AuthPage.jsx': 'the sign-in token',
  'components/agent/AgentTicker.jsx': 'a short trace of what an agent just did in this tab',
  'components/integrations/NotionAgentFetchCard.jsx': 'when this browser last asked Notion',
  'components/library/LibraryReadingRoom.jsx': 'the weekly weather shown once per screen',
  'components/reader/SelectionMenu.jsx': 'how often this screen showed a key hint',
  'components/reader/BookDesk.jsx': 'lines typed offline, until the server takes them',
  'components/retrieval/RelatedSuggestions.jsx': 'the item this tab looked at last',
  'components/wiki/WikiFrontPage.jsx': 'a copy to paint before the server answers',
  'components/wiki/open-sentence/useAuthoredExplorations.js': 'unsaved words, until the server takes them',
  'components/wiki/wikiVisitTracker.js': 'what this screen showed on its last visit',
  'hooks/integrations/useAgentBridge.js': 'whether this computer can reach the local agent bridge',
  'pages/reviewerFixtureSetup.js': 'test fixtures',
  'settings/wallWeather.js': "consent to use this browser's location must not enable location sharing on another device",
  'settings/omarchyColors.js': "this computer's Omarchy colours",
  'system/authScopedSnapshotCache.js': 'a copy of Home and the shelf to paint before the server answers',
  'settings/uiPreferences.js': 'a copy of the saved theme to paint before the server answers',
  'utils/firstInsight.js': 'the import this browser just ran',
  'utils/marketingAttribution.js': 'where this visitor came from',
  'utils/readerState.js': 'a copy to paint before the server answers',
  'work/workDrafts.js': 'unsaved Work writing, until the server takes it'
};

test('nothing new keeps your settings or writing in one browser only', () => {
  const root = path.join(__dirname, '..');
  const files = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? files(full) : /\.jsx?$/.test(entry.name) && !/\.test\.jsx?$/.test(entry.name) ? [full] : [];
  });
  const writers = files(root)
    .filter(file => /[sS]torage\.setItem\(/.test(fs.readFileSync(file, 'utf8').replace(/sessionStorage\.setItem\(/g, '')))
    .map(file => path.relative(root, file).split(path.sep).join('/'));
  expect(writers.filter(file => !BROWSER_ONLY[file])).toEqual([]);
});
