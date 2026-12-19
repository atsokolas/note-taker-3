import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import LibraryCollection from './LibraryCollection';
import { collectionRoute, prepareCollection } from './collectionPage';
import {
  getLibraryCollection,
  getLibraryCollectionTraces
} from '../../api/libraryCollection';
import { endSession, recordLibraryWrite } from '../../system/authScopedSnapshotCache';
import { clearCached } from '../../utils/cache';
import { saveArticleReadingState } from '../../api/articleReadingState';
jest.mock('../../api/libraryCollection');
jest.mock('../../api/articleReadingState');
const row = {
  _id: 'a',
  title: 'A quiet reading',
  placement: 'later',
  readingPlacement: 'later',
  evergreen: true,
  opening: 'The real passage that the reader can return to.'
};
const collection = (extra) => (
    <MemoryRouter>
      <LibraryCollection
        scope="all"
        query=""
        keptPages={[]}
        onQueryChange={jest.fn()}
        onSortChange={jest.fn()}
        {...extra}
      />
    </MemoryRouter>
  );
const renderCollection = extra => render(collection(extra));
beforeEach(() => {
  jest.clearAllMocks();
  getLibraryCollection.mockResolvedValue({
    items: [row],
    total: 1,
    nextOffset: null
  });
  getLibraryCollectionTraces.mockResolvedValue([]);
});
test.each(['row', 'preview'])('moves an article from its %s without opening the reader', async surface => {
  const onPlace = jest.fn().mockResolvedValue({ placement: 'reading' });
  const onSelectArticle = jest.fn();
  renderCollection({ onPlace, onSelectArticle });
  const title = await screen.findByRole('button', { name: row.title });
  const area = surface === 'row' ? title.closest('li') : screen.getByRole('complementary', { name: row.title });
  const trigger = within(area).getByRole('button', { name: /Move A quiet reading/ });
  expect(trigger).toHaveTextContent('Up next');
  fireEvent.click(trigger);
  expect(screen.queryByRole('menuitem', { name: 'Up next' })).toBeNull();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Reading now' }));
  await waitFor(() => expect(onPlace).toHaveBeenCalledWith('a', 'reading'));
  expect(onSelectArticle).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: /Close Peek/ })).toBeInTheDocument();
});

afterEach(() => {
  clearCached();
  localStorage.removeItem('token');
  sessionStorage.clear();
});
test('the first source is previewed beside the list, title opens directly, and Escape restores focus', async () => {
  const onSelectArticle = jest.fn();
  renderCollection({ onSelectArticle });
  fireEvent.click(
    await screen.findByRole('button', { name: 'A quiet reading' })
  );
  expect(onSelectArticle).toHaveBeenCalledWith('a', {});
  const trigger = screen.getByRole('button', { name: 'Close Peek: A quiet reading' });
  const preview = screen.getByRole('complementary', { name: 'A quiet reading' });
  expect(preview.closest('li')).toBeNull();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Read from here →' })
  );
  expect(preview).toHaveTextContent(row.opening);
  expect(onSelectArticle).toHaveBeenLastCalledWith('a', { resumeReading: true });
  expect(saveArticleReadingState).not.toHaveBeenCalled();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(trigger).toHaveFocus();
  expect(
    screen.queryByRole('button', { name: 'Read from here →' })
  ).not.toBeInTheDocument();
});

