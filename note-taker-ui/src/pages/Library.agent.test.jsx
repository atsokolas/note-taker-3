import React from 'react';
import { fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import * as router from 'react-router-dom';
import Library from './Library';
import { useReading } from '../components/library/readingModel';
import { getReadingList, getReaderQueue } from '../api/readingRoom';
import { getLibraryCollection } from '../api/libraryCollection';
import useFolders from '../hooks/useFolders';
import useLibraryArticles from '../hooks/useLibraryArticles';
import useArticleDetail from '../hooks/useArticleDetail';
import useTags from '../hooks/useTags';
import useLibraryRoom from '../hooks/useLibraryRoom';
import { getConnectionsForItem } from '../api/connections';
import { startLibraryFilingSuggestions } from '../api/library';
import { listReturnQueue } from '../api/returnQueue';

const useActualNavigate = router.useNavigate;
const mockNavigate = jest.fn();
const mockDeclareSurface = jest.fn();

jest.mock('../api/readingRoom', () => ({ getReaderQueue: jest.fn(), getReadingList: jest.fn() }));
jest.mock('../api/libraryCollection', () => ({
  getLibraryCollection: jest.fn(async () => ({ items: [{ _id: 'article-1', title: 'Open article' }], total: 1, nextOffset: null })),
  getLibraryCollectionTraces: jest.fn(async () => [])
}));
jest.mock('../hooks/useFolders', () => jest.fn());
jest.mock('../hooks/useLibraryArticles', () => jest.fn());
jest.mock('../hooks/useArticleDetail', () => jest.fn());
jest.mock('../hooks/useTags', () => jest.fn());
jest.mock('../hooks/useLibraryRoom', () => jest.fn());

jest.mock('../components/library/LibraryMain', () => ({
  __esModule: true,
  default: ({
    selectedArticleId,
    articleQuery,
    onArticleQueryChange,
    onSelectArticle,
    shelfNavigation
  }) => (
    <div>
      {selectedArticleId ? 'Reading article shell' : 'Browse library shell'}
      {!selectedArticleId ? (
        <>
          <div data-testid="library-source-shelf">{shelfNavigation}</div>
        </>
      ) : null}
      {!selectedArticleId ? (
        <label htmlFor="mock-library-article-search">
          Search articles
          <input
            id="mock-library-article-search"
            value={articleQuery || ''}
            onChange={(event) => onArticleQueryChange?.(event.target.value)}
          />
        </label>
      ) : null}
      {!selectedArticleId ? (
        <>
          <button type="button" onClick={() => onSelectArticle('article-1')}>
            Open article
          </button>
          <button type="button" onClick={() => onSelectArticle('article-1', { highlightId: 'highlight-1' })}>
            Open highlighted source
          </button>
        </>
      ) : null}
    </div>
  )
}));
jest.mock('../components/library/LibraryContext', () => ({
  __esModule: true,
  default: ({ activeHighlightId }) => <div data-highlight={activeHighlightId}>Library context details</div>
}));
jest.mock('../components/library/MoveToFolderModal', () => () => null);
jest.mock('../components/library/LibraryConceptModal', () => () => null);
jest.mock('../components/library/LibraryNotebookModal', () => () => null);
jest.mock('../components/library/LibraryQuestionModal', () => () => null);
jest.mock('../components/references/ReferencePullIn', () => ({
  __esModule: true,
  default: ({ targetId }) => <div>Pull references for {targetId}</div>
}));
jest.mock('../surface/NoeisSurfaceContext', () => ({
  useNoeisSurface: (descriptor) => mockDeclareSurface(descriptor)
}));

jest.mock('../api/articles', () => ({
  moveArticleToFolder: jest.fn()
}));
jest.mock('../api/returnQueue', () => ({
  listReturnQueue: jest.fn(() => new Promise(() => {}))
}));
jest.mock('../api/questions', () => ({
  createQuestion: jest.fn()
}));
jest.mock('../api/connections', () => ({
  getConnectionsForItem: jest.fn().mockResolvedValue({ outgoing: [], incoming: [] })
}));
jest.mock('../api/highlights', () => ({
  updateHighlight: jest.fn(),
  deleteHighlight: jest.fn()
}));
jest.mock('../api/agent', () => ({
  chatWithAgent: jest.fn()
}));
jest.mock('../api/library', () => ({
  startLibraryFilingSuggestions: jest.fn()
}));
jest.mock('../hooks/useAuthHeaders', () => ({
  getAuthHeaders: () => ({})
}));
jest.mock('../api', () => ({
  __esModule: true,
  default: {
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn()
  }
}));

const renderLibrary = (path = '/library?scope=all') => {
  jest.spyOn(router, 'useNavigate').mockImplementation(() => {
      const navigate = useActualNavigate();
      return (...args) => { mockNavigate(...args); navigate(...args); };
    });
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Library />
    </MemoryRouter>
  );
};

