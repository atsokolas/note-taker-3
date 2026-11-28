import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import LibraryCollection from './LibraryCollection';
import {
  getLibraryCollection,
  getLibraryCollectionTraces,
  getLibraryPeek
} from '../../api/libraryCollection';
import { saveArticleReadingState } from '../../api/articleReadingState';
jest.mock('../../api/libraryCollection');
jest.mock('../../api/articleReadingState');
const row = {
  _id: 'a',
  title: 'A quiet reading',
  placement: 'later',
  evergreen: true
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
  getLibraryPeek.mockResolvedValue({
    ...row,
    content: '<p>The real passage that the reader can return to.</p>',
    highlights: []
  });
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
  expect(onSelectArticle).toHaveBeenLastCalledWith(
    'a',
    expect.objectContaining({
      anchor: expect.objectContaining({
        text: 'The real passage that the reader can return to.'
      })
    })
  );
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
  renderCollection();

  expect(await screen.findByRole('button', { name: 'A quiet reading' })).toBeInTheDocument();
  expect(screen.queryByText('A thought already held')).not.toBeInTheDocument();

  await act(async () => {
    resolveTraces([{ articleId: 'a', trace: { kind: 'thought', text: 'A thought already held' } }]);
  });
  expect(screen.getByText('A thought already held')).toBeInTheDocument();
  expect(getLibraryPeek).toHaveBeenCalledTimes(1);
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
  expect(onPlace).toHaveBeenLastCalledWith('old', 'later');
});