test('paints before personal traces finish and enriches the preview without refetching the source', async () => {
  let resolveTraces;
  getLibraryCollectionTraces.mockReturnValue(new Promise(resolve => { resolveTraces = resolve; }));
  const onSelectArticle = jest.fn();
  renderCollection({ onSelectArticle });

  expect(await screen.findByRole('button', { name: 'A quiet reading' })).toBeInTheDocument();
  expect(screen.queryByText('A thought already held')).not.toBeInTheDocument();

  await act(async () => {
    resolveTraces([{ articleId: 'a', trace: { kind: 'thought', text: 'A thought already held', passage: 'The last page.', highlightId: 'h' } }]);
  });
  const preview = within(screen.getByRole('complementary'));
  expect(preview.getByText('A thought already held')).toBeInTheDocument();
  expect(preview.getByText('The last page.')).toBeInTheDocument();
  fireEvent.click(preview.getByRole('button', { name: 'Open mark →' }));
  expect(onSelectArticle).toHaveBeenCalledWith('a', { highlightId: 'h', thought: true });
});
test('one Peek at a time, including keyboard search access', async () => {
  getLibraryCollection.mockResolvedValue({
    items: [row, { ...row, _id: 'b', title: 'Another reading' }],
    total: 2,
    nextOffset: null
  });
  renderCollection({});
  await screen.findByRole('button', { name: 'A quiet reading' });
  fireEvent.click(
    screen.getByRole('button', { name: 'Peek: Another reading' })
  );
  await waitFor(() =>
    expect(document.querySelectorAll('.library-catalogue-preview')).toHaveLength(1)
  );
  expect(document.getElementById('peek-b')).toBeInTheDocument();
  fireEvent.keyDown(document, { key: '/' });
  expect(screen.getByRole('searchbox')).toHaveFocus();
});
test('opens the source from its row and keeps a separate Peek control', async () => {
  const onSelectArticle = jest.fn();
  renderCollection({ onSelectArticle });
  await screen.findByRole('button', { name: 'A quiet reading' });
  fireEvent.click(document.querySelector('.library-source-face .library-source-meta'));
  expect(onSelectArticle).toHaveBeenCalledWith('a', expect.anything());
  fireEvent.click(screen.getByRole('button', { name: 'Close Peek: A quiet reading' }));
  expect(document.getElementById('peek-a')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Peek: A quiet reading' }));
  expect(document.getElementById('peek-a')).toBeInTheDocument();
});
test('sort uses the same disclosure menu as the rest of Library tools', async () => {
  const onSortChange = jest.fn();
  renderCollection({ onSortChange });

  await screen.findByRole('button', { name: 'A quiet reading' });
  const summary = document.querySelector('.library-sort summary');
  fireEvent.click(summary);
  fireEvent.click(screen.getByRole('button', { name: 'Oldest first' }));

  expect(onSortChange).toHaveBeenCalledWith('oldest');
  expect(summary.closest('details').open).toBe(false);
});
test('Kept retains pages and beliefs alongside sources, including retired beliefs and undo', async () => {
  const undo = jest.fn(async () => {});
  renderCollection({
    scope: 'kept',
    onUndoLetGo: undo,
    letGo: { id: 'old', title: 'Let go source' },
    keptPages: [
      { _id: 'p1', title: 'A useful page', evergreen: true },
      {
        _id: 'p2',
        title: 'A belief',
        evergreen: true,
        judgment: { currentJudgment: 'The belief I hold.' },
        claims: [
          { claimId: 'c1', checkInStatus: 'retired', retiredAt: '2026-09-06' }
        ]
      }
    ]
  });
  await screen.findByRole('button', { name: 'A quiet reading' });
  expect(screen.getByRole('link', { name: 'A useful page' })).toHaveAttribute(
    'href',
    '/wiki/p1'
  );
  expect(
    screen.getByRole('link', { name: 'The belief I hold.' }).closest('li')
  ).toHaveClass('is-retired');
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(getLibraryCollection).toHaveBeenCalledTimes(2));
  expect(undo).toHaveBeenCalledWith({ id: 'old', title: 'Let go source' });
});
test('missing kept pages are not claimed to be an empty canon', async () => {
  getLibraryCollection.mockResolvedValue({
    items: [],
    total: 0,
    nextOffset: null
  });
  renderCollection({ scope: 'kept', keptPages: null });
  await waitFor(() => expect(getLibraryCollection).toHaveBeenCalled());
  expect(screen.queryByText('Nothing here yet.')).not.toBeInTheDocument();
});

