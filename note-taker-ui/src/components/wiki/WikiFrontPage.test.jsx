import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as router from 'react-router-dom';
import { readKept } from '../../api/home';
import WikiFrontPage from './WikiFrontPage';
import { AGENT_DISPLAY_NAME } from '../../constants/agentIdentity';
import * as api from '../../api/wiki';
import { fileReadingProposal, getDueView, getPushesAgainst } from '../../api/judgmentResolution';
import { getReadingContinuation } from '../../api/readingRoom';

const { listWikiPages } = api;

jest.mock('../../api/home', () => ({ readKept: jest.fn() }));
jest.mock('../../api/readingRoom', () => ({
  getReadingContinuation: jest.fn()
}));

jest.mock('../../api/wiki', () => ({
  listWikiPages: jest.fn(),
  listWikiChanges: jest.fn(),
  createKeptPage: jest.fn()
}));

jest.mock('../../api/judgmentResolution', () => ({
  fileReadingProposal: jest.fn(),
  getDueView: jest.fn(),
  getPushesAgainst: jest.fn()
}));

jest.mock('./WikiCreationComposer', () => () => (
  <section aria-label="Create a wiki">
    <button type="button">Wiki</button>
    <button type="button">Repo wiki</button>
    <button type="button">Investment dossier</button>
    <textarea aria-label="What the page is about" />
  </section>
));

jest.mock('../../utils/wikiFeatureFlags', () => ({
  wikiPagePath: (pageId) => `/wiki/workspace?page=${pageId}`,
  wikiReadPath: (pageId, suffix = '') => `/wiki/read/${pageId}${suffix ? `?${String(suffix).replace(/^[?&]/, '')}` : ''}`
}));

const pages = [
  {
    _id: 'wiki-first-principles',
    title: 'First Principles Thinking',
    pageType: 'topic',
    summary: 'A problem-solving approach that strips a question down to its most basic, self-evident truths and rebuilds solutions from that foundation.',
    plainText: 'A useful strategy connects an intention to a pattern of choices.',
    sourceRefs: [{ _id: 's1' }, { _id: 's2' }],
    claims: [{ _id: 'c1' }, { _id: 'c2' }, { _id: 'c3' }],
    updatedAt: '2026-06-10T12:00:00.000Z'
  },
  {
    _id: 'wiki-opportunity-cost',
    title: 'Opportunity Cost',
    pageType: 'topic',
    summary: 'Opportunity cost measures the benefit foregone by choosing one alternative over the next-best option.',
    plainText: 'Naming what will not be pursued makes a choice inspectable.',
    sourceRefs: [{ _id: 's3' }],
    claims: [{ _id: 'c4' }],
    updatedAt: '2026-06-09T12:00:00.000Z'
  },
  {
    _id: 'wiki-margin-of-safety',
    title: 'Margin of Safety',
    pageType: 'topic',
    summary: 'Buying assets at a discount to conservative intrinsic value.',
    sourceRefs: [],
    claims: [{ _id: 'c5' }],
    updatedAt: '2026-06-08T12:00:00.000Z'
  }
];

