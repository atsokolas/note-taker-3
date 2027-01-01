import { act, fireEvent, render as renderSync, screen, waitFor, within } from '@testing-library/react';
import ArticleReader from './ArticleReader';
import SecondReading from './reader/SecondReading';
import { waitingLine } from './handoff/waitingLine';
import { getHandoff, readingAgents, requestReading, reviewReading } from '../api/handoffs';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import * as Router from 'react-router-dom';
import { writeReturnTicket } from './wiki/open-sentence/openSentenceJourney';
import { checkOriginalSource, getArticleReadingState, markPassageOpened, saveArticleReadingState, sealArticle } from '../api/articleReadingState';
import { createHighlight, deleteHighlight } from '../api/highlights';
import { libraryExplorations } from '../api/authoredExplorations';
import { getConcepts } from '../api/concepts';
import { getNotebookSummaries } from '../api/notebook';
import { listReturnQueue } from '../api/returnQueue';
import { readOwnMuseum } from '../api/museum';
import { canExplainBack } from '../api/readingRoom';
import { listWikiPages } from '../api/wiki';
import { fetchAdded, fetchMarginNotes } from '../api/retrieval';
import { fileReadingProposal, getPushesAgainst } from '../api/judgmentResolution';
import useTextSelection from './reader/useTextSelection';
import { handOffSentence, resetFirstPaint } from '../motion/columnMotion';
import { useFinePointer, usePrefersReducedMotion } from '../hooks/useMotionPreferences';
import { ARTICLE_PASSAGE_FRAGMENT_LIMIT } from '../utils/articlePassageAnchor';
import { buildArticlePassageHref } from '../utils/sourceRoutes';
import { cleanSourceTextForDisplay } from '../utils/sourceDisplayText';
import { passageFromSelection } from './wiki/open-sentence/LibraryPassagePicker';

jest.mock('../api/authoredExplorations', () => ({
  ...jest.requireActual('../api/authoredExplorations'),
  libraryExplorations: { load: jest.fn(), save: jest.fn(), keep: jest.fn(), discard: jest.fn() }
}));
jest.mock('../api/handoffs');
jest.mock('../api/articleReadingState', () => ({ getArticleReadingState: jest.fn(async () => null), saveArticleReadingState: jest.fn(async () => {}), markPassageOpened: jest.fn(async () => {}), checkOriginalSource: jest.fn(async () => null), sealArticle: jest.fn(async () => null), breakSeal: jest.fn(async () => null) }));
jest.mock('../api/highlights', () => ({
  createHighlight: jest.fn(),
  deleteHighlight: jest.fn(),
  updateHighlight: jest.fn()
}));
jest.mock('../api/wiki', () => ({
  listWikiPages: jest.fn(async () => [])
}));
jest.mock('../api/retrieval', () => ({ fetchMarginNotes: jest.fn(async () => []), fetchAdded: jest.fn() }));
jest.mock('../api/concepts', () => ({ getConcepts: jest.fn() }));
jest.mock('../api/notebook', () => ({ getNotebookSummaries: jest.fn() }));
jest.mock('../api/returnQueue', () => ({ listReturnQueue: jest.fn() }));
jest.mock('../api/museum', () => ({ readOwnMuseum: jest.fn(), onOwnMuseum: () => () => {} }));
jest.mock('../api/readingRoom', () => ({
  canExplainBack: jest.fn(async () => false),
  explainBack: jest.fn()
}));
jest.mock('../api/judgmentResolution', () => ({
  getPushesAgainst: jest.fn(async () => null),
  fileReadingProposal: jest.fn(async () => ({}))
}));
jest.mock('./reader/SelectionMenu', () => ({ onAsk, onWorkWithPassage, onThought }) => (
  <>
    {onAsk ? <button type="button" onClick={onAsk}>Ask</button> : null}
    <button type="button" onClick={onWorkWithPassage}>Work with this passage</button>
    {onThought ? <button type="button" onClick={onThought}>Leave a thought</button> : null}
  </>
));
jest.mock('./reader/ReadingRail', () => ({ action, notice }) => <div data-testid="reading-rail">{action}{notice}</div>);
jest.mock('./reader/useTextSelection', () => jest.fn());
jest.mock('../hooks/useMotionPreferences', () => ({
  usePrefersReducedMotion: jest.fn(() => false),
  useFinePointer: jest.fn(() => true)
}));
jest.mock('../motion/columnMotion', () => {
  const actual = jest.requireActual('../motion/columnMotion');
  return {
    ...actual,
    handOffSentence: jest.fn((...args) => actual.handOffSentence(...args))
  };
});

// Let the real mounted effects settle before the next assertion or cleanup.
const render = async (ui) => {
  let view;
  await act(async () => { view = renderSync(ui); });
  return { ...view, rerender: async (next) => { await act(async () => view.rerender(next)); } };
};

const openArticleActions = async () => {
  fireEvent.click(screen.getByText('Article actions'));
  await screen.findByRole('button', { name: 'Add to project' });
};

beforeEach(() => {
  readOwnMuseum.mockResolvedValue({ museum: { pieces: [] } });
  fetchAdded.mockResolvedValue([]);
  canExplainBack.mockResolvedValue(false);
  getConcepts.mockResolvedValue([]);
  getNotebookSummaries.mockResolvedValue([]);
  listReturnQueue.mockResolvedValue([]);
  getPushesAgainst.mockResolvedValue(null);
  getArticleReadingState.mockResolvedValue(null);
  saveArticleReadingState.mockResolvedValue();
  markPassageOpened.mockResolvedValue();
  checkOriginalSource.mockResolvedValue(null);
  sealArticle.mockResolvedValue(null);
  libraryExplorations.load.mockResolvedValue({ userId: 'owner-1', explorations: [] });
});