test('a changed query clears the old results and preview while the new collection loads', async () => {
  const { rerender } = renderCollection();
  await screen.findByRole('complementary', { name: 'A quiet reading' });
  const next = { ...row, _id: 'b', title: 'Notes on attention' };
  getLibraryCollection.mockResolvedValue({ items: [next], total: 1, nextOffset: null });

  rerender(collection({ query: 'attention' }));
  expect(screen.queryByRole('button', { name: 'A quiet reading' })).not.toBeInTheDocument();
  expect(screen.queryByRole('complementary', { name: 'A quiet reading' })).not.toBeInTheDocument();
  expect(screen.getByText(/^Searching saved sources…/)).toBeInTheDocument();
  expect(await screen.findByRole('complementary', { name: 'Notes on attention' })).toBeInTheDocument();
});

test('a search offers a trail on the same words', async () => {
  renderCollection({ query: 'attention ' });
  expect(await screen.findByRole('link', { name: 'What to read next on it →' }))
    .toHaveAttribute('href', '/library/trail?subject=attention');
});

test('the nightstand reads by the evening: minutes, why, tonight, and a month asked about', async () => {
  const daysAgo = n => new Date(Date.now() - n * 86400000).toISOString();
  getLibraryCollection.mockResolvedValue({
    items: [
      { _id: 'old', title: 'Waited A Month', placement: 'later', placementAt: daysAgo(40), minutes: 30 },
      { _id: 'short', title: 'The Shape of Attention', placement: 'later', placementAt: daysAgo(3), minutes: 12, placementReason: 'Sam sent this' },
      { _id: 'long', title: 'The Long Read on Chips', placement: 'later', placementAt: daysAgo(5), minutes: 45 }
    ],
    total: 3,
    nextOffset: null
  });
  const onPlace = jest.fn().mockResolvedValue({});
  const onSelectArticle = jest.fn();
  renderCollection({ scope: 'later', onPlace, onSelectArticle });

  const line = await screen.findByText(/^Tonight:/);
  expect(line).toHaveTextContent('Tonight: The Shape of Attention (12 min). For the weekend: Waited A Month (30 min).');
  fireEvent.click(screen.getAllByRole('button', { name: 'The Shape of Attention' })[0]);
  expect(onSelectArticle).toHaveBeenCalledWith('short', {});
  expect(screen.getByText('Sam sent this')).toBeInTheDocument();
  expect(screen.getByText('12 min')).toBeInTheDocument();

  // The month-old piece waits at the bottom, asked about, never removed.
  const titles = [...document.querySelectorAll('.library-collection-row .library-source-title')].map(node => node.textContent);
  expect(titles).toEqual(['The Shape of Attention', 'The Long Read on Chips', 'Waited A Month']);
  expect(screen.getByText(/^On your nightstand since /)).toBeInTheDocument();
  expect(screen.getAllByText(/Still want this\?/)).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
  expect(onPlace).toHaveBeenCalledWith('old', 'later');
  fireEvent.click(screen.getByRole('button', { name: 'Let it go' }));
  expect(onPlace).toHaveBeenCalledWith('old', 'stream');
  expect(await screen.findByText(/It stays in your Library\./)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(screen.queryByText(/It stays in your Library\./)).toBeNull());
  expect(onPlace).toHaveBeenLastCalledWith('old', 'later');
});

test('a search opens its exact passage from either the title or preview, ahead of a saved place', async () => {
  const match = { kind: 'body', text: 'A match deep in the text', query: 'deep' };
  const onSelectArticle = jest.fn();
  getLibraryCollection.mockResolvedValue({
    items: [{ ...row, readingState: { anchor: { text: 'Earlier' } }, match }],
    total: 1, nextOffset: null
  });
  renderCollection({ onSelectArticle, query: 'deep' });
  fireEvent.click(await screen.findByRole('button', { name: row.title }));
  fireEvent.click(screen.getByRole('button', { name: 'Read from here →' }));
  expect(screen.getByRole('complementary')).toHaveTextContent(match.text);
  expect(onSelectArticle.mock.calls).toEqual([['a', { passageQuery: 'deep' }], ['a', { passageQuery: 'deep' }]]);
});

const signIn = id => localStorage.setItem('token', `x.${btoa(JSON.stringify({ id }))}.x`);