describe('WikiFrontPage collection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    jest.spyOn(router, 'useNavigate').mockReturnValue(jest.fn());
    listWikiPages.mockResolvedValue(pages);
    readKept.mockResolvedValue([]);
    getReadingContinuation.mockResolvedValue(null);
    api.listWikiChanges.mockResolvedValue({ pageCount: 0, changes: [] });
    getPushesAgainst.mockResolvedValue(null);
    getDueView.mockResolvedValue(null);
  });

  afterEach(() => jest.restoreAllMocks());

  it('offers one private reading place and remembers its dismissal without hiding the Wiki', async () => {
    localStorage.setItem('token', `test.${btoa(JSON.stringify({ id: 'reader' }))}.test`);
    getReadingContinuation.mockResolvedValue({
      articleId: 'article-1', title: 'A long article', ratio: 0.52, visitedAt: '2026-11-19T12:00:00Z'
    });

    const first = render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    const resume = await screen.findByRole('link', { name: 'Resume at passage' });
    expect(resume).toHaveAttribute('href', '/library?articleId=article-1');
    expect(screen.getByText('about halfway', { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('link', { name: 'Resume at passage' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: pages[0].title })).toHaveFocus();
    first.unmount();

    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    expect(await screen.findByRole('link', { name: 'Opportunity Cost' })).toBeInTheDocument();
    await waitFor(() => expect(getReadingContinuation).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('link', { name: 'Resume at passage' })).not.toBeInTheDocument();
  });

  it('prints a quiet collection: search plus one list, without the paper', async () => {
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);

    expect(await screen.findByRole('heading', { level: 1, name: 'Wiki' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search current Wiki pages' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'First Principles Thinking' }))
      .toHaveAttribute('href', '/wiki/read/wiki-first-principles');
    expect(screen.queryByRole('table', { name: 'Living Wiki pages' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Current Wiki briefing')).not.toBeInTheDocument();
    expect(screen.queryByText('Continue')).not.toBeInTheDocument();
    expect(screen.queryByText('Your Wiki ·')).not.toBeInTheDocument();
    expect(document.querySelector('.paper-open__masthead')).not.toBeInTheDocument();
    expect(document.querySelector('.paper-desk')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Full workspace' }))
      .toHaveAttribute('href', '/wiki/workspace?view=list');
    expect(screen.getByRole('link', { name: 'Map' }))
      .toHaveAttribute('href', '/wiki/workspace?view=graph');
  });

  it('uses compact navigation beside the list instead of a catalog shelf', async () => {
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);

    expect(await screen.findByRole('heading', { level: 1, name: 'Wiki' })).toBeInTheDocument();
    expect(document.querySelector('.room-shelf')).not.toBeInTheDocument();
    expect(screen.queryByText('Browse wikis')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Wiki views')).not.toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Wiki navigation' });
    expect(nav).toHaveClass('wiki-collection__nav');
    expect(within(nav).getByRole('button', { name: 'All pages' })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: 'Proposed changes' })).toBeInTheDocument();
    expect(within(nav).queryByText('Types')).not.toBeInTheDocument();
    expect(within(nav).queryByRole('button', { name: 'General wikis' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'First Principles Thinking' }).closest('.wiki-collection__stage'))
      .not.toBeNull();
    expect(screen.getByRole('button', { name: 'Ask' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ New page' })).toBeInTheDocument();
  });

  it('opens the composer under the header, ready to type in', async () => {
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    const newPage = await screen.findByRole('button', { name: '+ New page' });
    fireEvent.click(newPage);
    const composer = screen.getByRole('region', { name: 'Build a wiki page' });
    expect(newPage).toHaveAttribute('aria-expanded', 'true');
    expect(composer.compareDocumentPosition(screen.getByLabelText('Search current Wiki pages')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.activeElement).toBe(within(composer).getByRole('textbox'));
    fireEvent.click(newPage);
    expect(screen.queryByRole('region', { name: 'Build a wiki page' })).not.toBeInTheDocument();
  });

  it('opens on what changed since you last looked, one sentence a page', async () => {
    api.listWikiChanges.mockResolvedValue({
      pageCount: 3,
      changes: [
        { pageId: 'wiki-opportunity-cost', title: 'Opportunity Cost', at: '2026-06-09T12:00:00.000Z', by: 'partner', sentence: 'Added a section on Sunk costs, citing Ben Carlson.', changeSource: { title: 'Ben Carlson' } },
        { pageId: 'not-in-the-list', title: 'Held view', sentence: 'Hidden.', by: 'you' }
      ]
    });
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    const since = await screen.findByRole('region', { name: 'This week' });
    expect(within(since).getByText('Added a section on Sunk costs, citing Ben Carlson.')).toBeInTheDocument();
    expect(within(since).getByText('when you saved Ben Carlson')).toBeInTheDocument();
    expect(within(since).queryByText('Held view')).not.toBeInTheDocument();
  });

  it('lists a page told above as what moved only once', async () => {
    api.listWikiChanges.mockResolvedValue({
      pageCount: 3,
      changes: [{ pageId: 'wiki-opportunity-cost', title: 'Opportunity Cost', by: 'partner', sentence: 'Started the page from 2 sources.' }]
    });
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    await screen.findByRole('region', { name: 'This week' });
    expect(screen.getAllByRole('link', { name: 'Opportunity Cost' })).toHaveLength(1);
    expect(screen.getByText('2 more pages')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'First Principles Thinking' })).toBeInTheDocument();
  });

  it('opens on a piece you saved that pushes against a view you hold, and files it there', async () => {
    const QUOTE = 'Executive membership upgrades slowed sharply during the last downturn.';
    getPushesAgainst.mockResolvedValue({
      pageId: 'view-1',
      view: 'Costco can ride out a recession.',
      proposal: { id: 'p1', sourceLabel: 'When Bulk Stops Making Sense', provenance: { after: QUOTE, articleId: 'a9', author: 'Ben Carlson' } }
    });
    fileReadingProposal.mockResolvedValue({});
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    const line = await screen.findByRole('region', { name: 'Your reading argues with you' });
    expect(getPushesAgainst).toHaveBeenCalledWith();
    expect(line).toHaveTextContent('Ben Carlson pushes against your view that Costco can ride out a recession:');
    expect(within(line).getByText(QUOTE)).toBeInTheDocument();
    expect(within(line).getByRole('link', { name: 'Costco can ride out a recession' })).toHaveAttribute('href', '/judgment/view-1');
    fireEvent.click(within(line).getByRole('button', { name: 'Add as “against”' }));
    await waitFor(() => expect(fileReadingProposal).toHaveBeenCalledWith({ pageId: 'view-1', proposalId: 'p1', field: 'against' }));
    expect(await within(line).findByRole('status')).toHaveTextContent('Added against your view that Costco can ride out a recession.');
  });

  it('brings back a view on the day it comes due, one step from its verdict', async () => {
    getDueView.mockResolvedValue({
      pageId: 'view-2',
      view: 'Remote teams ship slower.',
      test: 'Our cycle time is still worse in a year.',
      by: '2026-10-20T12:00:00.000Z'
    });
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    const line = await screen.findByRole('region', { name: 'A view has come due' });
    expect(line).toHaveTextContent(/^You said you would know by Oct 20 whether Remote teams ship slower\./);
    expect(within(line).getByText('Our cycle time is still worse in a year.')).toBeInTheDocument();
    expect(within(line).getByRole('link', { name: 'Did it hold up?' })).toHaveAttribute('href', '/judgment/view-2');
    fireEvent.click(within(line).getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('region', { name: 'A view has come due' })).not.toBeInTheDocument();
  });

  it('is silent where you land when nothing argues with you and nothing is due', async () => {
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    await screen.findByRole('heading', { level: 1, name: 'Wiki' });
    expect(screen.queryByRole('region', { name: 'Your reading argues with you' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'A view has come due' })).not.toBeInTheDocument();
  });

  it('says so in one line when nothing moved', async () => {
    api.listWikiChanges.mockResolvedValue({ pageCount: 3, changes: [] });
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    expect(await screen.findByText('Nothing has changed this week. 3 pages, all current.')).toBeInTheDocument();
  });

  it('leads with pages made from kept threads, and offers a kept thread that has none, in pencil', async () => {
    listWikiPages.mockResolvedValue([...pages, { _id: 'wiki-thread', title: 'Retaliate once, then forgive', createdFrom: { label: 'thread:t1' }, updatedAt: '2026-11-20T12:00:00.000Z' }]);
    readKept.mockResolvedValue([
      { kind: 'thread', threadId: 't1', title: 'A thread through Meditations and Vegetius', marks: 3 },
      { kind: 'thread', threadId: 't2', title: 'A thread through Zero to One and CS183', marks: 4 }
    ]);
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    const made = await screen.findByRole('region', { name: 'Made from kept threads' });
    expect(within(made).getByRole('link', { name: 'Retaliate once, then forgive' })).toHaveAttribute('href', expect.stringContaining('wiki-thread'));
    expect(await within(made).findByRole('link', { name: 'A thread through Zero to One and CS183' })).toHaveAttribute('href', '/threads/t2');
    expect(within(made).queryByText('A thread through Meditations and Vegetius')).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Retaliate once, then forgive' })).toHaveLength(1);
  });

  it('offers a page, in pencil, when enough kept passages share a subject, and makes it from them', async () => {
    const navigate = jest.fn();
    jest.spyOn(router, 'useNavigate').mockReturnValue(navigate);
    const pricing = ['Pricing power is the single most important decision.', 'Raise prices and see who leaves: that is pricing power.', 'Their pricing held through the downturn.', 'Pricing is a promise about value.', 'Nobody priced the fleet like insurance, so pricing drifted.'];
    readKept.mockResolvedValue(pricing.map((text, n) => ({ kind: 'mark', articleId: `a${n % 2}`, highlightId: `h${n}`, title: n % 2 ? "Poor Charlie's Almanack" : 'Seven Powers', text })));
    api.createKeptPage.mockResolvedValue({ _id: 'wiki-pricing' });
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    const made = await screen.findByRole('region', { name: 'Made from kept threads' });
    expect(within(made).getByText('Your kept “pricing” passages, 5 of them. Make it a page?')).toBeInTheDocument();
    fireEvent.click(within(made).getByRole('button', { name: 'Could be a page: Pricing' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith(expect.stringContaining('wiki-pricing')));
    const payload = api.createKeptPage.mock.calls[0][0];
    expect([payload.title, payload.createdFrom.label, payload.initialSourceRefs.length]).toEqual(['Pricing', 'kept-subject:pricing', 5]);
  });

  it('bylines rows instead of naming their type', async () => {
    listWikiPages.mockResolvedValue([{ ...pages[0], aiState: { lastDraftedAt: '2026-06-10T12:00:00.000Z' } }, pages[1]]);
    const { unmount } = render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    expect(await screen.findByText('written by you')).toBeInTheDocument();
    expect(screen.queryByText(`kept by ${AGENT_DISPLAY_NAME}`)).not.toBeInTheDocument();
    unmount();
    // What Noeis drafted on its own has its own shelf, so your pages lead.
    jest.spyOn(router, 'useLocation').mockReturnValue({ pathname: '/wiki', search: '?view=papers' });
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    expect(await screen.findByText(`kept by ${AGENT_DISPLAY_NAME}`)).toBeInTheDocument();
    expect(screen.queryByText('written by you')).not.toBeInTheDocument();
    expect(screen.queryByText('General wikis')).not.toBeInTheDocument();
  });

  it('says where a page you took came from instead of claiming you wrote it', async () => {
    listWikiPages.mockResolvedValueOnce([{ ...pages[0], adoptedFrom: { adoptedAt: '2026-10-11T12:00:00.000Z', originTitle: 'The NVIDIA dossier' } }, pages[1]]);
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    expect(await screen.findByText('taken from The NVIDIA dossier')).toBeInTheDocument();
  });

  it('opens accepted pages without waiting for a Daily Loop briefing', async () => {
    let resolvePages;
    listWikiPages.mockReturnValueOnce(new Promise((resolve) => { resolvePages = resolve; }));
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    expect(screen.getByText(/Opening your pages/i)).toBeInTheDocument();
    resolvePages(pages);
    expect(await screen.findByRole('link', { name: 'First Principles Thinking' })).toBeInTheDocument();
  });

  it('keeps the last Wiki visible while refreshing and never writes across accounts', async () => {
    const signIn = id => localStorage.setItem('token', 'test.' + btoa(JSON.stringify({ id })) + '.test');
    signIn('first');
    const first = render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    await screen.findByRole('link', { name: pages[0].title });
    first.unmount();
    let reply;
    listWikiPages.mockReturnValueOnce(new Promise(resolve => { reply = resolve; }));
    const again = render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    expect(screen.getByRole('link', { name: pages[0].title })).toBeVisible();
    signIn('second');
    await act(async () => reply(pages));
    again.unmount();
    listWikiPages.mockReturnValueOnce(new Promise(() => {}));
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    expect(screen.getByText(/Opening your pages/i)).toBeInTheDocument();
    expect(screen.queryByText(pages[0].title)).toBeNull();
  });

  it('prints only the grounded canonical page for a duplicated title', async () => {
    listWikiPages.mockResolvedValueOnce([
      {
        _id: 'wiki-bare',
        title: 'Opportunity Cost',
        pageType: 'topic',
        summary: 'A second draft that never got sources.',
        sourceRefs: [],
        claims: [],
        updatedAt: '2026-06-20T12:00:00.000Z'
      },
      pages[1],
      pages[2]
    ]);
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    const list = await screen.findByRole('link', { name: 'Opportunity Cost' });
    expect(list).toHaveAttribute('href', '/wiki/read/wiki-opportunity-cost');
    expect(screen.getAllByRole('link', { name: 'Opportunity Cost' })).toHaveLength(1);
  });

  it('keeps generated QA pages out of the collection even if the API returns them', async () => {
    listWikiPages.mockResolvedValueOnce([
      pages[0],
      {
        _id: 'qa-generated',
        title: 'QA public wiki 1750000000000',
        pageType: 'topic',
        summary: 'Generated fixture.',
        updatedAt: '2026-06-11T12:00:00.000Z'
      }
    ]);
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    expect(await screen.findByRole('link', { name: 'First Principles Thinking' })).toBeInTheDocument();
    expect(screen.queryByText(/QA public wiki/)).not.toBeInTheDocument();
  });

  it('groups general wikis, repository wikis, and investment dossiers without presenting proposals as accepted knowledge', async () => {
    listWikiPages.mockResolvedValueOnce([
      pages[0],
      {
        _id: 'wiki-repo',
        title: 'Atlas repository',
        pageType: 'repo',
        repoKey: 'org/atlas',
        summary: 'Entry points for the repository.',
        updatedAt: '2026-06-08T12:00:00.000Z'
      },
      {
        _id: 'wiki-dossier',
        title: 'Aster Works',
        pageType: 'topic',
        investmentDossier: { version: 1 },
        summary: 'A company case.',
        updatedAt: '2026-06-07T12:00:00.000Z',
        aiState: { candidateStatus: 'awaiting_maintenance_acceptance', lastCandidateSummary: 'UNIQUE_CANDIDATE_PHRASE' }
      }
    ]);
    jest.spyOn(router, 'useLocation').mockReturnValue({ pathname: '/wiki', search: '?view=all' });
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    expect(await screen.findByRole('link', { name: 'Atlas repository' })).toBeInTheDocument();
    expect(screen.getAllByText('Repository wikis').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Investment dossiers').length).toBeGreaterThan(0);
    expect(screen.getByText('Proposed change')).toBeInTheDocument();
    expect(screen.queryByText(/Accepted/i)).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search current Wiki pages' }), {
      target: { value: 'UNIQUE_CANDIDATE_PHRASE' }
    });
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'No pages match.' })).toBeInTheDocument();
    });
  });

  it('opens the dedicated investment dossier collection from its stable URL', async () => {
    listWikiPages.mockResolvedValueOnce([
      pages[0],
      {
        _id: 'wiki-dossier',
        title: 'Aster Works',
        investmentDossier: { version: 1 },
        summary: 'A company case.',
        updatedAt: '2026-06-07T12:00:00.000Z'
      }
    ]);
    render(
      <router.MemoryRouter initialEntries={['/wiki/dossiers']}>
        <WikiFrontPage initialKind="investment" />
      </router.MemoryRouter>
    );
    expect(await screen.findByRole('link', { name: 'Aster Works' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'First Principles Thinking' })).not.toBeInTheDocument();
  });

  it('keeps the fallback empty composer after onboarding has been completed', async () => {
    localStorage.setItem('noeis.wikiOnboardingComplete', 'true');
    listWikiPages.mockResolvedValueOnce([]);
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    expect(await screen.findByRole('heading', { level: 1, name: 'Wiki' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Create a wiki' })).toBeInTheDocument();
  });

  it('does not redirect returning users whose pages are hidden from the front page', async () => {
    listWikiPages.mockResolvedValueOnce([{
      ...pages[0],
      hiddenFromHome: true
    }]);
    render(<router.MemoryRouter><WikiFrontPage /></router.MemoryRouter>);
    expect(await screen.findByRole('heading', { level: 1, name: 'Wiki' })).toBeInTheDocument();
    expect(screen.queryByText(/Opening the first-page flow/)).not.toBeInTheDocument();
  });
});
