import React from 'react';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Home from './Home';
import { dragArticle } from '../components/library/dragArticle.testHelper';
import { setArticlePlacement } from '../api/articles';
import { endSession, recordReadingProgress } from '../system/authScopedSnapshotCache';
import { editUpNext, getReadingList, orderReading } from '../api/readingRoom';
import { prepareReadingPlace } from '../api/articleReadingState';

jest.mock('../api/articles', () => ({ setArticlePlacement: jest.fn() }));
jest.mock('../api/articleReadingState', () => ({ prepareReadingPlace: jest.fn(), prepareReadingOpen: jest.fn(), cancelReadingPress: jest.fn() }));
jest.mock('../navigation/roomModules', () => ({ prepareRoom: jest.fn() }));
jest.mock('../api/readingRoom', () => ({ getReadingList: jest.fn(), editUpNext: jest.fn(), orderReading: jest.fn() }));
import { answerThread, keepPassage, readHome } from '../api/home';
import { readKept } from '../utils/readerState';

jest.mock('../api/home', () => ({ readHome: jest.fn(), keepPassage: jest.fn(), answerThread: jest.fn() }));

const DAY = 24 * 60 * 60 * 1000;
const ago = days => new Date(Date.now() - days * DAY).toISOString();

const shelf = {
  kept: [
    { kind: 'mark', articleId: 'm1', highlightId: 'k1', title: 'Meditations', text: 'The best revenge is not to be like your enemy.', at: ago(300), since: ago(8 * 366) },
    { kind: 'source', book: false, articleId: 's1', title: 'Going Founder Mode On Cancer', at: ago(40) }
  ],
  asks: [{ articleId: 'c1', highlightId: 'h12', book: true, title: "Poor Charlie's Almanack", text: 'Invert, always invert.', opens: 4 }],
  forNow: [
    { articleId: 'c1', title: "Poor Charlie's Almanack", book: true, marks: 1, at: ago(2) },
    { articleId: 'e1', title: 'Escher, Relativity', book: false, marks: 0, at: ago(9) }
  ],
  underneath: { marks: 1204, works: 211, since: ago(7 * 366), glimpse: { articleId: 'z1', highlightId: 'z7', book: true, title: 'Zero to One', text: 'Competition is for losers.', createdAt: '2024-03-01T12:00:00Z' } },
  cameBack: {
    mark: { _id: 'h11', text: 'Pacifism is not free.', createdAt: ago(2), bookId: 'c1', bookTitle: "Poor Charlie's Almanack" },
    echo: { _id: 'k9', text: 'Peace is kept by those ready for war.', createdAt: ago(800), articleId: 'v1', articleTitle: 'Vegetius' }
  }
};

const renderHome = () => render(<MemoryRouter><Home /></MemoryRouter>);

const choices = () => [...document.querySelectorAll('.evening__choice h3, .evening__grid h4')].map(node => node.textContent);
const click = name => fireEvent.click(screen.getByRole('button', { name }));