describe('Library agent rail', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(router, 'useSearchParams').mockReturnValue([new URLSearchParams('scope=all'), jest.fn()]);
    mockNavigate.mockReset();
    mockDeclareSurface.mockReset();
    localStorage.clear();
    getReaderQueue.mockReset();
    getReadingList.mockReset();
    window.matchMedia = jest.fn().mockReturnValue({ matches: true });
    getConnectionsForItem.mockResolvedValue({ outgoing: [], incoming: [] });
    /* restoreAllMocks unwinds factory implementations: everything the room
       reads on mount has to be taught again here. */
    listReturnQueue.mockReturnValue(new Promise(() => {}));
    getLibraryCollection.mockResolvedValue({ items: [{ _id: 'article-1', title: 'Open article' }], total: 1, nextOffset: null });
    startLibraryFilingSuggestions.mockResolvedValue({
      thread: { threadId: 'thread-filing-1' },
      receipt: {
        stage: 'ready',
        summary: 'Staged 2 filing suggestions across 2 folders for review.'
      }
    });
    useFolders.mockReturnValue({
      folders: [],
      loading: false,
      error: ''
    });
    useLibraryRoom.mockReturnValue({
      loading: false,
      loadingMore: false,
      error: '',
      paginationError: '',
      sources: [],
      coverage: null,
      counts: {},
      folders: [],
      shelfCounts: {
        articles: 2,
        rawArticles: 2,
        unfiledArticles: 2,
        keptArticles: 0,
        laterArticles: 0,
        setAsideArticles: 0,
        suppressedArticles: 0
      },
      piles: { later: [], setAside: [] },
      feedTopics: [],
      nextCursor: null,
      hasMore: false,
      loadMore: jest.fn()
    });
    useLibraryArticles.mockReturnValue({
      articles: [],
      allArticles: [
        { _id: 'article-1', title: 'Investor letter', source: 'Library' },
        { _id: 'article-2', title: 'Unfiled note', source: 'Readwise', highlightCount: 2 }
      ],
      loading: false,
      error: '',
      setAllArticles: jest.fn()
    });
    useTags.mockReturnValue({
      tags: [{ tag: 'valuation' }, { tag: 'process' }],
      loading: false
    });
    useArticleDetail.mockImplementation((articleId) => ({
      article: articleId ? { _id: articleId, title: 'Investor letter' } : null,
      highlights: articleId ? [{ _id: 'highlight-1', text: 'Cash flow discipline.' }] : [],
      references: articleId ? [{ _id: 'reference-1', title: 'Source note' }] : [],
      loading: false,
      error: '',
      addHighlightOptimistic: jest.fn(),
      replaceHighlight: jest.fn(),
      removeHighlight: jest.fn()
    }));
  });

  it('does not mount a second page-specific agent beside the persistent rail', () => {
    renderLibrary();

    expect(screen.queryByTestId('library-right')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Library thought partner')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Librarian' })).not.toBeInTheDocument();
  });

  it('keeps article search in the main list instead of duplicating it in the Cabinet rail', () => {
    renderLibrary();

    const main = screen.getByTestId('library-main');

    expect(screen.queryByTestId('library-left')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Find a title, passage, or thought')).toBeInTheDocument();
    expect(main).toContainElement(screen.getByLabelText('Find a title, passage, or thought'));
  });

  it('defaults to reading-room browse with cabinet closed until opened', () => {
    renderLibrary();

    // The locked middle is the reading and the list. The reading-room lead,
    // with its filing and review verbs, is not in it — those moved up to the
    // column head, and the shelves moved to a rail of their own.
    expect(screen.queryByTestId('library-reading-room-lead')).not.toBeInTheDocument();
    expect(screen.queryByTestId('library-left')).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Shelves' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review filing' })).toBeInTheDocument();
  });

  it('skips the return queue in both the catalogue and the active view', async () => {
    listReturnQueue.mockClear();
    const { unmount } = renderLibrary();
    await screen.findByRole('button', { name: 'Open article' });
    expect(listReturnQueue).not.toHaveBeenCalled();
    unmount();
    jest.spyOn(router, 'useSearchParams').mockReturnValue([new URLSearchParams('sourceView=active'), jest.fn()]);
    renderLibrary('/library?sourceView=active');
    await screen.findByRole('navigation', { name: 'Shelves' });
    expect(listReturnQueue).not.toHaveBeenCalled();
  });

  it('offers Reading and the retained shelves once in the quiet left navigation', () => {
    renderLibrary();
    const shelves = screen.getByRole('navigation', { name: 'Shelves' });
    for (const name of ['Reading', 'Underneath', 'Kept', 'Read by agents']) expect(within(shelves).getByRole('button', { name })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Library places' })).not.toBeInTheDocument();
  });

  it('names a screened topic in the Library places, never the word Feed', () => {
    useLibraryRoom.mockReturnValue({
      loading: false,
      loadingMore: false,
      error: '',
      paginationError: '',
      sources: [],
      coverage: null,
      counts: {},
      folders: [],
      shelfCounts: {
        articles: 2,
        rawArticles: 2,
        unfiledArticles: 2,
        keptArticles: 0,
        laterArticles: 0,
        setAsideArticles: 0,
        suppressedArticles: 0
      },
      piles: { later: [], setAside: [] },
      feedTopics: [{ id: 'news', name: 'Newsletters' }],
      nextCursor: null,
      hasMore: false,
      loadMore: jest.fn()
    });

    renderLibrary();

    expect(screen.getByRole('button', { name: 'Newsletters' })).toBeInTheDocument();
    expect(screen.queryByText(/^Feed$/)).not.toBeInTheDocument();
  });

  it('starts the filing classification flow from the reading room lead action', async () => {
    renderLibrary();

    fireEvent.click(screen.getByRole('button', { name: 'Review filing' }));

    await waitFor(() => {
      expect(startLibraryFilingSuggestions).toHaveBeenCalledTimes(1);
    });
    expect(mockNavigate).toHaveBeenCalledWith('/think?tab=threads&threadId=thread-filing-1');
  });

  it('keeps useful folders and filtered tag shortcuts in the single source shelf', () => {
    useTags.mockReturnValueOnce({
      tags: [{ tag: 'valuation' }, { tag: 'Blah' }, { tag: 'TEST' }],
      loading: false
    });

    renderLibrary();

    // Folders live on the shelf rail now rather than inside the middle.
    const shelves = screen.getByRole('navigation', { name: 'Shelves' });
    expect(within(shelves).getByRole('button', { name: /All sources/ })).toBeInTheDocument();
    expect(within(shelves).getByRole('button', { name: /Passages/ })).toBeInTheDocument();
  });

  it('exposes an explicit low-signal review action from the reading room lead', () => {
    renderLibrary();

    expect(screen.getByRole('button', { name: 'Show review imports' })).toBeInTheDocument();
  });

  it('reads in one column with source work attached and no duplicate agent', async () => {
    jest.spyOn(router, 'useSearchParams').mockReturnValue([
      new URLSearchParams('scope=all&articleId=article-1'),
      jest.fn()
    ]);
    renderLibrary();

    await waitFor(() => {
      expect(document.querySelector('.library-page-shell.is-reading')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Librarian' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('library-left')).not.toBeInTheDocument();
    expect(screen.getByTestId('library-reading-secondary-rail')).not.toHaveAttribute('open');
    expect(screen.queryByText('Pull references for article-1')).not.toBeInTheDocument();
    expect(screen.queryByText('Library context details')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Continue with this source'));
    expect(await screen.findByText('Pull references for article-1')).toBeVisible();
    expect(screen.getByText('Library context details')).toBeVisible();
    expect(mockDeclareSurface).toHaveBeenLastCalledWith(expect.objectContaining({
      room: 'library',
      objectType: 'article',
      objectId: 'article-1',
      title: 'Investor letter'
    }));
  });

  it('shows the next writer after the source fold and skips both identities of the open essay', async () => {
    localStorage.setItem('token', 'x.' + btoa(JSON.stringify({ id: 'owner' })) + '.x');
    jest.spyOn(router, 'useSearchParams').mockReturnValue([new URLSearchParams('articleId=article-1'), jest.fn()]);
    getReaderQueue.mockResolvedValue({ next: [
      { id: 'article-1', title: 'This essay' },
      { id: 'volume-1', title: 'This writer', writer: { _id: 'volume-1', current: { articleId: 'article-1' } } },
      { id: 'volume-2', title: 'An Atlas of Quiet Water', minutes: 8, writer: {
        _id: 'volume-2', name: 'Elin Marlow', current: { articleId: 'essay-2' }
      } },
      { id: 'article-3', title: 'Another piece' }
    ] });
    renderLibrary();
    const next = await screen.findByRole('region', { name: 'Up next' });
    expect(screen.getByTestId('library-reading-secondary-rail').compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(next).getByRole('heading')).toHaveTextContent('An Atlas of Quiet Water');
    expect(next).toHaveTextContent('Elin Marlow');
    expect(next).toHaveTextContent('8 min');
    expect(within(next).getByRole('link', { name: /Read next/ })).toHaveAttribute('href', '/library/writers/volume-2?open=next');
    expect(within(next).getByRole('link', { name: 'View queue' })).toHaveAttribute('href', '/library#up-next');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('borrows the Library order without sending a short article back to the previous essay', async () => {
    localStorage.setItem('token', 'x.' + btoa(JSON.stringify({ id: 'warm' })) + '.x');
    const next = [{ id: 'earlier', title: 'Earlier' }, { id: 'article-1' }, { id: 'third', title: 'Third' }];
    getReadingList.mockResolvedValue({ next });
    const shelf = renderHook(() => useReading());
    await waitFor(() => expect(shelf.result.current.list.next).toEqual(next));
    shelf.unmount();
    jest.spyOn(router, 'useLocation').mockReturnValue({ search: '?articleId=article-1', state: { readingTrail: ['earlier'] } });
    jest.spyOn(router, 'useSearchParams').mockReturnValue([new URLSearchParams('articleId=article-1'), jest.fn()]);
    renderLibrary();
    expect(await screen.findByRole('link', { name: /Read next/ })).toHaveAttribute('href', '/library?articleId=third');
    expect(getReadingList).toHaveBeenCalledTimes(1);
    expect(getReaderQueue).not.toHaveBeenCalled();
  });

  it('refreshes order on focus, keeps book routes and omits invalid times', async () => {
    localStorage.setItem('token', 'x.' + btoa(JSON.stringify({ id: 'order' })) + '.x');
    jest.spyOn(router, 'useSearchParams').mockReturnValue([new URLSearchParams('articleId=article-1'), jest.fn()]);
    const article = { id: 'second', title: 'A note', by: 'A journal', minutes: -3 };
    const book = { id: 'volume', title: 'The reader', book: true };
    getReaderQueue.mockResolvedValueOnce({ next: [article, book], upNext: { version: 3 } })
      .mockResolvedValueOnce({ next: [book, article], upNext: { version: 4 } })
      .mockResolvedValueOnce({ next: [{ id: 'article-1' }], upNext: { version: 5 } });
    renderLibrary();
    const link = await screen.findByRole('link', { name: /Read next/ });
    expect(link).toHaveAttribute('href', '/library?articleId=second');
    const preview = screen.getByRole('region', { name: 'Up next' });
    expect(preview).toHaveTextContent('A journal');
    expect(preview).not.toHaveTextContent('min');
    fireEvent.scroll(window);
    fireEvent.keyDown(document.body, { key: 'End' });
    expect(getReaderQueue).toHaveBeenCalledTimes(1);
    fireEvent.focus(window);
    await waitFor(() => expect(screen.getByRole('link', { name: /Read next/ })).toHaveAttribute('href', '/books/volume'));
    fireEvent.focus(window);
    await waitFor(() => expect(within(preview).queryByRole('link', { name: /Read next/ })).toBeNull());
    expect(getReadingList).not.toHaveBeenCalled();
  });

  it('retries a failed queue, then drops its content on account change', async () => {
    const login = id => localStorage.setItem('token', 'x.' + btoa(JSON.stringify({ id })) + '.x');
    login('one');
    jest.spyOn(router, 'useSearchParams').mockReturnValue([new URLSearchParams('articleId=article-1'), jest.fn()]);
    getReaderQueue.mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ next: [{ id: 'private', title: 'First account', left: 4 }] })
      .mockResolvedValueOnce({ next: [] });
    const { rerender } = renderLibrary();
    const retry = await screen.findByRole('button', { name: /Try again/ });
    expect(screen.queryByRole('link', { name: /Read next/ })).toBeNull();
    retry.focus();
    fireEvent.click(retry);
    expect(await screen.findByText('4 min left')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Read next/ })).toHaveFocus();
    login('two');
    rerender(<MemoryRouter><Library /></MemoryRouter>);
    expect(screen.queryByText('First account')).toBeNull();
    expect(await screen.findByText('Nothing else in Up next.')).toBeVisible();
  });

  it('opens an article without rewriting an incoming passage link to add the default scope', async () => {
    const setSearchParams = jest.fn();
    jest.spyOn(router, 'useSearchParams').mockReturnValue([
      new URLSearchParams('articleId=article-1'),
      setSearchParams
    ]);

    getLibraryCollection.mockClear();
    renderLibrary('/library?articleId=article-1#passage=exact-words');

    await waitFor(() => {
      expect(document.querySelector('.library-page-shell.is-reading')).toBeInTheDocument();
    });
    expect(screen.queryByLabelText('Source collection')).toBeNull();
    expect(getLibraryCollection).not.toHaveBeenCalled();
    // Replacing only search params would discard the incoming passage fragment.
    expect(setSearchParams).not.toHaveBeenCalled();
  });

  it.each([['highlightId=highlight-1', 'highlight-1'], ['pull=1', '']])('opens %s only for the requested source', async (handoff, highlight) => {
    const params = new URLSearchParams('articleId=article-1&' + handoff);
    jest.spyOn(router, 'useSearchParams').mockReturnValue([params, jest.fn()]);
    const { rerender } = renderLibrary();

    expect(await screen.findByText('Library context details')).toBeVisible();
    expect(screen.getByText('Library context details')).toHaveAttribute('data-highlight', highlight);
    expect(screen.getByTestId('library-reading-secondary-rail')).toHaveAttribute('open');

    params.delete('pull');
    params.delete('highlightId');
    params.set('articleId', 'article-2');
    rerender(<MemoryRouter><Library /></MemoryRouter>);
    expect(await screen.findByTestId('library-reading-secondary-rail')).not.toHaveAttribute('open');
    expect(screen.queryByText('Pull references for article-2')).not.toBeInTheDocument();
  });

  it('keeps the references open after consuming a pull-in link', async () => {
    const params = new URLSearchParams('articleId=article-1&pull=1');
    const replace = jest.fn();
    jest.spyOn(router, 'useSearchParams').mockReturnValue([params, replace]);
    const { rerender } = renderLibrary();
    expect(await screen.findByText('Pull references for article-1')).toBeVisible();
    expect(replace).toHaveBeenCalledWith(new URLSearchParams('articleId=article-1'), { replace: true });
    params.delete('pull');
    rerender(<MemoryRouter><Library /></MemoryRouter>);
    expect(screen.getByText('Pull references for article-1')).toBeVisible();
  });
});