const allSources = { folderId: '', showSuppressed: false };

test('the first page starts before mount, is consumed once and refreshes on return', async () => {
  signIn('reader');
  prepareCollection(new URLSearchParams('scope=all'));
  expect(getLibraryCollection).toHaveBeenCalledWith(expect.objectContaining({ scope: 'all', limit: 12, offset: 0 }));
  const { unmount } = renderCollection(allSources);
  expect(await screen.findByRole('button', { name: row.title })).toBeVisible();
  expect(getLibraryCollection).toHaveBeenCalledTimes(1);
  unmount();
  renderCollection(allSources);
  await waitFor(() => expect(getLibraryCollection).toHaveBeenCalledTimes(2));
});

test('only scrolling toward the end continues a short first page, retaining late marks and manual pagination', async () => {
  const rows = Array.from({ length: 53 }, (_, i) => ({
    ...row, _id: String(i), title: 'Essay ' + i, hasHighlights: i === 1
  }));
  getLibraryCollection.mockImplementation(async ({ offset, limit }) => ({
    items: rows.slice(offset, offset + limit),
    nextOffset: offset + limit < rows.length ? offset + limit : null
  }));
  let finishMarks;
  getLibraryCollectionTraces.mockReturnValueOnce(new Promise(resolve => { finishMarks = resolve; }));
  const { container } = renderCollection();
  await screen.findByText('Essay 11');
  expect(screen.queryByText('Essay 12')).toBeNull();
  expect(getLibraryCollectionTraces).toHaveBeenCalledWith(['1']);
  expect(getLibraryCollection).toHaveBeenCalledTimes(1);

  const original = window.scrollY;
  Object.defineProperties(document.documentElement, {
    scrollHeight: { value: 1800, configurable: true },
    clientHeight: { value: 800, configurable: true }
  });
  try {
    window.scrollY = 100;
    fireEvent.scroll(window);
    expect(getLibraryCollection).toHaveBeenCalledTimes(1);
    window.scrollY = 900;
    fireEvent.scroll(window);
    await screen.findByText('Essay 51');
    expect(getLibraryCollection).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 12, limit: 40 }));
    fireEvent.scroll(window);
    expect(getLibraryCollection).toHaveBeenCalledTimes(2);
    expect(getLibraryCollectionTraces).toHaveBeenCalledTimes(1);
    await act(async () => {
      finishMarks([{ articleId: '1', trace: { kind: 'passage', text: 'Still here.' } }]);
    });
    expect(screen.getByText('Still here.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'More sources' }));
    await screen.findByText('Essay 52');
    expect([...container.querySelectorAll('[data-source-id]')].map(node => node.dataset.sourceId))
      .toEqual(rows.map(item => item._id));
    expect(screen.queryByText('More sources')).toBeNull();
  } finally {
    window.scrollY = original;
    delete document.documentElement.scrollHeight;
    delete document.documentElement.clientHeight;
  }
});

test('More during a save refresh reads from the new first row', async () => {
  signIn('reader');
  const rows = Array.from({ length: 12 }, (_, i) => ({ ...row, _id: String(i), title: 'Essay ' + i }));
  getLibraryCollection.mockResolvedValueOnce({ items: rows, nextOffset: 12 })
    .mockReturnValueOnce(new Promise(() => {}))
    .mockRejectedValueOnce(new Error('interrupted'))
    .mockResolvedValueOnce({ items: [row, ...rows], nextOffset: null });
  const { rerender } = renderCollection(allSources);
  await screen.findByText('More sources');
  recordLibraryWrite({ method: 'post', url: '/articles' });
  rerender(collection({ ...allSources, revision: 1 }));
  await waitFor(() => expect(getLibraryCollection).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole('button', { name: 'More sources' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('button', { name: row.title })).toBeVisible();
  expect(screen.getAllByRole('button', { name: 'Essay 11' })).toHaveLength(1);
  expect(getLibraryCollection).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 0, limit: 52 }));
});