describe('Home', () => {
  beforeEach(() => {
    localStorage.clear();
    endSession();
    localStorage.setItem('token', 'test.' + btoa(JSON.stringify({ id: 'reader' })) + '.test');
    setArticlePlacement.mockReset().mockResolvedValue({});
    editUpNext.mockReset();
    orderReading.mockReset().mockResolvedValue({});
    getReadingList.mockReset().mockResolvedValue({ reading: [], next: [], saw: [] });
    readHome.mockReset().mockResolvedValue(shelf);
    prepareReadingPlace.mockReset();
    keepPassage.mockReset().mockResolvedValue({});
  });

  it('links directly to the waiting revision, set-down book and completed handoffs', async () => {
    readHome.mockResolvedValueOnce({ ...shelf, review: {
      proposal: { id: 'page', title: 'New capacity', days: 1 },
      book: { id: 'book', title: 'The river' }, finished: 1, sunday: true
    } });
    renderHome();
    expect(await screen.findByRole('heading', { name: 'Sunday review' })).toBeVisible();
    expect(screen.getByText(/1 day ago/)).toBeVisible();
    expect(screen.getByRole('link', { name: /Review the proposed change/ })).toHaveAttribute('href', '/wiki/read/page?review=1');
    expect(screen.getByRole('link', { name: 'The river' })).toHaveAttribute('href', '/books/book');
    expect(screen.getByRole('link', { name: /1 handoff finished/ })).toHaveAttribute('href', '/away');
  });

  it('shows the last reading position with a direct route back to that article', async () => {
    getReadingList.mockResolvedValue({ reading: [{ id: 'harbor', title: 'The harbor', ratio: 0.317 }], next: [], saw: [] });
    renderHome();
    expect(await screen.findByText('32% through')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Resume reading' })).toHaveAttribute('href', expect.stringContaining('harbor'));
  });

  it('prewarms only the featured reading place and releases it when leaving Home', async () => {
    const cancel = jest.fn();
    prepareReadingPlace.mockReturnValue(cancel);
    getReadingList.mockResolvedValue({ reading: [
      { id: 'first', title: 'First essay', ratio: .3 },
      { id: 'second', title: 'Second essay', ratio: .4 }
    ], next: [{ id: 'queued', title: 'Queued essay', ratio: .5 }], saw: [] });
    const { unmount } = renderHome();
    await screen.findByRole('link', { name: 'Resume reading' });
    expect(prepareReadingPlace.mock.calls).toEqual([['first']]);
    unmount();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it.each([0, 1, 2, 3, 4, 7])('previews the saved queue in order and edits all %i titles', async count => {
    const next = Array.from({ length: count }, (_, index) => ({ id: String(index), title: 'Essay ' + index, by: 'A writer' }));
    getReadingList.mockResolvedValue({ reading: [{ id: 'a', title: 'Book', book: true, page: 17 }], next, saw: [], hasOrder: true });
    renderHome();
    expect(await screen.findByText('Page 17')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Resume reading' })).toHaveAttribute('href', '/books/a');
    expect(screen.queryByText(/min left/)).toBeNull();
    const titles = () => screen.queryAllByText(/^Essay /).map(node => node.textContent);
    expect(titles()).toEqual(next.slice(0, 4).map(item => item.title));
    expect(Boolean(screen.queryByRole('button', { name: 'Edit' }))).toBe(count > 0);
    expect(Boolean(screen.queryByText('View Up next'))).toBe(count > 4);
    if (count > 0) {
      click('Edit');
      expect(titles()).toEqual(next.map(item => item.title));
      expect(screen.getByRole('button', { name: 'Move Essay 0 to a reading list' })).toBeVisible();
      click('Done');
      expect(titles()).toHaveLength(Math.min(count, 4));
    }
  });

  it('keeps a writer’s place and exposes the full order behind a time pick outside the first four', async () => {
    const next = Array.from({ length: 5 }, (_, index) => ({ id: String(index), title: 'Long ' + index, minutes: 40 }));
    const writer = { _id: 'writer', name: 'Mina', current: { number: 3 }, count: 6 };
    next.push({ id: writer._id, writer, title: 'A short walk', minutes: 5 });
    getReadingList.mockResolvedValue({ reading: [{ id: 'lead', title: 'First', left: 10 }], next, saw: [] });
    renderHome();
    const link = await screen.findByRole('link', { name: /A short walk/ });
    expect(link).toHaveAttribute('href', '/library/writers/writer?open=next');
    expect(link).toHaveTextContent('Mina, No. 3 of 6 · 5 min');
    expect(screen.getByText('A short walk').closest('li').previousElementSibling).toBeNull();
    expect(screen.queryByText('Long 4')).toBeNull();
    click('Edit');
    expect(screen.getByText('A short walk').closest('li').previousElementSibling).toHaveTextContent('Long 4');
  });

  it('only quotes a saved passage from the lead source', async () => {
    getReadingList.mockResolvedValue({ reading: [{ id: 'm1', title: 'Meditations', ratio: .4 }], next: [], saw: [] });
    renderHome();
    await screen.findByText('40% through');
    await waitFor(() => expect(document.querySelector('.evening blockquote')).toHaveTextContent(shelf.kept[0].text));
    expect(document.querySelector('.evening')).not.toHaveTextContent(shelf.asks[0].text);
  });

  it('keeps the first essay and only pairs it with a chosen piece that fits', async () => {
    getReadingList.mockResolvedValue({
      reading: [{ id: 'a', title: 'Now', ratio: .67, left: 7 }, { id: 'open', title: 'Another book', book: true, page: 212 }],
      next: [{ id: 'b', title: 'Long', minutes: 14 }, { id: 'c', title: 'Short', minutes: 12 }],
      saw: [{ id: 'd', title: 'Undecided', minutes: 1 }]
    });
    renderHome();
    expect(await screen.findByText('Short')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Up next' })).toHaveAttribute('href', '/library#up-next');
    expect(screen.getByRole('link', { name: 'Reading now' })).toHaveAttribute('href', '/library#reading-now');
    expect(screen.getByRole('link', { name: 'View Inbox' })).toHaveAttribute('href', '/library#inbox');
    expect(screen.getByRole('link', { name: /Another book/ })).toHaveAttribute('href', '/books/open');
    expect(screen.getByText('Long').closest('li')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Short' })).toBeVisible();
    expect(screen.queryByText('Undecided')).toBeNull();
    fireEvent.change(screen.getByLabelText('Reading time'), { target: { value: '10' } });
    expect(screen.getByText('Now')).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Short' })).toBeNull();
    expect(screen.getByText('Short').closest('li')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Up next' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'View Up next' })).toHaveAttribute('href', '/library#up-next');
  });

  it('leads with both chosen rows until the reader asks for a time limit', async () => {
    getReadingList.mockResolvedValue({
      hasOrder: true,
      reading: [{ id: 'a', title: 'My first choice', left: 8 }, { id: 'b', title: 'More recent', left: 1 }],
      next: [{ id: 'c', title: 'A long essay', minutes: 50 }, { id: 'd', title: 'Brief', minutes: 5 }],
      saw: []
    });
    renderHome();
    expect(await screen.findByText('A long essay')).toBeVisible();
    expect(choices()).toEqual(['My first choice', 'A long essay']);
    fireEvent.change(screen.getByLabelText('Reading time'), { target: { value: '20' } });
    expect(choices()).toEqual(['My first choice', 'Brief']);
    fireEvent.change(screen.getByLabelText('Reading time'), { target: { value: 'order' } });
    expect(choices()).toEqual(['My first choice', 'A long essay']);
  });

  it('moves a lower Up next title directly to Reading now after Show another', async () => {
    const lead = { id: 'lead', title: 'Lead', left: 7 };
    const next = ['Short', 'Long', 'Last'].map((title, i) => ({ id: title, title, minutes: i === 1 ? 40 : 5 }));
    getReadingList.mockResolvedValueOnce({ reading: [lead], next, saw: [] })
      .mockResolvedValue({ reading: [next[1], lead], next: [next[0], next[2]], saw: [], hasOrder: true });
    renderHome();
    fireEvent.click(await screen.findByText('Show another'));
    expect(screen.getByRole('heading', { name: 'Last' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Up next' })).toBeVisible();
    expect(screen.getAllByText('Last')).toHaveLength(1);
    expect(screen.getByText('Short').closest('li')).toBeVisible();
    expect(getReadingList).toHaveBeenCalledTimes(1);
    await dragArticle('Long', 'Lead');
    expect(await screen.findByRole('heading', { name: 'Long' })).toBeVisible();
    expect(setArticlePlacement).toHaveBeenCalledWith('Long', 'reading');
    expect(orderReading).toHaveBeenCalledWith('reading', ['Long', 'lead'], 0);
    expect(screen.getAllByText('Long')).toHaveLength(1);
    expect(screen.getByText('Last').closest('li')).toBeVisible();
  });

  it('keeps both featured picks out of the remaining queue when Reading now is empty', async () => {
    const next = ['One', 'Two', 'Three'].map(title => ({ id: title, title }));
    getReadingList.mockResolvedValue({ reading: [], next, saw: [], hasOrder: true });
    renderHome();
    await screen.findByText('Three');
    expect(screen.getAllByText('One')).toHaveLength(1);
    expect(screen.getAllByText('Two')).toHaveLength(1);
    click('Edit');
    click('Reorder Three');
    fireEvent.click(screen.getByText('Up'));
    await screen.findByText('Reading order saved.');
    expect(orderReading).toHaveBeenCalledWith('next', ['One', 'Three', 'Two'], 0);
    expect(screen.getByText('Two').closest('li')).toBeVisible();
  });

  it('reorders the visible reading list and the full queue without refetching either', async () => {
    getReadingList.mockResolvedValue({
      reading: [{ id: 'a', title: 'Lead', left: 7 }, { id: 'b', title: 'Other', book: true }],
      next: [{ id: 'c', title: 'Brief', minutes: 5 }, { id: 'd', title: 'Long', minutes: 50 }],
      saw: []
    });
    renderHome();
    expect(await screen.findByText('Brief')).toBeVisible();
    expect(screen.getByText('Long').closest('li')).toBeVisible();
    click('Edit');
    click('Reorder Other');
    click('Up');
    await screen.findByText('Reading order saved.');
    click('Done');
    expect(choices()).toEqual(['Other', 'Brief']);
    expect(orderReading).toHaveBeenCalledWith('reading', ['b', 'a'], 0);
    fireEvent.change(screen.getByLabelText('Reading time'), { target: { value: '10' } });
    click('Edit');
    click('Reorder Long');
    click('Up');
    await screen.findByText('Reading order saved.');
    expect(orderReading).toHaveBeenCalledWith('next', ['d', 'c'], 0);
    click('Done');
    expect(choices()).toEqual(['Other', 'Long']);
    expect(screen.getByLabelText('Reading time')).toHaveValue('order');
    expect(getReadingList).toHaveBeenCalledTimes(1);
    expect(orderReading).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['next', 'Reading now', 'reading', 'reading'],
    ['reading', 'Up next', 'next', 'later']
  ])('drags the only article from %s into the empty %s without Reorder', async (from, label, to, placement) => {
    const article = { id: 'a', title: 'An essay', ratio: .35, left: 9 };
    const empty = { reading: [], next: [], saw: [] };
    getReadingList.mockResolvedValueOnce({ ...empty, [from]: [article] })
      .mockResolvedValue({ ...empty, [to]: [article], hasOrder: true });
    renderHome();
    await screen.findByText('An essay');
    expect(screen.queryByText('Move to ' + label)).toBeNull();
    await dragArticle('An essay', 'Move to ' + label);
    expect(await screen.findByRole('link', { name: label })).toBeVisible();
    expect(setArticlePlacement).toHaveBeenCalledWith('a', placement);
    expect(orderReading).toHaveBeenCalledWith(to, ['a'], 0);
    expect(screen.getByText('35% through')).toBeVisible();
  });

  it('drops onto the featured Up next title ahead of earlier titles hidden by time', async () => {
    const lead = { id: 'a', title: 'Lead', left: 7 };
    const next = [{ id: 'b', title: 'Long', minutes: 42 }, { id: 'c', title: 'Brief', minutes: 8 }];
    getReadingList.mockResolvedValue({ reading: [lead], next, saw: [] });
    renderHome();
    await screen.findByText('Brief');
    await dragArticle('Lead', 'Brief', true);
    expect(setArticlePlacement).not.toHaveBeenCalled();
    await dragArticle('Lead', 'Brief');
    expect(setArticlePlacement).toHaveBeenCalledWith('a', 'later');
    expect(orderReading).toHaveBeenCalledWith('next', ['a', 'b', 'c'], 0);
  });

  it('removes a pinned preview without changing the order or reloading, then adds it back', async () => {
    const list = {
      reading: [{ id: 'a', title: 'Current' }], saw: [],
      next: [{ id: 'b', title: 'Brief' }, { id: 'c', title: 'Long' }],
      upNext: { version: 3, pins: ['b'], canUndo: true, agent: 'Muse' }
    };
    getReadingList.mockResolvedValue(list);
    renderHome();
    await screen.findByText('Muse arranged Up next');
    expect(screen.queryByRole('button', { name: 'Remove Current from Up next' })).toBeNull();
    setArticlePlacement.mockResolvedValueOnce({ previousReason: 'For the weekend' });
    click('Remove Brief from Up next');
    await screen.findByText('Removed from Up next.');
    expect(screen.queryByText('Brief')).toBeNull();
    expect(screen.getByText('Long')).toBeVisible();
    expect(setArticlePlacement).toHaveBeenCalledWith('b', 'stream');
    expect(getReadingList).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Undo')).toBeNull();
    click('Add back');
    await screen.findByText('Brief');
    expect(setArticlePlacement).toHaveBeenLastCalledWith('b', 'later', 'For the weekend');
    expect(editUpNext).not.toHaveBeenCalled();
    expect(orderReading).not.toHaveBeenCalled();
    expect(screen.getByText('Muse arranged Up next')).toBeVisible();
  });

  it('keeps Add back available when removing the only featured title', async () => {
    readHome.mockResolvedValue({ kept: [], shortReads: [] });
    getReadingList.mockResolvedValue({ reading: [], next: [{ id: 'a', title: 'Only' }], saw: [] });
    renderHome();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Only from Up next' }));
    expect(await screen.findByText('Add back')).toBeVisible();
    expect(screen.queryByText('Only')).toBeNull();
    click('Add back');
    await screen.findByText('Only');
  });

  it('removes the current essay from Edit using its article ID and keeps the writer', async () => {
    const writer = { _id: 'w', name: 'Writer', count: 3, current: { number: 1, articleId: 'essay' } };
    getReadingList.mockResolvedValue({
      reading: [], next: [{ id: 'w', writer, title: 'Essay' }, { id: 'b', title: 'Other' }], saw: []
    });
    renderHome();
    await screen.findByText('Essay');
    click('Edit');
    click('Remove Essay from Up next');
    await screen.findByText('Removed from Up next.');
    expect(setArticlePlacement).toHaveBeenCalledWith('essay', 'stream');
    expect(screen.queryByText('Essay')).toBeNull();
    expect(screen.getByText('Done')).toBeVisible();
    click('Add back');
    await screen.findByText('Essay');
    expect(setArticlePlacement).toHaveBeenLastCalledWith('essay', 'later', undefined);
  });

  it('ignores a focus refresh that started before a removal', async () => {
    const initial = { reading: [], next: [{ id: 'a', title: 'Only' }], saw: [], upNext: { version: 2 } };
    let finish;
    getReadingList.mockResolvedValueOnce(initial).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    renderHome();
    await screen.findByText('Only');
    fireEvent.focus(window);
    await waitFor(() => expect(getReadingList).toHaveBeenCalledTimes(2));
    click('Remove Only from Up next');
    await screen.findByText('Add back');
    await act(async () => finish(initial));
    expect(screen.queryByText('Only')).toBeNull();
    expect(screen.getByText('Add back')).toBeVisible();
  });

  it('leaves the title available if removal fails', async () => {
    getReadingList.mockResolvedValue({ reading: [], next: [{ id: 'a', title: 'Only' }], saw: [] });
    setArticlePlacement.mockRejectedValueOnce(new Error('offline'));
    renderHome();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Only from Up next' }));
    await screen.findByText('That change didn’t save. Try again.');
    expect(screen.getByText('Only')).toBeVisible();
    expect(screen.queryByText('Add back')).toBeNull();
  });

  it('pins an article without refetching and sends the new version on the next move', async () => {
    const next = ['One', 'Two'].map(title => ({ id: title, title }));
    getReadingList.mockResolvedValue({ reading: [], next, saw: [], upNext: { version: 3 } });
    editUpNext.mockResolvedValue({ version: 4, pins: ['Two'], canUndo: true });
    orderReading.mockResolvedValue({ version: 5, pins: ['Two'], canUndo: true });
    renderHome();
    await screen.findByText('Two');
    click('Edit');
    click('Pin Two');
    await screen.findByRole('button', { name: 'Unpin Two' });
    expect(editUpNext).toHaveBeenCalledWith(3, { pin: 'Two' });
    click('Reorder Two');
    click('Up');
    await screen.findByText('Reading order saved.');
    expect(orderReading).toHaveBeenCalledWith('next', ['Two', 'One'], 4);
    expect(getReadingList).toHaveBeenCalledTimes(1);
    click('Done');
    expect(choices()[0]).toBe('Two');
    click('Unpin Two');
    expect(editUpNext).toHaveBeenLastCalledWith(5, { pin: 'Two' });
    await screen.findByText('Unpinned.');
  });

  it('shows an agent edit on return, then restores the reader’s earlier order', async () => {
    const next = ['One', 'Two'].map(title => ({ id: title, title }));
    const initial = { reading: [], next, saw: [], hasOrder: true };
    getReadingList.mockResolvedValueOnce(initial).mockResolvedValueOnce({
      ...initial, next: [...next].reverse(), upNext: { version: 2, agent: 'Muse', canUndo: true }
    }).mockResolvedValue({ ...initial, upNext: { version: 3, canUndo: false } });
    editUpNext.mockResolvedValue({ version: 3 });
    renderHome();
    await screen.findByText('One');
    fireEvent.focus(window);
    await screen.findByText('Muse arranged Up next');
    expect(choices()[0]).toBe('Two');
    click('Undo');
    await waitFor(() => expect(choices()[0]).toBe('One'));
    expect(editUpNext).toHaveBeenCalledWith(2, { undo: true });
    expect(screen.queryByText('Undo')).toBeNull();
  });

  it('keeps the lead and restores the saved list if a reorder fails', async () => {
    orderReading.mockRejectedValueOnce(new Error('offline'));
    getReadingList.mockResolvedValue({
      reading: [], next: [{ id: 'a', title: 'First' }, { id: 'b', title: 'Second' }], saw: []
    });
    renderHome();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    click('Reorder First');
    fireEvent.click(screen.getByRole('button', { name: 'Down' }));
    expect(await screen.findByText('That change didn’t save. Try again.')).toBeVisible();
    click('Done');
    expect(document.querySelector('.evening__choice h3')).toHaveTextContent('First');
    expect(getReadingList).toHaveBeenCalledTimes(2);
  });

  it('replaces the pending list with a retry and leaves the shelf available', async () => {
    getReadingList.mockRejectedValueOnce(new Error('offline'));
    renderHome();
    expect(screen.getByText('Opening your reading list')).toBeInTheDocument();
    const retry = await screen.findByRole('button', { name: /load Reading.*Retry/ });
    expect(screen.queryByText('Opening your reading list')).toBeNull();
    expect(await screen.findByText('Kept')).toBeVisible();
    fireEvent.click(retry);
    expect(await screen.findByText('Add a link')).toBeVisible();
  });

  it('opens the last article independently of a slow shelf', async () => {
    readHome.mockReturnValueOnce(new Promise(() => {}));
    getReadingList.mockResolvedValue({ reading: [{ id: 'harbor', ratio: 0.5 }], next: [], saw: [] });
    renderHome();
    expect(screen.getByRole('link', { name: 'Browse Library' })).toHaveAttribute('href', '/library');
    expect(screen.queryByText('Add a link')).toBeNull();
    expect(await screen.findByRole('link', { name: 'Resume reading' })).toHaveAttribute('href', expect.stringContaining('harbor'));
    expect(screen.queryByText('Kept')).toBeNull();
  });

  it('returns immediately to the last shelf and forgets the old place after reading further', async () => {
    getReadingList.mockResolvedValue({ reading: [{ id: 'harbor', ratio: 0.5 }], next: [], saw: [] });
    const first = renderHome();
    await screen.findByText('50% through');
    await screen.findByText('Kept');
    first.unmount();
    getReadingList.mockReturnValueOnce(new Promise(() => {}));
    readHome.mockReturnValueOnce(new Promise(() => {}));
    const second = renderHome();
    expect(screen.getByText('50% through')).toBeVisible();
    expect(screen.getByText('Kept')).toBeVisible();
    await waitFor(() => expect(readHome).toHaveBeenCalledTimes(2));
    second.unmount();
    recordReadingProgress();
    getReadingList.mockResolvedValue({ reading: [{ id: 'harbor', ratio: 0.7 }], next: [], saw: [] });
    renderHome();
    expect(screen.queryByText('50% through')).toBeNull();
    expect(await screen.findByText('70% through')).toBeVisible();
  });

  it('offers capture without inventing progress for a new reader', async () => {
    readHome.mockResolvedValue({ ...shelf, forNow: [] });
    renderHome();
    expect(await screen.findByRole('link', { name: 'Add a link' })).toHaveAttribute('href', '/library');
    expect(screen.queryByText(/% through/)).toBeNull();
  });

  it('lays out Kept, For now and Underneath, with what came back', async () => {
    renderHome();
    expect(await screen.findByText('The best revenge is not to be like your enemy.')).toBeInTheDocument();
    expect(screen.getByText('The best revenge is not to be like your enemy.').closest('li').style.getPropertyValue('--held')).toBe('6');
    expect(screen.getByRole('link', { name: /Going Founder Mode On Cancer/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Poor Charlie's Almanack/ })).toHaveAttribute('href', '/books/c1');
    expect(screen.getByText(/1,204 marks in 211 works, seven years of reading/)).toBeInTheDocument();
    expect(screen.getByRole('figure', { name: 'Came back today' })).toHaveTextContent('two years apart');
    expect(screen.getByRole('link', { name: /Competition is for losers/ })).toHaveAttribute('href', expect.stringContaining('/books/z1'));
  });

  it('keeps the passage you keep opening, or lets it rest', async () => {
    renderHome();
    fireEvent.click(await screen.findByRole('button', { name: 'Keep it' }));
    await waitFor(() => expect(keepPassage).toHaveBeenCalledWith(expect.objectContaining({ articleId: 'c1', highlightId: 'h12' })));
    await waitFor(() => expect(readHome).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByText('Invert, always invert.')).not.toBeInTheDocument();
    expect(readKept('home.not-now')).toEqual(['h12']);
  });

  it('keeps the old mark that came back', async () => {
    renderHome();
    const keep = await screen.findByRole('button', { name: 'Keep the old one' });
    await act(async () => fireEvent.click(keep));
    expect(readHome).toHaveBeenCalledTimes(2);
    expect(keepPassage).toHaveBeenCalledWith({ articleId: 'v1', highlightId: 'k9' });
    await waitFor(() => expect(readHome).toHaveBeenCalledTimes(2));
  });

  it('shows something forming, rarely, and takes the reader’s answer', async () => {
    readHome.mockResolvedValue({ ...shelf, forming: {
      threadId: 't1', title: 'A thread through Vegetius and Meditations', marks: [
        { articleId: 'v1', highlightId: 'k9', title: 'Vegetius', text: 'Peace is kept by those ready for war.', createdAt: ago(1500) },
        { articleId: 'm1', highlightId: 'k1', title: 'Meditations', text: 'The best revenge.', createdAt: ago(800) },
        { articleId: 'c1', highlightId: 'h11', title: "Poor Charlie's Almanack", text: 'Pacifism is not free.', createdAt: ago(2) }
      ]
    } });
    answerThread.mockResolvedValue({});
    renderHome();
    const forming = await screen.findByRole('region', { name: /Something’s forming/ });
    expect(forming).toHaveTextContent('Three things you read, four years apart, keep saying one thing.');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Not a thing' })));
    expect(answerThread).toHaveBeenCalledWith('t1', 'not a thing');
    await waitFor(() => expect(readHome).toHaveBeenCalledTimes(2));
  });

  it('offers one starting point on an empty shelf without the three empty sections', async () => {
    readHome.mockResolvedValue({ kept: [], forNow: [], shortReads: [{ id: 'one', title: 'Read me', minutes: 1 }] });
    renderHome();
    expect(await screen.findByRole('heading', { name: 'What are you reading?' })).toBeVisible();
    expect(screen.getByText('Read me')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Import' })).toHaveAttribute('href', '/library/import');
    expect(screen.queryByText('This evening')).toBeNull();
    expect(screen.queryByText('Kept')).toBeNull();
  });

  it('keeps a saved place ahead of an out-of-date empty shelf', async () => {
    readHome.mockResolvedValue({ kept: [], forNow: [], shortReads: [] });
    getReadingList.mockResolvedValue({ reading: [{ id: 'harbor', title: 'The harbor', ratio: 0.32 }], next: [], saw: [] });
    renderHome();
    expect(await screen.findByText('32% through')).toBeVisible();
    expect(screen.queryByText('What are you reading?')).toBeNull();
    expect(screen.getByRole('link', { name: 'Import' })).toHaveAttribute('href', '/library/import');
  });

  it('says plainly when there is nothing yet', async () => {
    readHome.mockResolvedValue({ kept: [], asks: [], forNow: [], underneath: { marks: 0, works: 0, since: null }, cameBack: null });
    renderHome();
    expect(await screen.findByText(/Nothing kept yet/)).toBeInTheDocument();
    expect(screen.getByText(/Nothing lately/)).toBeInTheDocument();
    expect(screen.getByText(/Nothing underneath yet/)).toBeInTheDocument();
  });

  it('ends on Escher’s staircase: going on down brings you out at the top again', async () => {
    window.scrollTo = jest.fn();
    renderHome();
    fireEvent.click(await screen.findByRole('button', { name: 'Keep going down' }));
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    expect(screen.getByText('You’ve come back to where you started.')).toBeInTheDocument();
  });

  it('turns the stair when the wheel keeps pushing past the bottom of the page', async () => {
    window.scrollTo = jest.fn();
    renderHome();
    await screen.findByRole('button', { name: 'Keep going down' });
    fireEvent.wheel(window, { deltaY: 200 });
    expect(window.scrollTo).not.toHaveBeenCalled();
    fireEvent.wheel(window, { deltaY: 200 });
    expect(window.scrollTo).toHaveBeenCalledTimes(1);
    expect(screen.getByText('You’ve come back to where you started.')).toBeInTheDocument();
  });
});