describe('ArticleReader', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    libraryExplorations.save.mockImplementation(async (articleId, highlightId, payload) => ({ articleId, highlightId, revision: payload.expectedRevision + 1, draft: payload.draft, keeps: [] }));
    window.sessionStorage.clear();
    window.localStorage.clear();
    window.history.replaceState({}, '', '/library?articleId=article-1');
    jest.spyOn(Router, 'useLocation').mockImplementation(() => ({ pathname: window.location.pathname, search: window.location.search, hash: window.location.hash }));
    resetFirstPaint();
    listWikiPages.mockResolvedValue([]);
    fetchMarginNotes.mockResolvedValue([]);
    usePrefersReducedMotion.mockReturnValue(false);
    useFinePointer.mockReturnValue(true);
    useTextSelection.mockReturnValue({
      selectionState: {
        isOpen: false,
        text: '',
        rect: null,
        anchor: null
      },
      clearSelection: jest.fn()
    });
  });

  it('only asks on request and opens verified takeaways above the intact article', async () => {
    const article = { _id: 'article-1', title: 'Hours', content: '<p>Four people came in.</p>' };
    const page = source => <MemoryRouter><ArticleReader article={source} highlights={[]} /></MemoryRouter>;
    const view = await render(page(article));
    expect(readingAgents).not.toHaveBeenCalled();
    expect(getHandoff).not.toHaveBeenCalled();
    const pending = { id: 'h1', context: { id: article._id }, status: 'waiting', reading: { recipient: 'Codex' } };
    const done = { ...pending, status: 'done', takenBy: 'Codex',
      reading: { summary: 'The board voted.', takeaways: [{ text: 'Count who stayed.', quote: 'Four people came in.' }] } };
    readingAgents.mockResolvedValue({ readers: [{ id: 'c1', label: 'Codex' }], ask: 'Read the article.' });
    requestReading.mockResolvedValue(pending);
    getHandoff.mockResolvedValue(done);
    fireEvent.click(screen.getByText('Ask my agent'));
    fireEvent.click(await screen.findByText('Request reading'));
    expect(await screen.findByText(/Waiting for Codex/)).toBeVisible();
    expect(requestReading).toHaveBeenCalledWith(article._id, 'c1', false);
    fireEvent.click(screen.getByText('Check now'));
    const title = await screen.findByText('Codex’s takeaways');
    expect(title.compareDocumentPosition(screen.getByText('Four people came in.')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const notes = screen.getByRole('region', { name: 'Second reading' });
    fireEvent.click(within(notes).getByText('Passage'));
    expect(await within(notes).findByText('Four people came in.')).toBeVisible();
    fireEvent.click(title);
    expect(screen.getByText('The board voted.')).not.toBeVisible();
    fireEvent.click(title);
    expect(screen.getByText('The board voted.')).toBeVisible();
    expect(getHandoff).toHaveBeenCalledTimes(1);
    reviewReading.mockResolvedValue({ ...done, reading: { ...done.reading, decision: 'ink' } });
    fireEvent.click(screen.getByText('Ink it'));
    expect(await screen.findByText('Inked')).toBeVisible();
    expect(reviewReading).toHaveBeenCalledWith('h1', { decision: 'ink' });
    fireEvent.click(screen.getByText('Read fresh'));
    expect(notes).not.toBeVisible();
    expect(screen.queryByText('Ask again')).toBeNull();
    await view.rerender(page({ ...article, _id: 'other' }));
    expect(screen.queryByText('The board voted.')).toBeNull();
  });

  it('distinguishes same-name connections and submits the selected grant', async () => {
    readingAgents.mockResolvedValue({ ask: 'A brief summary.', detailedAsk: 'A detailed summary.', readers: [
      { id: 'a', label: 'Muse', work: true, checkedAt: new Date().toISOString() },
      { id: 'b', label: 'Muse' }, { id: 'c', label: 'Muse' }, { id: 'd', label: 'Codex' }
    ] });
    requestReading.mockRejectedValueOnce(new Error('Offline'));
    await render(<MemoryRouter><ArticleReader article={{ _id: 'a1', title: 'Hours', content: '<p>Four people.</p>' }} highlights={[]} /></MemoryRouter>);
    fireEvent.click(screen.getByText('Ask my agent'));
    const chooser = await screen.findByLabelText('With');
    expect(Array.from(chooser.options, item => item.text)).toEqual([
      'Muse · Work · checked just now', 'Muse · never checks for work', 'Muse · never checks for work (2)', 'Codex · never checks for work'
    ]);
    fireEvent.change(chooser, { target: { value: 'c' } });
    expect(screen.getByText('A brief summary.')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Summary'), { target: { value: 'detailed' } });
    expect(screen.getByText('A detailed summary.')).toBeVisible();
    fireEvent.click(screen.getByText('Request reading'));
    expect(await screen.findByText(/Could not reach your agent/)).toBeVisible();
    expect(requestReading).toHaveBeenCalledWith('a1', 'c', true);
  });

  it('says whether the chosen agent has asked since, and offers Noeis when it will not come', () => {
    const at = '2026-12-21T19:16:00Z';
    const now = Date.parse(at) + 60 * 1000;
    const base = { to: 'm', createdAt: at, reading: { recipient: 'Muse' } };
    const never = waitingLine({ ...base, waitingOn: { label: 'Muse', checkedAt: null } }, now);
    expect(never.text).toMatch(/Muse has never checked Noeis for work/);
    expect(never.offer).toBe(true);
    expect(waitingLine({ ...base, waitingOn: { label: 'Muse', gone: true } }, now)).toEqual({ text: 'Muse was disconnected, so nothing will pick this up.', offer: true });
    const before = waitingLine({ ...base, waitingOn: { label: 'Muse', checkedAt: '2026-12-21T12:00:00Z' } }, now);
    expect([before.text.includes("hasn't checked Noeis since you asked"), before.offer]).toEqual([true, false]);
    expect(waitingLine({ ...base, waitingOn: { label: 'Muse', checkedAt: '2026-12-21T12:00:00Z' } }, now + 16 * 60 * 1000).offer).toBe(true);
    expect(waitingLine({ ...base, to: 'noeis' }, now)).toEqual({ text: 'Noeis is starting.', offer: false });
  });

  it('stays responsive across a three-minute pickup without exhausting the request budget', async () => {
    jest.useFakeTimers();
    const waiting = { id: 'h1', to: 'a', context: { id: 'a1' }, status: 'waiting', reading: { recipient: 'Muse' } };
    getHandoff.mockResolvedValue(waiting);
    const view = renderSync(<SecondReading articleId="a1" initial={waiting} latest="h1" />);
    const advance = ms => act(async () => { jest.advanceTimersByTime(ms); });
    try {
      await advance(5000);
      for (let i = 0; i < 5; i++) await advance(30000);
      await advance(25000);
      expect(getHandoff).toHaveBeenCalledTimes(6);
      getHandoff.mockResolvedValueOnce({ ...waiting, status: 'taken', takenBy: 'Muse' });
      await advance(5000);
      expect(screen.getByText(/Muse is reading/)).toBeVisible();
      getHandoff.mockResolvedValue({ ...waiting, status: 'done', takenBy: 'Muse', reading: { summary: 'Two paragraphs.', takeaways: [] } });
      await advance(5000);
      expect(screen.getByText('Two paragraphs.')).toBeVisible();
      await advance(60000);
      expect(getHandoff).toHaveBeenCalledTimes(8);
    } finally {
      view.unmount();
      jest.useRealTimers();
    }
  });

  it('reopens a prior reading and never reports an unconfirmed bookmark as saved', async () => {
    getHandoff.mockResolvedValue({ id: 'past', context: { id: 'article-1' }, status: 'done', takenBy: 'Claude',
      reading: { summary: 'A measured claim.', takeaways: [{ text: 'A thought.', quote: 'A real source.' }] } });
    reviewReading.mockRejectedValueOnce(new Error('Offline'));
    await render(<MemoryRouter><ArticleReader article={{ _id: 'article-1', title: 'Hours', content: '<p>A real source.</p>', readingHandoff: 'past' }} highlights={[]} /></MemoryRouter>);
    const keep = screen.getByRole('button', { name: 'Keep takeaway 1' });
    fireEvent.click(keep);
    expect(await screen.findByText(/not confirmed/)).toBeVisible();
    expect(keep).toHaveAttribute('aria-pressed', 'false');
    expect(getHandoff).toHaveBeenCalledWith('past');
  });

  it('keeps the visible passage in place when a highlight rewrites the article', async () => {
    const sentence = 'The sentence you are reading stays put after the mark lands.';
    const article = {
      _id: 'article-1',
      title: 'A real source',
      content: `<p>${sentence}</p><p>A later paragraph.</p>`
    };
    const originalRect = HTMLElement.prototype.getBoundingClientRect;
    const originalHeight = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
    HTMLElement.prototype.getBoundingClientRect = function measurePassage() {
      if (this.tagName === 'P' && String(this.textContent).includes('stays put')) {
        const top = this.querySelector('mark') ? 2480 : 480;
        return { top, bottom: top + 40, height: 40, left: 0, right: 40, width: 40, x: 0, y: top, toJSON() { return {}; } };
      }
      return { top: 0, bottom: 0, height: 0, left: 0, right: 0, width: 0, x: 0, y: 0, toJSON() { return {}; } };
    };
    window.scrollBy = jest.fn();
    try {
      const view = await render(
        <MemoryRouter>
          <ArticleReader article={article} highlights={[]} />
        </MemoryRouter>
      );
      await view.rerender(
        <MemoryRouter>
          <ArticleReader article={article} highlights={[{ _id: 'highlight-1', text: sentence }]} />
        </MemoryRouter>
      );
      expect(document.querySelector('.article-reader-content mark')).toHaveTextContent(sentence);
      expect(window.scrollBy).toHaveBeenCalledWith({ top: 2000, behavior: 'instant' });
    } finally {
      HTMLElement.prototype.getBoundingClientRect = originalRect;
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalHeight });
    }
  });

  it('sets a passage you marked elsewhere beside the paragraph it is close to', async () => {
    const paragraph = 'Surgeons resisted written checklists for years, insisting that judgment and memory were enough in the theatre.';
    fetchMarginNotes.mockResolvedValue([{
      paragraph: 0,
      relation: 'close',
      highlight: { _id: 'h-elsewhere', text: 'A checklist is a net for the expert who forgets the obvious step, not a crutch.', articleId: 'article-2', articleTitle: 'The Checklist Manifesto' }
    }]);
    await render(
      <MemoryRouter>
        <ArticleReader article={{ _id: 'article-1', title: 'Theatre', content: `<p>Short opener.</p><p>${paragraph}</p>` }} highlights={[]} />
      </MemoryRouter>
    );
    expect(await screen.findByRole('link', { name: /You marked something close in The Checklist Manifesto/ })).toHaveAttribute('href', expect.stringContaining('article-2'));
    expect(fetchMarginNotes).toHaveBeenCalledWith({ articleId: 'article-1', paragraphs: [paragraph] });
    expect(document.querySelector('.library-margin-note')).toHaveAttribute('data-beside', '1');
  });

  it('stays readable while no article is selected', async () => {
    await render(<ArticleReader />);
    expect(screen.getByText('Select an article to start reading.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Read fresh' })).not.toBeInTheDocument();
    expect(libraryExplorations.load).not.toHaveBeenCalled();
  });

  it('walks paragraphs on J and K and turns pieces on N and P, leaving typing and shortcuts alone', async () => {
    const onNext = jest.fn();
    await render(<MemoryRouter>
      <ArticleReader article={{ _id: 'article-1', title: 'A real source', content: '<p>One.</p><p>Two.</p><p>Three.</p>' }} highlights={[]} onNext={onNext} />
    </MemoryRouter>);
    const here = () => document.querySelector('.is-reader-here')?.textContent;
    fireEvent.keyDown(document, { key: 'j' });
    expect(here()).toBe('One.');
    fireEvent.keyDown(document, { key: 'J' });
    fireEvent.keyDown(document, { key: 'j' });
    fireEvent.keyDown(document, { key: 'j' });
    expect(here()).toBe('Three.');
    fireEvent.keyDown(document, { key: 'k' });
    expect(here()).toBe('Two.');
    expect(document.querySelectorAll('.is-reader-here')).toHaveLength(1);
    fireEvent.keyDown(document, { key: 'n', metaKey: true });
    const input = document.createElement('input');
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: 'n' });
    input.remove();
    expect(onNext).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'n' });
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(() => fireEvent.keyDown(document, { key: 'p' })).not.toThrow();
  });

  it('highlights on H only while a selection is open', async () => {
    useTextSelection.mockReturnValue({ selectionState: { text: 'One.', anchor: null, isOpen: true }, clearSelection: jest.fn() });
    createHighlight.mockResolvedValue({ _id: 'highlight-key' });
    const { rerender } = await render(<MemoryRouter>
      <ArticleReader article={{ _id: 'article-1', title: 'A real source', content: '<p>One.</p>' }} highlights={[]} />
    </MemoryRouter>);
    fireEvent.keyDown(document, { key: 'h', ctrlKey: true });
    expect(createHighlight).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'h' });
    await waitFor(() => expect(createHighlight).toHaveBeenCalledWith(expect.objectContaining({ text: 'One.' })));
    useTextSelection.mockReturnValue({ selectionState: { text: '', anchor: null, isOpen: false, rect: null }, clearSelection: jest.fn() });
    await rerender(<MemoryRouter>
      <ArticleReader article={{ _id: 'article-1', title: 'A real source', content: '<p>One.</p>' }} highlights={[]} />
    </MemoryRouter>);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Work with this passage' })).toBeNull());
    fireEvent.keyDown(document, { key: 'h' });
    expect(createHighlight).toHaveBeenCalledTimes(1);
  });

  it('undo removes only the confirmed new highlight, and keeps it if deletion fails', async () => {
    const remove = jest.fn();
    let selecting = true;
    useTextSelection.mockImplementation(() => ({
      selectionState: { text: 'One.', anchor: { text: 'One.' }, isOpen: selecting },
      clearSelection: () => { selecting = false; }
    }));
    createHighlight.mockResolvedValue({ _id: 'new-mark' });
    deleteHighlight.mockRejectedValueOnce(new Error('offline'));
    await render(<ArticleReader article={{ _id: 'article-1', content: '<p>One.</p>' }} highlights={[]} onHighlightRemove={remove} />);
    fireEvent.keyDown(document, { key: 'h' });
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(deleteHighlight).toHaveBeenCalledWith({ articleId: 'article-1', highlightId: 'new-mark' });
    expect(await screen.findByText(/Could not undo/)).toBeVisible();
    expect(remove).not.toHaveBeenCalled();
  });

  it('reads fresh without remounting writing, changing footnotes or saving on Escape', async () => {
    window.history.replaceState({}, '', '/library?articleId=article-1&highlightId=highlight-1&exploration=1');
    libraryExplorations.load.mockResolvedValue({ userId: 'owner-1', explorations: [{ highlightId: 'highlight-1', revision: 2, draft: { writing: 'Words worth keeping.', originalText: 'A source sentence.' } }] });
    const onOpenedSentence = jest.fn();
    const article = { _id: 'article-1', content: '<p>A source sentence. <a href="#footnote-1">[1]</a></p><p id="footnote-1">The original footnote.</p>' };
    await render(<ArticleReader article={article} highlights={[{ _id: 'highlight-1', text: 'A source sentence.' }]} focusedHighlightId="highlight-1" onOpenedSentence={onOpenedSentence} />);
    const writing = await screen.findByRole('textbox', { name: 'Your writing' });
    await waitFor(() => expect(writing).toHaveValue('Words worth keeping.'));
    const footnote = screen.getByText('The original footnote.');
    fireEvent.click(screen.getByRole('button', { name: 'Read fresh' }));
    expect(screen.getByRole('button', { name: 'Show my work' })).toHaveAttribute('aria-pressed', 'true');
    expect(onOpenedSentence).toHaveBeenLastCalledWith('');
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Show my work' }));
    expect(screen.getByRole('textbox', { name: 'Your writing' })).toBe(writing);
    expect(writing).toHaveValue('Words worth keeping.');
    expect(screen.getByText('The original footnote.')).toBe(footnote);
    expect(screen.getByRole('link', { name: '[1]' })).toHaveAttribute('href', '#footnote-1');
    expect(onOpenedSentence).toHaveBeenLastCalledWith('A source sentence.');
    expect(libraryExplorations.load).toHaveBeenCalledTimes(1);
    expect(libraryExplorations.save).not.toHaveBeenCalled();
  });

  it('opens the Forum composer with only the Library reference', async () => {
    const article = { _id: 'article-1', title: 'Hours', url: 'https://example.org/hours', content: 'Private copy.' };
    await render(<ArticleReader article={article} highlights={[]} />);
    await openArticleActions();
    expect(screen.getByRole('link', { name: 'Discuss in Forum' })).toHaveAttribute('href', '/forum/share/article/article-1');
  });

  it('shows the original once for a Forum link, even when article actions are open', async () => {
    const article = { _id: 'article-1', title: 'Hours', url: 'https://example.org/hours', importMeta: { provider: 'forum' } };
    await render(<ArticleReader article={article} highlights={[]} />);
    const source = screen.getByRole('link', { name: 'Open source' });
    expect(source).toBeVisible();
    expect(source).toHaveAttribute('href', article.url);
    expect(screen.queryByRole('button', { name: 'Read fresh' })).toBeNull();
    await openArticleActions();
    expect(screen.getByRole('link', { name: 'Open source' })).toBe(source);
  });

  it('opens a saved discussion in this app and never follows a foreign discussion path', async () => {
    const path = '/forum/1234567890abcdef12345678';
    const url = 'https://www.noeis.io' + path;
    const page = sourcePath => <ArticleReader article={{
      _id: 'article-1', title: 'Hours', url, importMeta: { provider: 'forum', sourceType: 'discussion', sourcePath }
    }} highlights={[]} />;
    const view = await render(page(path));
    const discussion = screen.getByRole('link', { name: 'Open discussion' });
    expect(discussion).toHaveAttribute('href', path);
    expect(discussion).not.toHaveAttribute('target');
    await openArticleActions();
    expect(screen.queryByRole('link', { name: 'Open source' })).toBeNull();
    await view.rerender(page('//elsewhere.org' + path));
    expect(screen.queryByRole('link', { name: 'Open discussion' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Open source' })).toHaveAttribute('href', url);
  });

  it.each([['forum', 'Saved text.'], ['other', '']])('keeps the source in actions for %s with content "%s"', async (provider, content) => {
    const article = { _id: 'article-1', title: 'Hours', url: 'https://example.org/hours', content, importMeta: { provider } };
    await render(<ArticleReader article={article} highlights={[]} />);
    expect(screen.queryByRole('link', { name: 'Open source' })).toBeNull();
    await openArticleActions();
    expect(screen.getByRole('link', { name: 'Open source' })).toHaveAttribute('href', article.url);
  });

  it('opens a footnote in place, dresses a filing, and says when the original is gone', async () => {
    const article = {
      _id: 'article-1',
      title: 'Costco 10-K 2025',
      url: 'https://www.sec.gov/Archives/costco.htm',
      sourceGoneAt: '2026-10-01T00:00:00Z',
      content: '<p>Revenue rose 7%.<sup><a href="#fn1">1</a></sup></p><ol><li id="fn1">Net of membership fees.</li></ol>'
    };
    const { container } = await render(<ArticleReader article={article} highlights={[]} />);
    expect(container.querySelector('.article-reader')).toHaveAttribute('data-source-kind', 'filing');
    await openArticleActions();
    expect(screen.getByText(/The original is gone\. Your copy isn/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: '1' }));
    expect(screen.getByRole('note')).toHaveTextContent('Net of membership fees.');
    expect(window.location.hash).toBe('');
  });

  it('finds authored work from the article itself without a requested highlight', async () => {
    libraryExplorations.load.mockResolvedValue({ userId: 'owner-1', explorations: [{ highlightId: 'highlight-1', revision: 1, draft: { title: 'A thought from this source', writing: 'My own words.', returnNote: 'Try another example.' } }] });
    const onOpenedSentence = jest.fn();
    await render(<MemoryRouter><ArticleReader article={{ _id: 'article-1', content: 'An exact passage.' }} highlights={[{ _id: 'highlight-1', text: 'An exact passage.' }]} onOpenedSentence={onOpenedSentence} /></MemoryRouter>);
    expect(await screen.findByRole('button', { name: 'A thought from this source' })).toBeVisible();
    expect(screen.getByText('Try another example.')).toBeVisible();
    expect(screen.queryByLabelText('Your writing')).not.toBeInTheDocument();
    expect(onOpenedSentence).not.toHaveBeenCalled();
    expect(libraryExplorations.save).not.toHaveBeenCalled();
  });

  it('keeps the recovery route mounted when the requested highlight disappears', async () => {
    libraryExplorations.load.mockResolvedValue({ userId: 'owner-1', explorations: [{ highlightId: 'highlight-gone', revision: 1, draft: { writing: 'The mark went away; the thought did not.', originalText: 'Earlier quotation.' } }] });
    await render(<MemoryRouter><ArticleReader article={{ _id: 'article-1', content: 'The article still reads normally.' }} highlights={[]} focusedHighlightId="highlight-gone" /></MemoryRouter>);
    expect(await screen.findByText('The mark went away; the thought did not.', { selector: 'summary' })).toBeVisible();
    expect(screen.getByText('Earlier quotation.')).toBeVisible();
    expect(screen.getByText('The article still reads normally.')).toBeVisible();
    expect(libraryExplorations.save).not.toHaveBeenCalled();
  });

  it('saves the exact selected passage and opens writing while preserving Library scope', async () => {
    window.history.replaceState({}, '', '/library?scope=kept&folder=folder-1');
    const selection = { text: 'A passage worth working with.', anchor: { prefix: 'Before. ', suffix: ' After.', startOffsetApprox: 8 }, isOpen: true };
    useTextSelection.mockReturnValue({ selectionState: selection, clearSelection: jest.fn() });
    createHighlight.mockResolvedValue({ _id: 'highlight-new' });
    await render(<MemoryRouter initialEntries={['/library?scope=kept&folder=folder-1']}>
      <ArticleReader article={{ _id: 'article-1', title: 'A real source', content: selection.text }} highlights={[]} />
    </MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Work with this passage' }));
    await waitFor(() => expect(useNavigate()).toHaveBeenCalledWith({ pathname: '/library', search: 'scope=kept&folder=folder-1&articleId=article-1&highlightId=highlight-new&exploration=1', hash: '' }));
    expect(createHighlight).toHaveBeenCalledWith(expect.objectContaining({ articleId: 'article-1', text: selection.text, anchor: selection.anchor }));
  });

  it('opens an annotation field after Leave a thought instead of only highlighting', async () => {
    window.history.replaceState({}, '', '/library?articleId=article-1');
    const selection = {
      text: 'A passage worth keeping.',
      anchor: { prefix: 'Before. ', suffix: ' After.', startOffsetApprox: 8 },
      isOpen: true
    };
    useTextSelection.mockReturnValue({ selectionState: selection, clearSelection: jest.fn() });
    createHighlight.mockResolvedValue({ _id: 'highlight-thought', text: selection.text, note: '' });
    await render(
      <MemoryRouter initialEntries={['/library?articleId=article-1']}>
        <ArticleReader
          article={{ _id: 'article-1', title: 'A real source', content: `<p>${selection.text}</p>` }}
          highlights={[]}
        />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Leave a thought' }));
    expect(await screen.findByRole('textbox', { name: 'Your thought' })).toBeVisible();
    await waitFor(() => expect(useNavigate()).toHaveBeenCalledWith({
      pathname: '/library',
      search: 'articleId=article-1&highlightId=highlight-thought&thought=1',
      hash: ''
    }));
    expect(createHighlight).toHaveBeenCalledWith(expect.objectContaining({
      articleId: 'article-1',
      text: selection.text,
      anchor: selection.anchor
    }));
  });

  it('opens the thought editor when arriving to annotate a saved passage', async () => {
    window.history.replaceState({}, '', '/library?articleId=article-1&highlightId=highlight-1&thought=1');
    jest.spyOn(Router, 'useLocation').mockImplementation(() => ({
      pathname: '/library',
      search: window.location.search,
      hash: '',
      key: 'thought-arrival'
    }));
    await render(
      <MemoryRouter initialEntries={['/library?articleId=article-1&highlightId=highlight-1&thought=1']}>
        <ArticleReader
          article={{ _id: 'article-1', content: '<p>A source sentence.</p>' }}
          highlights={[{ _id: 'highlight-1', text: 'A source sentence.', note: '' }]}
          focusedHighlightId="highlight-1"
        />
      </MemoryRouter>
    );
    expect(await screen.findByRole('textbox', { name: 'Your thought' })).toBeVisible();
  });

  it('explains an oversized passage before creating a highlight', async () => {
    const text = 'a'.repeat(4001);
    useTextSelection.mockReturnValue({ selectionState: { text, isOpen: true }, clearSelection: jest.fn() });
    await render(<ArticleReader article={{ _id: 'article-1', content: text }} highlights={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Work with this passage' }));
    expect(screen.getByText('Choose a passage of 4000 characters or fewer to start writing.')).toBeInTheDocument();
    expect(createHighlight).not.toHaveBeenCalled();
  });

  it('restores durable Library writing after leaving, without saving merely to read it', async () => {
    const article = { _id: 'article-1', title: 'A real source', content: 'An exact passage.' };
    const highlight = { _id: 'highlight-1', text: 'An exact passage.' };
    let saved;
    libraryExplorations.save.mockImplementation(async (articleId, highlightId, payload) => {
      saved = { articleId, highlightId, revision: payload.expectedRevision + 1, draft: payload.draft, keeps: [] };
      return saved;
    });
    const reader = () => <MemoryRouter initialEntries={['/library?articleId=article-1&highlightId=highlight-1&exploration=1']}>
      <ArticleReader article={article} highlights={[highlight]} focusedHighlightId="highlight-1" />
    </MemoryRouter>;
    window.history.replaceState({}, '', '/library?articleId=article-1&highlightId=highlight-1&exploration=1');
    const first = await render(reader());
    const writing = await screen.findByRole('textbox', { name: 'Your writing' });
    await waitFor(() => expect(writing).toBeEnabled());
    fireEvent.change(writing, { target: { value: 'My own distinction.' } });
    await waitFor(() => expect(saved?.draft?.originalText).toBe(highlight.text));
    first.unmount();
    libraryExplorations.load.mockResolvedValue({ userId: 'owner-1', explorations: [saved] });
    libraryExplorations.save.mockClear();
    await render(reader());
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Your writing' })).toHaveValue('My own distinction.'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Close', exact: true })[0]);
    expect(libraryExplorations.save).not.toHaveBeenCalled();
  });

  it('returns an exact excerpt to its originating authored pocket without opening a Library experiment', async () => {
    listWikiPages.mockImplementation(() => new Promise(() => {}));
    const passage = 'A second attempt remains possible.';
    const anchor = { text: passage, prefix: '', suffix: '', startOffsetApprox: 0 };
    writeReturnTicket({ articleId: 'article-1', pageId: 'wiki-1', pageTitle: 'Product strategy', claimId: 'claim-1', sentence: 'Try the smallest experiment.', passage, anchor, reopen: true });
    window.history.replaceState({}, '', buildArticlePassageHref({ articleId: 'article-1', anchor }));
    await render(<MemoryRouter><ArticleReader article={{ _id: 'article-1', title: 'Nomad', content: `<p>${passage}</p>` }} highlights={[]} /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Back to Product strategy →' })).toHaveAttribute('href', '/wiki/read/wiki-1?claimId=claim-1&exploration=1');
    expect(screen.getByText(/You were holding Try the smallest experiment/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open' })).not.toBeInTheDocument();
    expect(createHighlight).not.toHaveBeenCalled();
  });

  it('opens an exact article-excerpt fragment as a transient passage without saving it', async () => {
    listWikiPages.mockImplementation(() => new Promise(() => {}));
    const previousScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = jest.fn();
    const content = 'There must be room to be wrong without losing the next attempt.';
    const href = buildArticlePassageHref({
      articleId: 'article-1',
      anchor: {
        text: 'room to be wrong',
        prefix: 'There must be ',
        suffix: ' without losing the next attempt.',
        startOffsetApprox: 14
      }
    });
    window.history.replaceState({}, '', href);

    await render(
      <ArticleReader
        article={{ _id: 'article-1', title: 'Parenting', content: `<p>${content}</p>` }}
        highlights={[]}
      />
    );

    const transient = screen.getByText('room to be wrong');
    expect(transient).toHaveTextContent('room to be wrong');
    expect(transient).toHaveClass('article-passage-return', 'is-cited-passage');
    expect(transient).not.toHaveAttribute('data-highlight-id');
    expect(createHighlight).not.toHaveBeenCalled();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    Element.prototype.scrollIntoView = previousScrollIntoView;
  });

  it('resolves a search against the readable article, including after hidden metadata', async () => {
    Router.useLocation.mockReturnValue({ pathname: '/library', search: '?articleId=article-1', hash: '', state: { passageQuery: 'chosen' } });
    const content = '<p>Reading Time: 7 minutes</p><p>Second &amp; chosen paragraph.</p><p>After.</p>';
    await render(<ArticleReader article={{ _id: 'article-1', title: 'Searching', content }} />);
    expect(screen.getByText('Second & chosen paragraph.')).toHaveAttribute('data-transient-passage', 'true');
    expect(createHighlight).not.toHaveBeenCalled();
  });

  it('keeps the text readable while waiting to check a selection against existing marks', async () => {
    useTextSelection.mockReturnValue({ selectionState: { text: 'Picking', isOpen: true }, clearSelection: jest.fn() });
    const article = { _id: 'article-1', title: 'A selection', content: '<p>Picking a sentence to remember.</p>' };
    const view = await render(<ArticleReader article={article} marksPending />);
    expect(screen.getByText('Picking a sentence to remember.')).toBeVisible();
    expect(screen.queryByText('Work with this passage')).toBeNull();
    await view.rerender(<ArticleReader article={article} />);
    expect(screen.getByText('Work with this passage')).toBeVisible();
  });

  it('returns a canonical chooser selection to its exact paragraph and decoded entities', async () => {
    listWikiPages.mockImplementation(() => new Promise(() => {}));
    const content = '<p>Before &amp; context.</p><p>Second &amp; chosen paragraph.</p><p>After.</p>';
    const text = cleanSourceTextForDisplay(content);
    const passage = 'Second & chosen paragraph.';
    const start = text.indexOf(passage);
    const selected = passageFromSelection({
      article: { _id: 'article-1', title: 'Three paragraphs' },
      text,
      start,
      end: start + passage.length
    });
    window.history.replaceState({}, '', selected.href);

    await render(
      <ArticleReader
        article={{ _id: 'article-1', title: 'Three paragraphs', content }}
        highlights={[]}
      />
    );

    expect(screen.getByText(passage)).toHaveAttribute('data-transient-passage', 'true');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(createHighlight).not.toHaveBeenCalled();
  });

  it('keeps normal reading and saved highlights intact beside a transient passage return', async () => {
    listWikiPages.mockImplementation(() => new Promise(() => {}));
    const content = 'A saved fact sits here. The exact private excerpt follows.';
    const href = buildArticlePassageHref({
      articleId: 'article-1',
      anchor: {
        text: 'exact private excerpt',
        prefix: 'A saved fact sits here. The ',
        suffix: ' follows.',
        startOffsetApprox: 28
      }
    });
    window.history.replaceState({}, '', href);
    await render(
      <ArticleReader
        article={{ _id: 'article-1', title: 'Two kinds of ink', content: `<p>${content}</p>` }}
        highlights={[{ _id: 'saved-1', text: 'A saved fact', anchor: { text: 'A saved fact', prefix: '', suffix: ' sits here.', startOffsetApprox: 0 } }]}
      />
    );

    expect(screen.getByText('A saved fact')).toHaveAttribute('data-highlight-id', 'highlight-saved-1');
    expect(screen.getByText('exact private excerpt')).toHaveAttribute('data-transient-passage', 'true');
    expect(screen.queryByRole('complementary', { name: 'Saved passage' })).not.toBeInTheDocument();
  });

  it('states when an exact historical excerpt changed while leaving the article readable', async () => {
    listWikiPages.mockImplementation(() => new Promise(() => {}));
    const href = buildArticlePassageHref({
      articleId: 'article-1',
      anchor: {
        text: 'room to be wrong',
        prefix: 'There must be ',
        suffix: ' without losing the next attempt.',
        startOffsetApprox: 14
      }
    });
    window.history.replaceState({}, '', href);
    await render(
      <ArticleReader
        article={{ _id: 'article-1', title: 'Changed source', content: '<p>There must be room to recover.</p>' }}
        highlights={[]}
      />
    );

    expect(screen.getByRole('status')).toHaveTextContent('no longer present exactly');
    expect(screen.getByText('There must be room to recover.')).toBeInTheDocument();
  });

  it('ignores a passage fragment when the open Library route names another article', async () => {
    listWikiPages.mockImplementation(() => new Promise(() => {}));
    const href = buildArticlePassageHref({
      articleId: 'article-1',
      anchor: {
        text: 'room to be wrong',
        prefix: 'There must be ',
        suffix: ' without losing the next attempt.',
        startOffsetApprox: 14
      }
    });
    window.history.replaceState({}, '', href.replace('articleId=article-1', 'articleId=article-2'));
    await render(
      <ArticleReader
        article={{ _id: 'article-1', title: 'Parenting', content: '<p>There must be room to be wrong without losing the next attempt.</p>' }}
        highlights={[]}
      />
    );

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByText('There must be room to be wrong without losing the next attempt.')).toBeInTheDocument();
  });

  it('reports malformed and oversized passage fragments without disturbing the article', async () => {
    listWikiPages.mockImplementation(() => new Promise(() => {}));
    window.history.replaceState({}, '', '/library?articleId=article-1#passage=%7Bbad');
    await render(
      <ArticleReader
        article={{ _id: 'article-1', title: 'Still readable', content: '<p>The article remains.</p>' }}
        highlights={[]}
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent('could not be read');
    expect(screen.getByText('The article remains.')).toBeInTheDocument();

    act(() => {
      window.history.replaceState({}, '', `/library?articleId=article-1#passage=${'x'.repeat(ARTICLE_PASSAGE_FRAGMENT_LIMIT + 1)}`);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(screen.getByRole('status')).toHaveTextContent('could not be read');
  });

  it('sends a source with no text of its own to its book page, at the passage asked for', async () => {
    jest.spyOn(Router, 'Navigate').mockImplementation(({ to }) => <p>{`to ${to}`}</p>);
    await render(
      <ArticleReader
        article={{ _id: 'article-1', title: 'Poor Charlie\'s Almanack', content: '', createdAt: '2026-06-07T00:00:00.000Z' }}
        highlights={[{ _id: 'highlight-1', text: 'Invert, always invert.', createdAt: '2026-06-07T00:00:00.000Z' }]}
        focusedHighlightId="highlight-1"
      />
    );

    expect(screen.getByText('to /books/article-1?highlight=highlight-1')).toBeInTheDocument();
    expect(screen.queryByText('Invert, always invert.')).not.toBeInTheDocument();
  });

  it('sends a second copy of a book that went onto the shelf to the book it went into', async () => {
    jest.spyOn(Router, 'Navigate').mockImplementation(({ to }) => <p>{`to ${to}`}</p>);
    await render(
      <ArticleReader
        article={{ _id: 'stray-1', title: 'The Power Broker', content: '', url: 'https://readwise.io/bookreview/101', mergedInto: 'book-1', createdAt: '2026-06-07T00:00:00.000Z' }}
        highlights={[]}
        focusedHighlightId="highlight-1"
      />
    );
    expect(screen.getByText('to /books/book-1?highlight=highlight-1')).toBeInTheDocument();
  });

  it('puts a deep-linked saved passage in the reader when the imported body omits it', async () => {
    const previousScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = jest.fn();
    const { container } = await render(
      <ArticleReader
        article={{
          _id: 'article-1',
          title: 'Abridged import',
          content: '<p>The imported body contains only a short summary.</p>'
        }}
        highlights={[{
          _id: 'highlight-1',
          text: 'The exact cited passage survives in the saved highlight.',
          note: 'The reader should land here.'
        }]}
        focusedHighlightId="highlight-1"
      />
    );

    const passage = screen.getByRole('complementary', { name: 'Saved passage' });
    expect(passage).toHaveTextContent('The exact cited passage survives in the saved highlight.');
    expect(passage).toHaveTextContent('The reader should land here.');
    expect(passage).toHaveAttribute('data-highlight-id', 'highlight-highlight-1');
    expect(container.querySelectorAll('[data-highlight-id="highlight-highlight-1"]')).toHaveLength(1);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
    expect(passage).toHaveClass('is-cited-passage');
    Element.prototype.scrollIntoView = previousScrollIntoView;
  });

  it('lets the focused passage open in place without leaving the article', async () => {
    await render(
      <ArticleReader
        article={{
          _id: 'article-1',
          title: 'Abridged import',
          content: '<p>The imported body contains only a short summary.</p>'
        }}
        highlights={[{
          _id: 'highlight-1',
          text: 'The exact cited passage survives in the saved highlight.'
        }]}
        focusedHighlightId="highlight-1"
      />
    );

    expect(screen.queryByLabelText('Try a narrower wording')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByLabelText('Opened sentence')).toBeInTheDocument();
    expect(screen.getByText(/The saved passage still reads/)).toHaveTextContent(
      'The exact cited passage survives in the saved highlight.'
    );
    expect(screen.queryByRole('link', { name: 'Open in Library →' })).not.toBeInTheDocument();
  });

  it('does not repeat a deep-linked passage already marked in the article body', async () => {
    const { container } = await render(
      <ArticleReader
        article={{
          _id: 'article-1',
          title: 'Full import',
          content: '<p>The exact cited passage is already here.</p>'
        }}
        highlights={[{
          _id: 'highlight-1',
          text: 'The exact cited passage is already here.',
          anchor: { text: 'The exact cited passage is already here.', startOffsetApprox: 0 }
        }]}
        focusedHighlightId="highlight-1"
      />
    );

    expect(screen.queryByRole('complementary', { name: 'Saved passage' })).not.toBeInTheDocument();
    expect(container.querySelectorAll('[data-highlight-id="highlight-highlight-1"]')).toHaveLength(1);
  });

  it('does not render the inline thought partner dock before article content', async () => {
    await render(
      <ArticleReader
        article={{
          _id: 'article-1',
          title: 'Investor letter',
          content: '<p>Cash flow discipline matters.</p>',
          createdAt: '2026-06-07T00:00:00.000Z'
        }}
        highlights={[]}
      />
    );

    expect(screen.queryByTestId('thought-partner-panel')).not.toBeInTheDocument();
    expect(screen.queryByTestId('agent-skill-dock')).not.toBeInTheDocument();
    expect(screen.queryByText(/Ask against the full article/)).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Investor letter');
    expect(screen.getByText('Cash flow discipline matters.')).toBeInTheDocument();
  });

  it('keeps a single page h1 when imported article HTML already includes an h1', async () => {
    const { container } = await render(
      <ArticleReader
        article={{
          _id: 'article-1',
          title: 'Investor letter',
          content: '<h1>Investor letter</h1><p>Cash flow discipline matters.</p>',
          createdAt: '2026-06-07T00:00:00.000Z'
        }}
        highlights={[]}
      />
    );

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Investor letter');
    expect(container.querySelector('.article-reader-content h1')).toBeNull();
    expect(container.querySelector('.article-reader-content h2')).not.toBeNull();
  });

  it('places source provenance outside the selectable article content', async () => {
    const { container } = await render(
      <ArticleReader
        article={{
          _id: 'article-1',
          title: 'Investor letter',
          content: '<p>Cash flow discipline matters.</p>'
        }}
        highlights={[]}
        sourceTrace={<section data-testid="source-trace">Source provenance</section>}
      />
    );

    expect(screen.getByTestId('source-trace')).toBeInTheDocument();
    expect(container.querySelector('.article-reader-content [data-testid="source-trace"]')).toBeNull();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('lets a saved passage answer a held judgment from the direct article reader', async () => {
    listWikiPages.mockResolvedValue([{
      _id: 'judgment-1',
      title: 'Capacity judgment',
      judgment: {
        currentJudgment: 'Deliverable capacity still lags demand.',
        why: [],
        against: []
      }
    }]);

    await render(
      <ArticleReader
        article={{
          _id: 'article-1',
          title: 'Capacity field notes',
          content: '<p>Deliverable capacity lags demand by two years.</p>'
        }}
        highlights={[{
          _id: 'highlight-1',
          text: 'Deliverable capacity lags demand by two years.'
        }]}
      />
    );

    expect(await screen.findByTestId('passage-door-offer')).toHaveTextContent(
      'Deliverable capacity still lags demand.'
    );
    expect(screen.getByRole('button', { name: 'Why' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Against' })).toBeInTheDocument();
    expect(listWikiPages).toHaveBeenCalledTimes(1);
  });

  /* Asking about a sentence saves it first, so the answer has something to
     point at. Asking about one you already kept must not keep it twice. */
  it('offers no Ask on a selection where no model reads the piece', async () => {
    useTextSelection.mockReturnValue({
      selectionState: {
        isOpen: true,
        text: 'Cash flow discipline matters.',
        rect: { top: 100, left: 100, width: 200 },
        anchor: { text: 'Cash flow discipline matters.', startOffsetApprox: 0 }
      },
      clearSelection: jest.fn()
    });
    await render(
      <ArticleReader article={{ _id: 'article-1', title: 'Investor letter', content: '<p>Cash flow discipline matters.</p>' }} />
    );
    expect(screen.getByRole('button', { name: 'Work with this passage' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ask' })).toBeNull();
  });

  /* Every article opened onto a panel: the source record -- who wrote it, when
     it was saved, where else it is used -- sat between the headline and the
     first paragraph. Same record, read after the piece instead of instead of
     starting it. */
  it('opens onto the article, with the source record after the text', async () => {
    await render(
      <ArticleReader
        article={{
          _id: 'article-1',
          title: 'Investor letter',
          content: '<p>Cash flow discipline matters.</p>'
        }}
        highlights={[]}
        sourceTrace={<div data-testid="source-record">Source record</div>}
      />
    );

    const record = screen.getByTestId('source-record');
    const content = document.querySelector('.article-reader-content');
    expect(record).toBeInTheDocument();
    expect(content.compareDocumentPosition(record) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('keeping a source for life', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    resetFirstPaint();
    listWikiPages.mockResolvedValue([]);
    useTextSelection.mockReturnValue({
      selectionState: { isOpen: false, text: '', rect: null, anchor: null },
      clearSelection: jest.fn()
    });
  });

  it('offers the mark, and settles it the moment it is pressed', async () => {
    const onToggleEvergreen = jest.fn().mockResolvedValue({ evergreen: true });
    await render(
      <ArticleReader
        article={{ _id: 'a1', title: 'The Bitter Lesson', content: '<p>Text.</p>' }}
        highlights={[]}
        onToggleEvergreen={onToggleEvergreen}
      />
    );

    await openArticleActions();
    const keep = screen.getByRole('button', { name: 'Keep for good' });
    expect(keep).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(keep);

    await waitFor(() => expect(onToggleEvergreen).toHaveBeenCalledWith('a1', true));
    // It states the fact about the thing, rather than the pending action.
    expect(await screen.findByRole('button', { name: 'Kept for good' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('still reads as kept after the source is reloaded from what the server stored', async () => {
    const onToggleEvergreen = jest.fn().mockResolvedValue({ evergreen: true, evergreenAt: '2026-08-29T12:00:00.000Z' });
    const { rerender } = await render(
      <ArticleReader
        article={{ _id: 'a1', title: 'The Bitter Lesson', content: '<p>Text.</p>' }}
        highlights={[]}
        onToggleEvergreen={onToggleEvergreen}
      />
    );

    await openArticleActions();
    fireEvent.click(screen.getByRole('button', { name: 'Keep for good' }));
    expect(await screen.findByRole('button', { name: 'Kept for good' })).toHaveAttribute('aria-pressed', 'true');

    await rerender(
      <ArticleReader
        article={{
          _id: 'a1',
          title: 'The Bitter Lesson',
          content: '<p>Text.</p>',
          evergreen: true,
          evergreenAt: '2026-08-29T12:00:00.000Z'
        }}
        highlights={[]}
        onToggleEvergreen={onToggleEvergreen}
      />
    );

    expect(screen.getByRole('button', { name: 'Kept for good' })).toHaveAttribute('aria-pressed', 'true');
  });

  /* It sat in the meta line as a grey word between a date and a link, which
     read as another label rather than something you could do. It belongs with
     Move: the other thing you can do to a source. */
  it('sits with the actions, not in the row of metadata labels', async () => {
    await render(
      <ArticleReader
        article={{ _id: 'a1', title: 'A source', content: '<p>Text.</p>' }}
        highlights={[]}
        onMove={() => {}}
        onToggleEvergreen={jest.fn()}
      />
    );
    await openArticleActions();
    const keep = screen.getByRole('button', { name: 'Keep for good' });
    const move = screen.getByRole('button', { name: 'Move' });
    expect(keep.parentElement).toBe(move.parentElement);
    expect(document.querySelector('.article-reader-meta').contains(keep)).toBe(false);
  });

  it('is absent where nothing can be kept', async () => {
    await render(<ArticleReader article={{ _id: 'a1', title: 'A source', content: '<p>Text.</p>' }} highlights={[]} />);
    await openArticleActions();
    expect(screen.queryByRole('button', { name: 'Keep for good' })).not.toBeInTheDocument();
  });
});

describe('Reading destinations', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    resetFirstPaint();
    listWikiPages.mockResolvedValue([]);
    useTextSelection.mockReturnValue({
      selectionState: { isOpen: false, text: '', rect: null, anchor: null },
      clearSelection: jest.fn()
    });
  });

  it('moves an article directly from the visible header and still offers reminders under actions', async () => {
    const onTogglePlacement = jest.fn().mockResolvedValue({ placement: 'later' });
    await render(
      <ArticleReader
        article={{ _id: 'a1', title: 'A source', content: '<p>Text.</p>' }}
        highlights={[]}
        onToggleEvergreen={jest.fn()}
        onTogglePlacement={onTogglePlacement}
      />
    );

    expect(listReturnQueue).not.toHaveBeenCalled();
    expect(readOwnMuseum).not.toHaveBeenCalled();
    const move = within(document.querySelector('.article-reader-decisions')).getByRole('button', { name: /Move A source/ });
    expect(move).toHaveTextContent('Move');
    fireEvent.click(move);
    expect(screen.getAllByRole('menuitem').map(o => o.textContent)).toEqual(['Up next', 'Reading now', 'Inbox']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Up next' }));
    await waitFor(() => expect(onTogglePlacement).toHaveBeenCalledWith('a1', 'later'));
    await openArticleActions();
    expect(listReturnQueue).toHaveBeenCalledWith({ filter: 'all', itemType: 'article', itemId: 'a1' });
    expect(readOwnMuseum).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Set a morning' })).toBeVisible();
  });

  it('keeps the vow outside the switch, because a vow is not a position', async () => {
    await render(
      <ArticleReader
        article={{ _id: 'a1', title: 'A source', content: '<p>Text.</p>' }}
        highlights={[]}
        onToggleEvergreen={jest.fn()}
        onTogglePlacement={jest.fn()}
      />
    );

    await openArticleActions();
    const keep = within(document.querySelector('.article-reader-decisions')).getByRole('button', { name: 'Keep for good' });
    expect(keep.closest('.reading-move')).toBeNull();
  });

  it('closes a piece at its end in one line, and writes what was chosen into the record', async () => {
    const onToggleEvergreen = jest.fn().mockResolvedValue({ evergreen: true });
    const onTogglePlacement = jest.fn().mockResolvedValue({ placement: 'inbox' });
    await render(
      <MemoryRouter>
        <ArticleReader
          article={{ _id: 'a1', title: 'A source', content: '<p>Text.</p>' }}
          highlights={[]}
          onToggleEvergreen={onToggleEvergreen}
          onTogglePlacement={onTogglePlacement}
        />
      </MemoryRouter>
    );
    const done = document.querySelector('.article-done');
    expect(done).not.toHaveClass('is-settled');
    expect(screen.queryByRole('list', { name: 'Where this piece went' })).toBeNull();

    fireEvent.click(within(done).getByRole('button', { name: 'Keep for good' }));
    await waitFor(() => expect(onToggleEvergreen).toHaveBeenCalledWith('a1', true));
    await waitFor(() => expect(done).toHaveClass('is-settled'));
    expect(within(screen.getByRole('list', { name: 'Where this piece went' })).getByText(/^Kept for good on /)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(within(done).getByRole('button', { name: /Move A source/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Inbox' }));
    await waitFor(() => expect(onTogglePlacement).toHaveBeenCalledWith('a1', 'inbox'));
  });

  it('focuses the new title on Read next when there is no paragraph to resume', async () => {
    const location = jest.spyOn(Router, 'useLocation').mockReturnValue({ search: '?articleId=a2', state: { resumeReading: true, readingTrail: ['a1'] } });
    const essay = (id, title) => <ArticleReader article={{ _id: id, title, content: '<p>Opening line.</p>' }} highlights={[]} initialPlace={null} />;
    const { rerender } = await render(essay('a1', 'First essay'));
    expect(screen.getByRole('heading', { name: 'First essay' })).not.toHaveFocus();
    await rerender(essay('a2', 'Second essay'));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Second essay' })).toHaveFocus());
    location.mockRestore();
  });

  it.each(['later', 'setAside', 'reading'])('only files %s explicitly and restores the lane and note', async placement => {
    const observers = [];
    const original = window.IntersectionObserver;
    window.IntersectionObserver = class {
      constructor(callback) { this.callback = callback; observers.push(this); }
      observe() {}
      disconnect() { this.gone = true; }
    };
    const save = jest.fn(async (_id, next, reason) => ({
      placement: next, previousReason: 'Sam sent this', placementReason: reason || ''
    }));
    try {
      const page = <MemoryRouter><ArticleReader
        article={{ _id: 'a1', title: 'A source', content: '<p>Text.</p>', placement, placementReason: 'Sam sent this' }}
        highlights={[]} onToggleEvergreen={jest.fn()} onTogglePlacement={save}
      /></MemoryRouter>;
      const view = await render(page);
      fireEvent.keyDown(document, { key: 'End' });
      fireEvent.scroll(window);
      await act(async () => {
        for (const { callback } of observers) {
          callback([{ isIntersecting: false }]);
          callback([{ isIntersecting: true }]);
        }
      });
      expect(save).not.toHaveBeenCalled();
      expect(screen.getByText('Sam sent this')).toBeVisible();
      view.unmount();
      observers.length = 0;
      await render(page);
      await act(async () => observers.forEach(o => o.callback([{ isIntersecting: true }])));
      expect(save).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Mark as read' }));
      const undo = await screen.findByRole('button', { name: 'Put it back' });
      expect(save).toHaveBeenCalledWith('a1', 'stream');
      expect(screen.queryByText('Sam sent this')).toBeNull();
      fireEvent.click(undo);
      await screen.findByRole('button', { name: 'Mark as read' });
      expect(save).toHaveBeenLastCalledWith('a1', placement, 'Sam sent this');
      expect(screen.getByText('Sam sent this')).toBeVisible();
    } finally {
      window.IntersectionObserver = original;
    }
  });

  it('keeps the note on a failed filing and ignores double clicks', async () => {
    let reject;
    const save = jest.fn(() => new Promise((_, fail) => { reject = fail; }));
    await render(<MemoryRouter><ArticleReader article={{ _id: 'a1', title: 'Slow', content: '<p>Text.</p>',
      placement: 'later', placementReason: 'Tomorrow' }} highlights={[]} onToggleEvergreen={jest.fn()} onTogglePlacement={save} /></MemoryRouter>);
    const button = screen.getByRole('button', { name: 'Mark as read' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await act(async () => reject(new Error('offline')));
    expect(screen.getByText('Tomorrow')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Mark as read' })).toBeEnabled();
    expect(screen.getByText(/couldn.t save/i)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Put it back' })).toBeNull();
  });

  it('moves a legacy set-aside article into Reading now from the reading bar', async () => {
    const onTogglePlacement = jest.fn().mockResolvedValue({ placement: 'stream' });
    await render(
      <ArticleReader
        article={{ _id: 'a1', title: 'A source', content: '<p>Text.</p>', placement: 'setAside' }}
        highlights={[]}
        onTogglePlacement={onTogglePlacement}
      />
    );

    const rail = screen.getByTestId('reading-rail');
    fireEvent.click(within(rail).getByRole('button', { name: /Move A source/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reading now' }));
    await waitFor(() => expect(onTogglePlacement).toHaveBeenCalledWith('a1', 'reading'));
  });

  it('grows a clock cap only once something is parked', async () => {
    const { rerender } = await render(
      <ArticleReader
        article={{ _id: 'a1', title: 'A source', content: '<p>Text.</p>' }}
        highlights={[]}
        onTogglePlacement={jest.fn()}
      />
    );
    await openArticleActions();
    expect(document.querySelector('.placement-switch__cap')).toBeNull();

    await rerender(
      <ArticleReader
        article={{ _id: 'a1', title: 'A source', content: '<p>Text.</p>', placement: 'later' }}
        highlights={[]}
        onTogglePlacement={jest.fn()}
      />
    );
    expect(document.querySelector('.placement-switch__cap')).not.toBeNull();
  });
});

describe('the folio line', () => {
  const relatedClaim = (extras = {}) => ({
    _id: extras._id || 'wiki-compute',
    title: extras.title || 'Compute',
    updatedAt: extras.updatedAt || '2026-08-01T00:00:00.000Z',
    evergreen: Boolean(extras.evergreen),
    sourceRefs: extras.sourceRefs || [{
      _id: 'src-1',
      type: 'article',
      objectId: 'article-1'
    }],
    judgment: {
      currentJudgment: extras.currentJudgment || 'Compute stays scarce.',
      why: extras.why || []
    }
  });

  beforeEach(() => {
    jest.clearAllMocks();
    window.sessionStorage.clear();
    resetFirstPaint();
    listWikiPages.mockResolvedValue([]);
    usePrefersReducedMotion.mockReturnValue(false);
    useFinePointer.mockReturnValue(true);
    useTextSelection.mockReturnValue({
      selectionState: { isOpen: false, text: '', rect: null, anchor: null },
      clearSelection: jest.fn()
    });
  });

  const renderReader = (props = {}) => render(
    <ArticleReader
      article={{
        _id: 'article-1',
        title: 'On compute',
        content: '<p>Capacity still lags demand.</p>'
      }}
      highlights={[]}
      {...props}
    />
  );

  it('shows the held sentence and opens that claim', async () => {
    listWikiPages.mockResolvedValue([relatedClaim({
      title: 'NVIDIA',
      currentJudgment: 'Demand still outruns deliverable capacity.'
    })]);
    await renderReader();

    const folio = await screen.findByTestId('article-folio');
    expect(folio).toHaveTextContent('Demand still outruns deliverable capacity.');
    expect(folio).toHaveAttribute('href', '/judgment/wiki-compute');
    expect(folio).toHaveClass('article-folio');
  });

  it('is absent on an unrelated source, with no empty state', async () => {
    listWikiPages.mockResolvedValue([relatedClaim({
      sourceRefs: [{ _id: 'src-9', type: 'article', objectId: 'article-9' }]
    })]);
    await renderReader();

    await waitFor(() => expect(listWikiPages).toHaveBeenCalledWith({ limit: 500, summary: 1 }));
    expect(screen.queryByTestId('article-folio')).not.toBeInTheDocument();
    expect(screen.queryByText(/what you hold/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/no claim/i)).not.toBeInTheDocument();
  });

  it('stays the opinion sentence when the case is unnamed', async () => {
    const sentence = 'A written process improves judgment.';
    listWikiPages.mockResolvedValue([relatedClaim({
      title: sentence,
      currentJudgment: sentence
    })]);
    await renderReader();

    expect(await screen.findByTestId('article-folio')).toHaveTextContent(sentence);
  });

  it('prefers the claim named on the URL when several cite the source', async () => {
    listWikiPages.mockResolvedValue([
      relatedClaim({
        _id: 'newer',
        currentJudgment: 'The newer claim.',
        updatedAt: '2026-08-20T00:00:00.000Z'
      }),
      relatedClaim({
        _id: 'older',
        currentJudgment: 'The older claim.',
        updatedAt: '2026-01-01T00:00:00.000Z'
      })
    ]);
    await renderReader({ preferredClaimId: 'older' });

    const folio = await screen.findByTestId('article-folio');
    expect(folio).toHaveTextContent('The older claim.');
    expect(folio).toHaveAttribute('href', '/judgment/older');
    expect(screen.queryByText('The newer claim.')).not.toBeInTheDocument();
  });

  it('arrives with opacity only when motion is reduced', async () => {
    usePrefersReducedMotion.mockReturnValue(true);
    listWikiPages.mockResolvedValue([relatedClaim()]);
    await renderReader();

    const folio = await screen.findByTestId('article-folio');
    expect(folio).toHaveClass('is-arriving');
    expect(folio).toHaveClass('is-reduced');
  });

  it('can take the claim from a graph connection when the ledger is silent', async () => {
    listWikiPages.mockResolvedValue([relatedClaim({
      _id: 'wiki-graph',
      currentJudgment: 'Rates still matter.',
      sourceRefs: []
    })]);
    await renderReader({
      graphConnections: {
        outgoing: [{ toType: 'wiki_page', toId: 'wiki-graph' }],
        incoming: []
      }
    });

    const folio = await screen.findByTestId('article-folio');
    expect(folio).toHaveTextContent('Rates still matter.');
    expect(folio).toHaveAttribute('href', '/judgment/wiki-graph');
  });
});

describe('the masthead and the record under the piece', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getArticleReadingState.mockResolvedValue(null);
    useTextSelection.mockReturnValue({ selectionState: { isOpen: false, text: '', rect: null, anchor: null }, clearSelection: jest.fn() });
    jest.spyOn(Router, 'useLocation').mockImplementation(() => ({ pathname: '/library', search: '?articleId=a1', hash: '' }));
  });

  it('dates the masthead by publication, never by the day it was saved', async () => {
    listWikiPages.mockResolvedValue([]);
    const { rerender } = await render(
      <MemoryRouter>
        <ArticleReader article={{ _id: 'a1', title: 'A source', content: '<p>Text.</p>', publicationDate: '2026-09-28', createdAt: '2026-10-10T12:00:00Z' }} highlights={[]} />
      </MemoryRouter>
    );
    const meta = document.querySelector('.article-reader-meta');
    expect(meta).toHaveTextContent('Sep 28, 2026');
    expect(meta).not.toHaveTextContent('Oct 10');
    await rerender(
      <MemoryRouter>
        <ArticleReader article={{ _id: 'a1', title: 'A source', content: '<p>Text.</p>', createdAt: '2026-10-10T12:00:00Z' }} highlights={[]} />
      </MemoryRouter>
    );
    expect(document.querySelector('.article-reader-meta')).not.toHaveTextContent('Oct 10');
  });

  it('says where the passages went, under the record, each a link', async () => {
    listWikiPages.mockResolvedValue([
      {
        _id: 'view-1',
        title: 'Costco',
        sourceRefs: [{ _id: 'ref-2', type: 'highlight', objectId: 'h2' }],
        judgment: {
          currentJudgment: 'The fee makes Costco recession-proof.',
          why: [
            { reasonId: 'w1', text: 'Fee', acceptedFrom: 'highlight:a1:h1' },
            { reasonId: 'w2', text: 'Renewals', sourceRefIds: ['ref-2'] }
          ]
        }
      },
      { _id: 'page-1', title: 'membership models', sourceRefs: [{ _id: 'ref-3', type: 'highlight', objectId: 'h3' }] }
    ]);
    await render(
      <MemoryRouter>
        <ArticleReader
          article={{ _id: 'a1', title: 'A source', content: '<p>The fee. Renewals. Markup.</p>' }}
          highlights={[{ _id: 'h1', text: 'The fee' }, { _id: 'h2', text: 'Renewals' }, { _id: 'h3', text: 'Markup' }]}
        />
      </MemoryRouter>
    );
    const record = await screen.findByRole('list', { name: 'Where this piece went' });
    expect(record).toHaveTextContent('Two passages from this piece sit under your view on Costco.');
    expect(record).toHaveTextContent('One passage is cited on your page about membership models.');
    expect(within(record).getByRole('link', { name: 'Costco' })).toHaveAttribute('href', '/judgment/view-1');
    expect(within(record).getByRole('link', { name: 'membership models' })).toHaveAttribute('href', '/wiki/workspace?page=page-1');
    // The view's filed passages are said once, in the sentence, not again as doors.
    expect(screen.queryAllByTestId('passage-door')).toHaveLength(0);
  });

  it('says once, under the source record, when this piece pushes against a view you hold', async () => {
    listWikiPages.mockResolvedValue([]);
    getPushesAgainst.mockResolvedValue({
      pageId: 'view-1',
      view: 'Costco’s membership model makes it recession-resistant.',
      proposal: { id: 'judgment-change-proposal:view-1:r1', provenance: { stance: 'challenge' } }
    });
    await render(
      <MemoryRouter>
        <ArticleReader article={{ _id: 'a1', title: 'A source', content: '<p>Members cancel.</p>' }} highlights={[]} />
      </MemoryRouter>
    );
    const record = await screen.findByRole('list', { name: 'Where this piece went' });
    expect(getPushesAgainst).toHaveBeenCalledWith('a1');
    expect(record).toHaveTextContent('This pushes against your view that Costco’s membership model makes it recession-resistant.');
    fireEvent.click(within(record).getByRole('button', { name: 'Add as “against”' }));
    expect(fileReadingProposal).toHaveBeenCalledWith({ pageId: 'view-1', proposalId: 'judgment-change-proposal:view-1:r1', field: 'against' });
    expect(await within(record).findByText(/Added against/)).toBeInTheDocument();
  });
});
