import React from 'react';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Home from './Home';
import { dragArticle } from '../components/library/dragArticle.testHelper';
import { setArticlePlacement } from '../api/articles';
import { endSession, recordReadingProgress } from '../system/authScopedSnapshotCache';
import { getReadingList, orderReading } from '../api/readingRoom';

jest.mock('../api/articles', () => ({ setArticlePlacement: jest.fn() }));
jest.mock('../api/readingRoom', () => ({ getReadingList: jest.fn(), orderReading: jest.fn() }));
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

describe('Home', () => {
  beforeEach(() => {
    localStorage.clear();
    endSession();
    localStorage.setItem('token', 'test.' + btoa(JSON.stringify({ id: 'reader' })) + '.test');
    setArticlePlacement.mockReset().mockResolvedValue({});
    orderReading.mockReset().mockResolvedValue({});
    getReadingList.mockReset().mockResolvedValue({ reading: [], next: [], saw: [] });
    readHome.mockReset().mockResolvedValue(shelf);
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
    const choices = () => [...document.querySelectorAll('.evening__choice h3')].map(node => node.textContent);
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
    expect(screen.getByRole('heading', { name: 'Also up next' })).toBeVisible();
    expect(screen.getAllByText('Last')).toHaveLength(1);
    expect(screen.getByText('Short').closest('li')).toBeVisible();
    expect(getReadingList).toHaveBeenCalledTimes(1);
    await dragArticle('Long', 'Lead');
    expect(await screen.findByRole('heading', { name: 'Long' })).toBeVisible();
    expect(setArticlePlacement).toHaveBeenCalledWith('Long', 'reading');
    expect(orderReading).toHaveBeenCalledWith('reading', ['Long', 'lead']);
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
    fireEvent.click(screen.getByRole('button', { name: 'Reorder Three' }));
    fireEvent.click(screen.getByText('Up'));
    await screen.findByText('Reading order saved.');
    expect(orderReading).toHaveBeenCalledWith('next', ['One', 'Three', 'Two']);
    expect(screen.getByText('Two').closest('li')).toBeVisible();
  });

  it('reorders the visible reading list and the full queue without refetching either', async () => {
    getReadingList.mockResolvedValue({
      reading: [{ id: 'a', title: 'Lead', left: 7 }, { id: 'b', title: 'Other', book: true }],
      next: [{ id: 'c', title: 'Brief', minutes: 5 }, { id: 'd', title: 'Long', minutes: 50 }],
      saw: []
    });
    renderHome();
    const click = name => fireEvent.click(screen.getByRole('button', { name }));
    const choices = () => [...document.querySelectorAll('.evening__choice h3')].map(node => node.textContent);
    expect(await screen.findByText('Brief')).toBeVisible();
    expect(screen.getByText('Long').closest('li')).toBeVisible();
    click('Reorder Other');
    click('Up');
    await waitFor(() => expect(choices()).toEqual(['Other', 'Brief']));
    expect(orderReading).toHaveBeenCalledWith('reading', ['b', 'a']);
    fireEvent.change(screen.getByLabelText('Reading time'), { target: { value: '10' } });
    click('Reorder');
    click('Reorder Long');
    click('Up');
    await screen.findByText('Reading order saved.');
    expect(orderReading).toHaveBeenCalledWith('next', ['d', 'c']);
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
    expect(orderReading).toHaveBeenCalledWith(to, ['a']);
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
    expect(orderReading).toHaveBeenCalledWith('next', ['a', 'b', 'c']);
  });

  it('keeps the lead and restores the saved list if a reorder fails', async () => {
    orderReading.mockRejectedValueOnce(new Error('offline'));
    getReadingList.mockResolvedValue({
      reading: [], next: [{ id: 'a', title: 'First' }, { id: 'b', title: 'Second' }], saw: []
    });
    renderHome();
    fireEvent.click(await screen.findByRole('button', { name: 'Reorder First' }));
    fireEvent.click(screen.getByRole('button', { name: 'Down' }));
    expect(await screen.findByText('That change didn’t save. Try again.')).toBeVisible();
    expect(document.querySelector('.evening__choice h3')).toHaveTextContent('First');
    expect(getReadingList).toHaveBeenCalledTimes(2);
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