test('a slow return refresh cannot replace a longer list after More sources', async () => {
  signIn('reader');
  const first = { items: Array.from({ length: 12 }, (_, i) => ({ ...row, _id: String(i) })), nextOffset: 12 };
  getLibraryCollection.mockResolvedValueOnce(first);
  const { unmount } = renderCollection(allSources);
  await screen.findByText('More sources');
  unmount();
  let finishRefresh;
  getLibraryCollection.mockReturnValueOnce(new Promise(resolve => { finishRefresh = resolve; }))
    .mockResolvedValueOnce({ items: [{ ...row, _id: 'b', title: 'Earlier essay' }], nextOffset: null });
  renderCollection(allSources);
  await waitFor(() => expect(getLibraryCollection).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole('button', { name: 'More sources' }));
  await screen.findByText('Earlier essay');
  await act(async () => { finishRefresh(first); });
  expect(screen.getByText('Earlier essay')).toBeVisible();
  expect(getLibraryCollection).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 12, limit: 40 }));
});

test.each([['later', ''], ['all', 'passage']])('keeps the offline and search window for %s %s', async (scope, query) => {
  renderCollection({ scope, query });
  await screen.findByRole('button', { name: row.title });
  expect(getLibraryCollection).toHaveBeenCalledWith(expect.objectContaining({ scope, query, limit: 40 }));
});

test('a restored folder starts with its saved row count, order and visibility', async () => {
  signIn('reader');
  const options = { scope: 'folder', folderId: 'f', sort: 'oldest', showSuppressed: true };
  const rows = Array.from({ length: 70 }, (_, i) => ({ ...row, _id: String(i), title: 'Essay ' + i }));
  getLibraryCollection.mockResolvedValueOnce({ items: rows, nextOffset: null });
  const { unmount } = renderCollection({ ...options, onSelectArticle: jest.fn() });
  fireEvent.click(await screen.findByRole('button', { name: 'Essay 69' }));
  unmount();
  clearCached();
  getLibraryCollection.mockClear();
  prepareCollection(new URLSearchParams('scope=folder&folderId=f&sort=oldest&showSuppressed=1'));
  expect(getLibraryCollection).toHaveBeenCalledWith(expect.objectContaining({ ...options, showSuppressed: '1', limit: 70 }));
  renderCollection(options);
  expect(await screen.findByRole('button', { name: row.title })).toBeVisible();
  expect(getLibraryCollection).toHaveBeenCalledTimes(1);
});

test.each([
  ['account switch', () => signIn('other')],
  ['sign out', () => endSession()],
  ['write', () => recordLibraryWrite({ method: 'post', url: '/articles' })],
  ['different shelf', () => ({ scope: 'kept' })]
])('a prepared page cannot cross a %s', async (_, change) => {
  signIn('reader');
  getLibraryCollection.mockResolvedValueOnce({ items: [{ ...row, title: 'Old private title' }], nextOffset: null });
  prepareCollection(new URLSearchParams('scope=all'));
  renderCollection({ ...allSources, ...change() });
  expect(await screen.findByRole('button', { name: row.title })).toBeVisible();
  expect(screen.queryByText('Old private title')).toBeNull();
  expect(getLibraryCollection).toHaveBeenCalledTimes(2);
});

test('Retry on the next page preserves earlier sources and repeats only the failed offset', async () => {
  const first = Array.from({ length: 40 }, (_, i) => ({ ...row, _id: String(i), title: 'Reading ' + i }));
  getLibraryCollection.mockResolvedValueOnce({ items: first, total: 41, nextOffset: 40 })
    .mockRejectedValueOnce(new Error('interrupted'))
    .mockResolvedValueOnce({ items: [row], total: 41, nextOffset: null });
  renderCollection();
  fireEvent.click(await screen.findByRole('button', { name: 'More sources' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('button', { name: row.title })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Reading 0' })).toBeVisible();
  expect(getLibraryCollection.mock.calls.map(([page]) => page.offset)).toEqual([0, 40, 40]);
});

test('a failed early request leaves the catalogue free to retry', async () => {
  signIn('reader');
  getLibraryCollection.mockRejectedValueOnce(new Error('disconnected'));
  prepareCollection(new URLSearchParams('scope=all'));
  renderCollection(allSources);
  expect(await screen.findByRole('button', { name: row.title })).toBeVisible();
  expect(getLibraryCollection).toHaveBeenCalledTimes(2);
});

test('search, article links, highlights and review do not request a default catalogue', () => {
  expect(collectionRoute(new URLSearchParams('scope=passages'))).toMatchObject({ scope: 'highlights', collectionView: false });
  for (const query of ['aq=notes', 'articleId=one', 'scope=passages', 'scope=highlights', 'sourceView=needs_review']) {
    prepareCollection(new URLSearchParams(query));
  }
  expect(getLibraryCollection).not.toHaveBeenCalled();
});

test('returns at the same scroll and preview before revalidation, without storing text in the browser', async () => {
  signIn('reader');
  const anchor = { text: 'The place I left.', prefix: 'Before.', suffix: 'After.', startOffsetApprox: 1400 };
  const second = { ...row, _id: 'b', title: 'Second reading', readingState: { anchor } };
  getLibraryCollection.mockResolvedValue({ items: [row, second], total: 2, nextOffset: null });
  const { unmount } = renderCollection();
  fireEvent.click(await screen.findByRole('button', { name: 'Peek: Second reading' }));
  const scroll = jest.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const original = window.scrollY;
  window.scrollY = 580;
  unmount();
  window.scrollY = 0;
  let refresh;
  getLibraryCollection.mockReturnValue(new Promise(resolve => { refresh = resolve; }));
  const onSelectArticle = jest.fn();
  renderCollection({ onSelectArticle });
  expect(screen.getByText(anchor.text)).toBeVisible();
  expect(screen.queryByText('Opening your collection…')).toBeNull();
  await waitFor(() => expect(scroll).toHaveBeenCalledWith({ top: 580, behavior: 'instant' }));
  window.scrollY = original;
  scroll.mockRestore();
  fireEvent.click(screen.getByRole('button', { name: 'Read from here →' }));
  expect(onSelectArticle).toHaveBeenCalledWith('b', { resumeReading: true });
  expect(JSON.stringify(sessionStorage)).not.toContain(anchor.text);
  await act(async () => { refresh({ items: [row], total: 1, nextOffset: null }); });
  expect(screen.queryByText(anchor.text)).toBeNull();
});

test.each([
  ['account change', () => signIn('other')],
  ['sign out and back in', () => endSession()],
  ['saving an edit', () => recordLibraryWrite({ method: 'patch', url: '/articles/a' })],
  ['hiding suppressed items', () => {}, { showSuppressed: false }],
  ['a new query', () => {}, { query: 'different' }]
])('never restores private rows after %s', async (_, change, extra = {}) => {
  signIn('reader');
  const { unmount } = renderCollection({ showSuppressed: true });
  await screen.findByRole('button', { name: row.title });
  unmount();
  change();
  getLibraryCollection.mockReturnValue(new Promise(() => {}));
  renderCollection({ showSuppressed: true, ...extra });
  expect(screen.queryByText(row.opening)).toBeNull();
  expect(screen.queryByRole('button', { name: row.title })).toBeNull();
});

test.each(['resolve', 'reject'])('an edit during loading retries a superseded request (%s)', async outcome => {
  signIn('reader');
  let answer;
  getLibraryCollection.mockReturnValueOnce(new Promise((resolve, reject) => { answer = outcome === 'resolve' ? resolve : reject; }));
  renderCollection();
  await waitFor(() => expect(getLibraryCollection).toHaveBeenCalledTimes(1));
  recordLibraryWrite({ method: 'delete', url: '/articles/gone' });
  await act(async () => { answer({ items: [{ _id: 'gone', title: 'Deleted' }], total: 1, nextOffset: null }); });
  expect(await screen.findByRole('button', { name: row.title })).toBeInTheDocument();
  expect(screen.queryByText('Deleted')).toBeNull();
});
