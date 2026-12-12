import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import * as router from 'react-router-dom';
import WikiPageReadView, { grownFrom } from './WikiPageReadView';
import { SystemStatusProvider } from '../../system/SystemStatusContext';
import {
  approveWeekendReadingsRevision,
  archiveWikiPage,
  createWikiPage,
  getWikiBacklinks,
  getWikiPage,
  getWikiRepoComparison,
  getWeekendReadingsStatus,
  listWikiContradictions,
  listWikiRevisions,
  listWikiPages,
  maintainWikiPage,
  publishWeekendReadingsRevision,
  requestWeekendReadingsReview,
  streamMaintainWikiPage,
  trackCompanyDossierInJudgment,
  updateWikiPage,
  acceptOpenedSentenceWording,
  getWikiFirstHeadCandidate,
  reviewWikiFirstHeadCandidate
} from '../../api/wiki';
import { getConnectionsForItem } from '../../api/connections';
import { recordClaimCheckIn, recordWikiPageVisit } from '../../api/dailyLoop';
import authoredExplorations from '../../api/authoredExplorations';
import api from '../../api';
import { buildArticlePassageHref } from '../../utils/sourceRoutes';
import { readKept } from '../../utils/readerState';

const mockUseNoeisSurface = jest.fn();

/* Share sits behind the page's three actions: Edit · History · Share. */
const openShare = () => {
  const actions = screen.getByRole('navigation', { name: 'Page actions' });
  fireEvent.click(within(actions).getByRole('button', { name: 'Share' }));
  return screen.getByRole('region', { name: 'Share this wiki page' });
};

jest.mock('../../api/wiki', () => ({
  approveWeekendReadingsRevision: jest.fn(),
  archiveWikiPage: jest.fn(),
  armGitHubRepoWatch: jest.fn(),
  createWikiPage: jest.fn(),
  getWikiBacklinks: jest.fn(),
  getWikiPage: jest.fn(),
  getWikiRepoComparison: jest.fn(),
  getWeekendReadingsStatus: jest.fn(),
  listWikiContradictions: jest.fn(),
  listWikiRevisions: jest.fn(),
  listWikiPages: jest.fn(),
  maintainWikiPage: jest.fn(),
  publishWeekendReadingsRevision: jest.fn(),
  requestWeekendReadingsReview: jest.fn(),
  streamMaintainWikiPage: jest.fn(),
  trackCompanyDossierInJudgment: jest.fn(),
  updateWikiPage: jest.fn(),
  acceptOpenedSentenceWording: jest.fn(),
  getWikiFirstHeadCandidate: jest.fn(),
  reviewWikiFirstHeadCandidate: jest.fn()
}));

jest.mock('../../api', () => ({
  __esModule: true,
  default: {
    get: jest.fn()
  }
}));

jest.mock('../../api/connections', () => ({
  createConnection: jest.fn(),
  getConnectionsForItem: jest.fn(),
  searchConnectableItems: jest.fn().mockResolvedValue([])
}));

jest.mock('../../api/dailyLoop', () => ({
  recordClaimCheckIn: jest.fn(),
  recordWikiPageVisit: jest.fn()
}));

jest.mock('../../api/authoredExplorations', () => ({
  ...jest.requireActual('../../api/authoredExplorations'),
  __esModule: true,
  default: {
    load: jest.fn(),
    save: jest.fn(),
    keep: jest.fn(),
    discard: jest.fn()
  }
}));

jest.mock('./decisions/DecisionCreateForm', () => () => null);
jest.mock('./decisions/DecisionReviewPanel', () => () => null);
jest.mock('../../utils/wikiAnalytics', () => ({
  trackWikiQaPromoted: jest.fn(),
  trackWikiReadModePageView: jest.fn()
}));

jest.mock('../../surface/NoeisSurfaceContext', () => ({
  useNoeisSurface: descriptor => mockUseNoeisSurface(descriptor)
}));

const page = {
  _id: 'wiki-1',
  title: 'Enterprise AI Memory',
  pageType: 'overview',
  status: 'published',
  visibility: 'private',
  body: {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Core idea' }]
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Enterprise AI Memory depends on ' },
          {
            type: 'text',
            text: 'Compounding interest',
            marks: [{ type: 'wikiLink', attrs: { pageId: 'wiki-related', title: 'Compounding interest' } }]
          },
          { type: 'text', text: '.' }
        ]
      },
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Open questions' }]
      },
      {
        type: 'paragraph',
        content: [{
          type: 'text',
          text: 'Memory compounds with review.',
          marks: [{
            type: 'claim',
            attrs: {
              claimId: 'claim-1',
              support: 'supported',
              citationIndexes: [1],
              contradictionIndexes: []
            }
          }]
        }]
      }
    ]
  },
  sourceRefs: [
    { _id: 'source-1', title: 'Memory article', snippet: 'Source snippet' },
    { _id: 'source-2', title: 'Agent article', snippet: 'Agent source snippet' }
  ],
  claims: [
    { claimId: 'claim-1', text: 'Memory compounds with review.', support: 'supported' },
    { claimId: 'claim-2', text: 'Weak claim.', support: 'unsupported' },
    { claimId: 'claim-3', text: 'Conflicted claim.', support: 'conflicted' }
  ],
  citations: [],
  aiState: {
    draftStatus: 'ready',
    health: {
      newItems: [],
      unsupportedClaims: [],
      missingCitations: [],
      staleSections: [],
      contradictions: []
    }
  }
};

const emptyAnswer = () => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Answer pending.' }] }]
});

const buildSystemStatusControls = (overrides = {}) => ({
  setBackgroundWork: jest.fn(),
  setLatestReceipt: jest.fn(),
  setRecoverableFailure: jest.fn(),
  clearRecoverableFailure: jest.fn(),
  resetSystemStatus: jest.fn(),
  ...overrides
});

const renderReadView = (props = {}, { systemStatusControls = buildSystemStatusControls() } = {}) => render(
  <MemoryRouter>
    <SystemStatusProvider value={systemStatusControls}>
      <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} {...props} />
    </SystemStatusProvider>
  </MemoryRouter>
);

describe('WikiPageReadView', () => {
  const originalScrollIntoView = window.HTMLElement.prototype.scrollIntoView;
  const originalMatchMedia = window.matchMedia;

  const flushDeferredWikiReadWork = async () => {
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await act(async () => {});
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    getWikiPage.mockResolvedValue(page);
    getWikiRepoComparison.mockRejectedValue(new Error('not configured'));
    listWikiRevisions.mockResolvedValue([]);
    listWikiContradictions.mockResolvedValue([]);
    getWeekendReadingsStatus.mockResolvedValue({ approvalState: { code: 'private_draft', label: 'Private draft — not public' } });
    requestWeekendReadingsReview.mockResolvedValue({ approvalState: { code: 'review_requested', label: 'Review requested — still private' } });
    approveWeekendReadingsRevision.mockResolvedValue({ approvalState: { code: 'approved', label: 'Approved revision — not published' } });
    publishWeekendReadingsRevision.mockResolvedValue({
      approvalState: { code: 'published', label: 'Published — revision revision' },
      publicUrl: '/share/wiki/weekend-readings-2026-07-19'
    });
    getWikiBacklinks.mockResolvedValue({
      backlinks: [{
        pageId: 'wiki-backlink',
        title: 'Adjacent Memory',
        mentionCount: 1,
        snippet: 'Mentions Enterprise AI Memory.'
      }],
      scanned: 3
    });
    listWikiPages.mockResolvedValue([{ _id: 'wiki-related', title: 'Compounding interest' }]);
    getConnectionsForItem.mockResolvedValue({ outgoing: [], incoming: [] });
    recordWikiPageVisit.mockResolvedValue({ lastVisitedAt: '2026-07-19T12:00:00.000Z', visitCount: 1 });
    recordClaimCheckIn.mockResolvedValue({
      claim: { ...page.claims[0], checkInStatus: 'restored', restoredAt: '2026-07-19T12:05:00.000Z' }
    });
    authoredExplorations.load.mockResolvedValue({ userId: 'wiki-reader-user', explorations: [] });
    authoredExplorations.save.mockImplementation(async (pageId, claimId, payload) => ({
      pageId,
      claimId,
      userId: 'wiki-reader-user',
      revision: Number(payload.expectedRevision || 0) + 1,
      draft: payload.draft
    }));
    authoredExplorations.keep.mockResolvedValue({ exploration: null, artifact: null });
    authoredExplorations.discard.mockResolvedValue(undefined);
    maintainWikiPage.mockResolvedValue(page);
    getWikiFirstHeadCandidate.mockRejectedValue({ response: { status: 404 } });
    reviewWikiFirstHeadCandidate.mockResolvedValue({});
    createWikiPage.mockResolvedValue({ _id: 'wiki-new', title: 'Portfolio Concentration' });
    streamMaintainWikiPage.mockResolvedValue({ _id: 'wiki-new', title: 'Portfolio Concentration' });
    trackCompanyDossierInJudgment.mockResolvedValue({
      action: 'tracked',
      page: {
        ...page,
        investmentDossier: { version: 2 },
        judgment: { kind: 'thesis', currentJudgment: 'The owner thesis.' }
      },
      receipt: { title: 'Tracking COST in Judgment.', summary: 'The company case is ready.' }
    });
    updateWikiPage.mockResolvedValue({ ...page, visibility: 'shared' });
    window.HTMLElement.prototype.scrollIntoView = jest.fn();
    window.matchMedia = jest.fn().mockReturnValue({ matches: false });
    window.localStorage.clear();
    window.sessionStorage.clear();
    api.get.mockReset();
    api.get.mockRejectedValue(new Error('no article'));
  });

  it('keeps the accepted-revision decision workspace below an ordinary Wiki article', async () => {
    renderReadView();

    const label = await screen.findByText('Decisions & outcomes');
    const workspace = label.closest('details');
    expect(workspace).toHaveAttribute('id', 'wiki-stage5-decisions');
    expect(within(workspace).getByText('Optional workspace')).toBeInTheDocument();
    expect(screen.getByText('Page tools').closest('details')).toContainElement(workspace);
    expect(document.querySelector('.wiki-read--standard')).toBeInTheDocument();
    const createDisclosure = within(workspace).getByText('Record a decision from an accepted revision').closest('details');
    expect(createDisclosure).not.toHaveAttribute('open');
  });

  it('asks which side you believe on the newest disagreement only', async () => {
    const disagreement = (claimId, claimText) => ({
      pageId: 'wiki-1',
      pageTitle: 'Enterprise AI Memory',
      claimId,
      claimText,
      supporting: [],
      contradicting: [{ title: 'The Forgetting Curve', quote: '', url: '' }],
      elsewhere: []
    });
    listWikiContradictions.mockResolvedValue([
      disagreement('c-new', 'Memory makes agents cheaper to run.'),
      disagreement('c-old', 'Memory never leaks between teams.')
    ]);
    renderReadView();
    await flushDeferredWikiReadWork();
    const region = await screen.findByRole('region', { name: 'Where your reading disagrees' });
    expect(region).toHaveTextContent('This page says “Memory makes agents cheaper to run”. The Forgetting Curve argues otherwise.');
    expect(within(region).getByRole('link', { name: 'Which do you believe?' }))
      .toHaveAttribute('href', `/judgment?hold=${encodeURIComponent('Memory makes agents cheaper to run.')}`);
    expect(screen.getAllByRole('region', { name: 'Where your reading disagrees' })).toHaveLength(1);
    expect(screen.queryByText(/Memory never leaks between teams/)).not.toBeInTheDocument();
  });

  it('links a page settled from Think back to the note it came from', async () => {
    getWikiPage.mockResolvedValue({ ...page, createdFrom: { type: 'notebook', objectId: 'note-1', label: 'settled-note:note-1' } });
    renderReadView();
    expect(await screen.findByText('Settled from your note in Think.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the note' })).toHaveAttribute('href', '/think?tab=notebook&entryId=note-1');
  });

  it('shows what Noeis wrote when a build started elsewhere finishes', async () => {
    getWikiPage
      .mockResolvedValueOnce({ ...page, aiState: { draftStatus: 'maintaining' } })
      .mockResolvedValue({ ...page, title: 'Memory, written around', aiState: { draftStatus: 'ready' } });
    renderReadView();
    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    await act(async () => { jest.advanceTimersByTime(5000); });
    expect(await screen.findByRole('heading', { name: 'Memory, written around' })).toBeInTheDocument();
  });

  it('links a written-up book back to the book', async () => {
    getWikiPage.mockResolvedValue({ ...page, createdFrom: { type: 'article', objectId: 'book-1', label: 'settled-book:book-1' } });
    renderReadView();
    expect(await screen.findByText('Settled from your book.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the book' })).toHaveAttribute('href', expect.stringContaining('book-1'));
  });

  it('links a settled concept back to the concept, and says nothing for a page only made from one', async () => {
    getWikiPage.mockResolvedValue({ ...page, createdFrom: { type: 'concept', objectId: 'concept-1', label: 'settled-concept:concept-1' } });
    const { unmount } = renderReadView();
    expect(await screen.findByText('Settled from your concept in Think.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the concept' })).toHaveAttribute('href', '/think?tab=concepts&concept=concept-1');
    unmount();
    getWikiPage.mockResolvedValue({ ...page, createdFrom: { type: 'concept', objectId: 'concept-1', label: 'Enterprise AI Memory' } });
    renderReadView();
    await flushDeferredWikiReadWork();
    expect(screen.queryByText(/Settled from your/)).not.toBeInTheDocument();
  });

  it('declares the loaded page as an exact ordinary Wiki surface', async () => {
    renderReadView();

    await screen.findByText('Enterprise AI Memory');
    await waitFor(() => expect(mockUseNoeisSurface).toHaveBeenLastCalledWith(expect.objectContaining({
      room: 'wiki',
      objectType: 'wiki_page',
      objectId: 'wiki-1',
      pageId: 'wiki-1',
      title: 'Enterprise AI Memory',
      projection: 'ordinary',
      mode: 'read'
    })));
  });

  it('focuses the exact opaque claim requested by the workspace URL', async () => {
    const scrollIntoView = jest.fn();
    window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
    jest.spyOn(router, 'useLocation').mockReturnValue({
      pathname: '/wiki/workspace',
      search: '?page=wiki-1&claimId=claim-1',
      hash: '',
      state: null,
      key: 'claim-focus-test'
    });
    render(
      <MemoryRouter>
        <SystemStatusProvider value={buildSystemStatusControls()}>
          <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} workspaceMode />
        </SystemStatusProvider>
      </MemoryRouter>
    );

    const claim = await screen.findByText('Memory compounds with review.');
    expect(claim).toHaveAttribute('data-claim-id', 'claim-1');
    await waitFor(() => {
      expect(claim).toHaveClass('wiki-claim-citation--targeted');
      expect(claim).toHaveFocus();
      expect(scrollIntoView).toHaveBeenCalled();
    });
  });

  it('opens the pull-in when the palette hands a reference to the page already open', async () => {
    const at = (search, key = search || 'start') => ({ pathname: '/wiki/workspace', search, hash: '', state: null, key });
    const location = jest.spyOn(router, 'useLocation').mockReturnValue(at('?page=wiki-1'));
    const view = () => (
      <MemoryRouter>
        <SystemStatusProvider value={buildSystemStatusControls()}>
          <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} workspaceMode />
        </SystemStatusProvider>
      </MemoryRouter>
    );
    const { rerender } = render(view());
    await screen.findByText('Memory compounds with review.');
    const openReference = () => screen.queryAllByText('Reference…').some(summary => summary.closest('details').open);
    await screen.findAllByText('Reference…');
    expect(openReference()).toBe(false);
    location.mockReturnValue(at('?page=wiki-1&pull=1'));
    rerender(view());
    await waitFor(() => expect(openReference()).toBe(true));

    // Closed, then asked for again at the same address: it opens again.
    screen.queryAllByText('Reference…').map(summary => summary.closest('details')).filter(Boolean).forEach(details => {
      details.open = false;
      fireEvent(details, new Event('toggle'));
    });
    expect(openReference()).toBe(false);
    location.mockReturnValue(at('?page=wiki-1&pull=1', 'second-arrival'));
    rerender(view());
    await waitFor(() => expect(openReference()).toBe(true));
  });

  it('does not normalize a malformed claim identity into an existing claim', async () => {
    const scrollIntoView = jest.fn();
    window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
    jest.spyOn(router, 'useLocation').mockReturnValue({
      pathname: '/wiki/workspace',
      search: '?page=wiki-1&claimId=%20claim-1%20',
      hash: '',
      state: null,
      key: 'claim-focus-invalid-test'
    });
    render(
      <MemoryRouter>
        <SystemStatusProvider value={buildSystemStatusControls()}>
          <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} workspaceMode />
        </SystemStatusProvider>
      </MemoryRouter>
    );

    const claim = await screen.findByText('Memory compounds with review.');
    expect(claim).not.toHaveClass('wiki-claim-citation--targeted');
    expect(claim).not.toHaveFocus();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('moves focus when the exact claim changes on the same page', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      body: {
        ...page.body,
        content: [
          ...page.body.content,
          {
            type: 'paragraph',
            content: [{
              type: 'text',
              text: 'Weak claim.',
              marks: [{ type: 'claim', attrs: { claimId: 'claim-2', support: 'unsupported', citationIndexes: [] } }]
            }]
          }
        ]
      }
    });
    let routeSearch = '?page=wiki-1&claimId=claim-1';
    jest.spyOn(router, 'useLocation').mockImplementation(() => ({
      pathname: '/wiki/workspace', search: routeSearch, hash: '', state: null, key: routeSearch
    }));
    const view = (
      <MemoryRouter>
        <SystemStatusProvider value={buildSystemStatusControls()}>
          <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} workspaceMode />
        </SystemStatusProvider>
      </MemoryRouter>
    );
    const { rerender } = render(view);
    expect(await screen.findByText('Memory compounds with review.')).toHaveFocus();

    routeSearch = '?page=wiki-1&claimId=claim-2';
    rerender(view);
    await waitFor(() => expect(screen.getByText('Weak claim.')).toHaveFocus());
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
    window.HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    window.matchMedia = originalMatchMedia;
    window.sessionStorage.clear();
    window.history.pushState({}, '', '/');
  });

  it('records a durable page visit and renders retired claims as auditable, explicitly restorable text', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      claims: page.claims.map(claim => claim.claimId === 'claim-1'
        ? { ...claim, checkInStatus: 'retired', retiredAt: '2026-07-19T00:00:00.000Z' }
        : claim)
    });

    const { container } = renderReadView();
    expect(await screen.findByText('Memory compounds with review.')).toBeInTheDocument();
    expect(container.querySelector('.wiki-claim--retired')).toHaveTextContent('Memory compounds with review.');
    await waitFor(() => expect(recordWikiPageVisit).toHaveBeenCalledWith('wiki-1'));
    await flushDeferredWikiReadWork();
    const rail = screen.getByRole('complementary', { name: 'Page context' });
    const showContext = within(rail).queryByRole('button', { name: /show context/i });
    if (showContext) await act(async () => { fireEvent.click(showContext); });
    expect(screen.getByRole('button', { name: /^hide$/i })).toHaveAttribute('aria-expanded', 'true');
    const restoreButton = await screen.findByRole('button', { name: 'Restore claim' });
    await act(async () => {
      fireEvent.click(restoreButton);
    });
    await waitFor(() => expect(recordClaimCheckIn).toHaveBeenCalledWith({
      pageId: 'wiki-1',
      claimId: 'claim-1',
      action: 'restored'
    }));
    expect(await screen.findByRole('status')).toHaveTextContent('Claim restored to active review.');
  });

  it('does not label starter-pack sample pages as adapted from a shared wiki', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      adoptedFrom: {
        originType: 'starter_pack',
        originCollectionId: 'mental-models',
        originTitle: 'Mental Models',
        packId: 'mental-models',
        sample: true,
        adoptedAt: '2026-06-19T00:00:00.000Z'
      }
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    expect(screen.queryByText(/Adapted from a shared Noeis wiki/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Starter pack sample/i)).toBeInTheDocument();
  });

  it('does label real adopted shared pages as adapted from a shared wiki', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      adoptedFrom: {
        originType: 'page',
        originPageId: '665000000000000000000001',
        originSlug: 'opportunity-cost',
        originTitle: 'Opportunity Cost',
        adoptedAt: '2026-06-15T00:00:00.000Z'
      }
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByText(/Adapted from a shared Noeis wiki/i)).toBeInTheDocument();
  });

  it('does not show adoption attribution for default empty adoptedFrom documents', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      adoptedFrom: {}
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    expect(screen.queryByText(/Adapted from a shared Noeis wiki/i)).not.toBeInTheDocument();
  });

  it('shows adopted-wiki attribution when the page has adoptedFrom provenance', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      adoptedFrom: {
        originType: 'page',
        originPageId: 'origin-page-1',
        originSlug: 'public-systems-page',
        originTitle: 'Public Systems Page',
        adoptedAt: '2026-06-15T12:00:00.000Z'
      }
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const attribution = await screen.findByRole('note');
    expect(attribution).toHaveClass('wiki-read__adopted-attribution');
    expect(attribution).toHaveTextContent('Adapted from a shared Noeis wiki · Jun 15, 2026');
    expect(screen.queryByText('Public Systems Page')).not.toBeInTheDocument();
    expect(screen.queryByText('public-systems-page')).not.toBeInTheDocument();
    expect(screen.queryByText('origin-page-1')).not.toBeInTheDocument();
  });

  it('does not show adopted-wiki attribution when adoptedFrom is missing or empty', async () => {
    getWikiPage.mockResolvedValueOnce({ ...page, adoptedFrom: {} });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    expect(screen.queryByText(/Adapted from a shared Noeis wiki/)).not.toBeInTheDocument();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('opens a wiki page as an article with no editor input until edit is requested', async () => {
    const onEdit = jest.fn();
    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={onEdit} />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Enterprise AI Memory' }).querySelector('em')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Wiki page title')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wiki-editor-content')).not.toBeInTheDocument();
    expect(document.querySelector('[contenteditable="true"]')).not.toBeInTheDocument();
    // AT-22: rail starts collapsed; expand it so the infobox (which renders the page-type header) is in the DOM.
    await flushDeferredWikiReadWork();
    const railEl = await screen.findByRole('complementary', { name: 'Page context' });
    const showContextBtn = within(railEl).queryByRole('button', { name: /show context/i });
    if (showContextBtn) await act(async () => { fireEvent.click(showContextBtn); });
    expect(screen.getAllByText('Overview').length).toBeGreaterThan(0);
    await waitFor(() => expect(railEl).toHaveTextContent(/Sources\s*2/));
    expect(railEl).toHaveTextContent(/Claims\s*[1-9]\d*/);
    expect(railEl).toHaveTextContent(/Words\s*[1-9]\d*/);
    expect(screen.getByRole('navigation', { name: 'Page sections' })).toHaveTextContent('Core idea');
    expect(screen.getByRole('navigation', { name: 'Page sections' })).toHaveTextContent('Open questions');
    expect(screen.getByRole('link', { name: 'Core idea' })).toHaveClass('is-active');
    expect(screen.getByRole('link', { name: 'Compounding interest' })).toHaveAttribute('href', '/wiki/read/wiki-related');
    expect(screen.queryByText('Claim health')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'References' })).toBeInTheDocument();
    expect(screen.getByText('Memory article')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('shares the current wiki page from the read surface without exposing private graph affordances', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      writable: true,
      value: { writeText }
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} workspaceMode />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    const shareRegion = openShare();
    expect(shareRegion).toHaveTextContent('Private page');
    expect(shareRegion).toHaveTextContent('Share this article and its references by link.');
    expect(shareRegion).toHaveTextContent('highlights, notes, and links stay private');

    await act(async () => {
      fireEvent.click(within(shareRegion).getByRole('button', { name: 'Share' }));
    });

    expect(updateWikiPage).toHaveBeenCalledWith('wiki-1', { visibility: 'shared' });
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/share/wiki/wiki-1`);
    expect(await within(shareRegion).findByRole('status')).toHaveTextContent('Link copied.');
    expect(within(shareRegion).getByRole('link', { name: 'Open public page' })).toHaveAttribute('href', `${window.location.origin}/share/wiki/wiki-1`);
  });

  it('keeps company dossier operations compact while surfacing the free SEC watch', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      pageType: 'entity',
      externalWatches: {
        edgar: { ticker: 'GOOGL', status: 'active' }
      }
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} workspaceMode />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    const summaryLabel = screen.getByText('Filings');
    const summary = summaryLabel.closest('summary');
    const details = summary.closest('details');

    expect(summary).toHaveTextContent('Watching SEC filings');
    expect(summary).not.toHaveTextContent('Transcript');
    expect(details).not.toHaveAttribute('open');

    fireEvent.click(summary);

    expect(details).toHaveAttribute('open');
    expect(screen.getByRole('region', { name: 'SEC EDGAR filing watch' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Earnings transcript watch' })).not.toBeInTheDocument();
  });

  it('keeps a rejected first dossier build visibly failed after reload', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      pageType: 'entity',
      createdFrom: { type: 'search', label: 'company-dossier:GOOGL' },
      aiState: {
        draftStatus: 'error',
        errorCode: 'WIKI_CANDIDATE_REJECTED',
        candidateStatus: 'rejected'
      }
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} workspaceMode />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    const reread = screen.getByRole('region', { name: 'Reread the sources' });
    expect(reread).toHaveAttribute('data-state', 'research');
    expect(reread).toHaveTextContent('The last proposed change was not applied');
  });

  it('shows incomplete dossier research as a truthful non-crash state', async () => {
    const systemStatusControls = buildSystemStatusControls();
    const initialMessage = 'Add a primary competitor source before building.';
    const liveMessage = 'Add an independent regulator source and a dated market price before building.';
    const dossierPage = {
      ...page,
      title: 'DEERE & CO investment dossier',
      investmentDossier: {
        version: 2,
        company: { ticker: 'DE', cik: '0000315189', name: 'DEERE & CO' }
      },
      aiState: {
        draftStatus: 'error',
        errorCode: 'WIKI_DOSSIER_EVIDENCE_INCOMPLETE',
        lastCandidateSummary: 'Stale rejected-candidate copy.',
        lastError: initialMessage
      }
    };
    const freshPage = {
      ...dossierPage,
      sourceRefs: [
        ...dossierPage.sourceRefs,
        { _id: 'source-3', title: 'Company Facts' },
        { _id: 'source-4', title: 'Official product evidence' },
        { _id: 'source-5', title: 'Competitor primary evidence' }
      ],
      aiState: {
        ...dossierPage.aiState,
        lastError: liveMessage
      }
    };
    const incompleteError = new Error(`This dossier needs more evidence — ${liveMessage}`);
    incompleteError.code = 'WIKI_DOSSIER_EVIDENCE_INCOMPLETE';
    incompleteError.retryable = false;
    incompleteError.page = freshPage;
    getWikiPage.mockResolvedValueOnce(dossierPage);
    streamMaintainWikiPage.mockRejectedValueOnce(incompleteError);

    renderReadView({}, { systemStatusControls });

    expect(await screen.findByRole('heading', { name: 'DEERE & CO investment dossier' })).toBeInTheDocument();
    const cover = screen.getByRole('region', { name: 'Evidence incomplete' });
    expect(cover).toHaveTextContent(initialMessage);
    expect(cover).not.toHaveTextContent('Stale rejected-candidate copy');
    expect(within(cover).getByRole('button', { name: 'Check for research updates' })).toBeInTheDocument();
    expect(within(cover).queryByRole('button', { name: 'Discard draft' })).not.toBeInTheDocument();

    fireEvent.click(within(cover).getByRole('button', { name: 'Check for research updates' }));

    await waitFor(() => expect(systemStatusControls.setLatestReceipt).toHaveBeenCalledWith({
      title: 'More reading is needed.',
      summary: `This dossier needs more evidence — ${liveMessage}`,
      status: 'needs_review',
      href: '/wiki/read/wiki-1'
    }));
    expect(systemStatusControls.setRecoverableFailure).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent(liveMessage);
    expect(cover).toHaveTextContent(liveMessage);
  });

  it('lets a shared wiki page stop exposing its public link from the read surface', async () => {
    getWikiPage.mockResolvedValueOnce({ ...page, visibility: 'shared' });
    updateWikiPage.mockResolvedValueOnce({ ...page, visibility: 'private' });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} workspaceMode />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    const shareRegion = openShare();
    expect(shareRegion).toHaveTextContent('Public link ready');
    expect(within(shareRegion).getByRole('link', { name: 'Open public page' })).toHaveAttribute('href', `${window.location.origin}/share/wiki/wiki-1`);

    await act(async () => {
      fireEvent.click(within(shareRegion).getByRole('button', { name: 'Stop sharing' }));
    });

    expect(updateWikiPage).toHaveBeenCalledWith('wiki-1', { visibility: 'private' });
    expect(await within(shareRegion).findByRole('status')).toHaveTextContent('Public link turned off.');
    expect(within(shareRegion).queryByRole('link', { name: 'Open public page' })).not.toBeInTheDocument();
  });

  it('does not present a public link for blocked review pages even if visibility is shared', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      visibility: 'shared',
      qualityReview: {
        status: 'needs_review',
        severity: 'blocked',
        surfaceEligible: false,
        reasons: [{ code: 'known_qa_junk_title', message: 'Page title matches a known malformed QA fixture.' }]
      }
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} workspaceMode />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    const shareRegion = openShare();
    expect(shareRegion).toHaveTextContent('Needs review before sharing');
    expect(shareRegion).toHaveTextContent('hidden from public sharing until the open reviews are fixed or archived');
    expect(shareRegion).toHaveTextContent('Page title matches a known malformed QA fixture.');
    expect(within(shareRegion).queryByRole('link', { name: 'Open public page' })).not.toBeInTheDocument();
    expect(within(shareRegion).getByRole('button', { name: 'Review first' })).toBeDisabled();
    expect(within(shareRegion).getByRole('link', { name: 'Open review queue' })).toHaveAttribute('href', '/wiki/workspace?view=list&quality=needs_review');
    expect(within(shareRegion).getByRole('button', { name: 'Stop sharing' })).toBeInTheDocument();
    expect(updateWikiPage).not.toHaveBeenCalled();
  });

  it('keeps the article title as the only h1 even when stored body content includes h1 headings', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      body: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Enterprise AI Memory' }] },
          { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Model Section Title' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'The body remains readable.' }] }
        ]
      }
    });

    const { container } = render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { level: 1, name: 'Enterprise AI Memory' })).toBeInTheDocument();
    expect(container.querySelectorAll('h1')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 2, name: 'Model Section Title' })).toBeInTheDocument();
  });

  it('orients living thesis pages with a quiet object label and a dedicated header modifier', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      judgment: {
        kind: 'living_thesis',
        governingQuestion: 'What would make this judgment wrong?',
        currentJudgment: 'The evidence remains incomplete.',
        causalModel: { summary: '', nodes: [], edges: [] },
        assumptions: [],
        unknowns: [],
        falsifiers: [],
        decisions: []
      }
    });

    const { container } = renderReadView();

    const title = await screen.findByRole('heading', { level: 1, name: 'Enterprise AI Memory' });
    const header = container.querySelector('.wiki-read__header');
    const objectLabel = container.querySelector('.wiki-read__object-label');
    expect(header).toHaveClass('wiki-read__header--living-thesis');
    expect(objectLabel).toHaveTextContent('Living thesis');
    expect(objectLabel.nextElementSibling).toBe(title);
    expect(screen.queryByRole('button', { name: 'Open', exact: true })).not.toBeInTheDocument();
  });

  it('leads investment dossiers with one case cover and keeps owner judgment in Judgment', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      title: 'Costco Wholesale investment dossier',
      investmentDossier: {
        version: 2,
        businessModel: { primary: 'membership_retail' }
      },
      judgment: {
        kind: 'living_thesis',
        governingQuestion: 'Can Costco compound owner value above the hurdle?',
        currentJudgment: '',
        causalModel: { summary: 'Member surplus drives renewal.', nodes: [], edges: [] },
        assumptions: [],
        unknowns: [],
        falsifiers: [],
        decisions: []
      }
    });

    const { container } = renderReadView();

    const title = await screen.findByRole('heading', { level: 1, name: 'Costco Wholesale investment dossier' });
    expect(title).toBeInTheDocument();
    expect(title.querySelector('em')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Core idea' })).toBeInTheDocument();
    const header = container.querySelector('.wiki-read__header');
    const body = container.querySelector('.wiki-read__body');
    const researchReview = container.querySelector('.wiki-read__dossier-review');
    const decisionRecord = container.querySelector('.wiki-read__decision-record');
    expect(header).not.toHaveClass('wiki-read__header--living-thesis');
    expect(container.querySelector('.wiki-read__object-label')).not.toBeInTheDocument();
    expect(decisionRecord).not.toBeInTheDocument();
    expect(researchReview).not.toHaveAttribute('open');
    expect(body.compareDocumentPosition(researchReview) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const cover = screen.getByRole('region', { name: 'Research in progress' });
    expect(within(cover).getByText('Tracked as an active case')).toBeInTheDocument();
    expect(within(cover).getByRole('link', { name: 'Open company case →' })).toHaveAttribute('href', '/judgment/wiki-1');
    expect(screen.getByText('Accepting this won’t change your view.')).toBeInTheDocument();
    expect(screen.queryByText('Can Costco compound owner value above the hurdle?')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open', exact: true })).not.toBeInTheDocument();
  });

  it('keeps a dossier in Wiki until the owner explicitly tracks it in Judgment', async () => {
    const navigate = jest.fn();
    jest.spyOn(router, 'useNavigate').mockReturnValue(navigate);
    getWikiPage.mockResolvedValueOnce({
      ...page,
      title: 'Costco Wholesale investment dossier',
      investmentDossier: {
        version: 2,
        company: { ticker: 'COST', name: 'Costco Wholesale Corporation' }
      },
      judgment: null
    });

    renderReadView();

    const button = await screen.findByRole('button', { name: 'Track in Judgment' });
    expect(screen.getByText('Research can remain useful without becoming an active decision.')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(button);
    });

    await waitFor(() => expect(trackCompanyDossierInJudgment).toHaveBeenCalledWith('wiki-1'));
    expect(navigate).toHaveBeenCalledWith('/judgment/wiki-1');
  });

  it('calls a short page a start, and a full one grown', () => {
    expect(grownFrom({ words: 112, sources: 3 })).toBe('A start: 112 words from 3 sources. It grows as you read.');
    expect(grownFrom({ words: 1200, sources: 3 })).toBe('1,200 words, grown from 3 sources.');
    expect(grownFrom({ words: 112, sources: 0 })).toBe('112 words.');
  });

  it('renders an ordinary Wiki as a restrained reference article', async () => {
    const { container } = renderReadView();

    const title = await screen.findByRole('heading', { level: 1, name: 'Enterprise AI Memory' });
    const header = container.querySelector('.wiki-read__header');
    expect(header).not.toHaveClass('wiki-read__header--living-thesis');
    expect(container.querySelector('.wiki-read__object-label')).not.toBeInTheDocument();
    expect(header.firstElementChild).toBe(title);
    expect(title.querySelector('em')).not.toBeInTheDocument();
    expect(container.querySelector('.wiki-read__grown')).toHaveTextContent(/from \d+ sources?/);
    expect(container.querySelector('.wiki-read__toc')).toHaveTextContent('Contents');

    await flushDeferredWikiReadWork();
    expect(screen.queryByLabelText('Ask thought partner to build a page')).not.toBeInTheDocument();
    const pageContext = screen.getByRole('complementary', { name: 'Page context' });
    const showContext = within(pageContext).queryByRole('button', { name: /show context/i });
    if (showContext) await act(async () => { fireEvent.click(showContext); });
    const aboutHeading = await screen.findByRole('heading', { name: 'About this page' });
    const factualContext = aboutHeading.closest('.wiki-read__infobox--primary');
    const leftRail = screen.getByRole('complementary', { name: 'Wiki navigation' });
    const contents = within(leftRail).getByRole('navigation', { name: 'Page sections' });
    expect(factualContext).toHaveTextContent('About this page');
    expect(contents).toBeInTheDocument();
    expect(leftRail.querySelector('.right-drawer')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open', exact: true })).toBeInTheDocument();
    expect(document.querySelector('[data-claim-id="claim-1"]')).toHaveTextContent('Memory compounds with review.');
    expect(document.querySelector('.open-sentence')).not.toHaveClass('is-open');
  });

  it('rebinds the steward to the opened claim without leaving the accepted page', async () => {
    renderReadView();
    await screen.findByRole('heading', { level: 1, name: 'Enterprise AI Memory' });
    fireEvent.click(screen.getByRole('button', { name: 'Open', exact: true }));
    expect(document.querySelector('.open-sentence')).toHaveClass('is-open');
    await waitFor(() => expect(mockUseNoeisSurface).toHaveBeenLastCalledWith(expect.objectContaining({
      room: 'wiki',
      objectType: 'wiki_claim',
      objectId: 'claim-1',
      pageId: 'wiki-1',
      claimId: 'claim-1'
    })));
    fireEvent.click(screen.getByRole('button', { name: 'Close', expanded: true }));
    await waitFor(() => expect(mockUseNoeisSurface).toHaveBeenLastCalledWith(expect.objectContaining({
      objectType: 'wiki_page',
      objectId: 'wiki-1',
      claimId: ''
    })));
  });

  it('does not open a sentence in the workspace composer', async () => {
    renderReadView({ workspaceMode: true });
    expect(await screen.findByText('Memory compounds with review.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open', exact: true })).not.toBeInTheDocument();
    expect(document.querySelector('.open-sentence')).not.toBeInTheDocument();
  });

  it('moves one accessible contents list below the title on mobile', async () => {
    window.matchMedia = jest.fn().mockImplementation(query => ({
      matches: query === '(max-width: 720px)',
      addEventListener: jest.fn(),
      removeEventListener: jest.fn()
    }));

    const { container } = renderReadView();
    const title = await screen.findByRole('heading', { level: 1, name: 'Enterprise AI Memory' });
    const contents = screen.getByRole('navigation', { name: 'Article contents' });
    const articleBody = container.querySelector('.wiki-read__article-panel');

    expect(screen.getAllByRole('link', { name: 'Core idea' })).toHaveLength(1);
    expect(title.compareDocumentPosition(contents) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(contents.compareDocumentPosition(articleBody) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await screen.findByText('Reference…')).toBeInTheDocument();
    expect(screen.queryByLabelText('Partner panel')).not.toBeInTheDocument();
  });

  it('renders citation marginalia on wide readers without replacing references', async () => {
    window.matchMedia = jest.fn().mockReturnValue({
      matches: true,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn()
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const marginalia = await screen.findByLabelText('Citation previews');
    expect(within(marginalia).getByRole('link', { name: /\[1\].*Memory article/s })).toHaveAttribute('href', '#wiki-ref-1');
    expect(screen.getByRole('heading', { name: 'References' })).toBeInTheDocument();
  });

  it('witnesses a Think promotion as the page changes into the Wiki register', async () => {
    jest.spyOn(router, 'useLocation').mockReturnValue({
      pathname: '/wiki/workspace',
      search: '?page=wiki-1&promoted=concept&from=think&sourceId=concept-1&sourceTitle=Enterprise%20AI',
      hash: '',
      state: null,
      key: 'promotion-test'
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} workspaceMode />
      </MemoryRouter>
    );

    const title = await screen.findByRole('heading', { name: 'Enterprise AI Memory' });
    expect(title).toHaveClass('wiki-read__title');
    expect(title).toHaveAttribute('data-view-transition-name', 'wiki-read-title');
    const witness = screen.getByLabelText('Thought promoted to Wiki');
    expect(witness).toHaveAttribute('data-promoted-type', 'concept');
    expect(witness).toHaveTextContent('Your concept is a wiki page now, grown from Enterprise AI.');
    expect(within(witness).getByRole('link', { name: 'Back to where it began' })).toHaveAttribute('href', '/think?tab=concepts&concept=Enterprise+AI');
  });

  it('surfaces persisted graph traces in the page context rail', async () => {
    getConnectionsForItem.mockResolvedValueOnce({
      outgoing: [{
        _id: 'edge-related',
        toType: 'wiki_page',
        toId: 'wiki-related',
        relationType: 'related',
        target: {
          title: 'Compounding Interest',
          snippet: 'A related wiki page.',
          openPath: '/wiki/wiki-related',
          exists: true
        }
      }],
      incoming: [
        {
          _id: 'edge-mentioned',
          fromType: 'wiki_page',
          fromId: 'wiki-source-page',
          relationType: 'related',
          source: {
            title: 'Research Taste',
            snippet: 'This page mentions Enterprise AI Memory.',
            exists: true
          }
        },
        {
          _id: 'edge-supported',
          fromType: 'article',
          fromId: 'article-1',
          relationType: 'supports',
          source: {
            title: 'Memory Systems Memo',
            snippet: 'Library source supporting the page.',
            openPath: '/library?articleId=article-1',
            exists: true
          }
        }
      ]
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    await screen.findByRole('heading', { name: 'Enterprise AI Memory' });
    await flushDeferredWikiReadWork();
    const railEl = await screen.findByRole('complementary', { name: 'Page context' });
    const showContextBtn = within(railEl).queryByRole('button', { name: /show context/i });
    if (showContextBtn) await act(async () => { fireEvent.click(showContextBtn); });

    const traces = await screen.findByLabelText('Connections');
    expect(within(traces).getByRole('heading', { name: 'Related to' })).toBeInTheDocument();
    expect(within(traces).getByRole('link', { name: /Compounding Interest/ })).toHaveAttribute('href', '/wiki/workspace?page=wiki-related');
    expect(within(traces).getByRole('heading', { name: 'Mentioned by' })).toBeInTheDocument();
    expect(within(traces).getByRole('link', { name: /Research Taste/ })).toHaveAttribute('href', '/wiki/workspace?page=wiki-source-page');
    expect(within(traces).getByRole('heading', { name: 'Supported by' })).toBeInTheDocument();
    expect(within(traces).getByRole('link', { name: /Memory Systems Memo/ })).toHaveAttribute('href', '/library?articleId=article-1');
  });

  it('keeps one shared Reference control available from Wiki reading without loading it until requested', async () => {
    renderReadView();

    await screen.findByRole('heading', { name: 'Enterprise AI Memory' });
    await flushDeferredWikiReadWork();
    const rail = await screen.findByRole('complementary', { name: 'Wiki navigation' });

    const referenceSummary = within(rail).getByText('Reference…');
    expect(within(rail).queryByLabelText('Reference pull-in')).not.toBeInTheDocument();
    await act(async () => { fireEvent.click(referenceSummary); });
    expect(await within(rail).findByLabelText('Reference pull-in')).toBeInTheDocument();
    expect(within(rail).getByText('Landing in')).toBeInTheDocument();
    expect(within(rail).getByText('Enterprise AI Memory')).toBeInTheDocument();
  });

  it('opens and focuses graph traces when routed from the agent receipt', async () => {
    window.localStorage.setItem('noeis.wiki.read.rail_collapsed', '1');
    window.history.pushState({}, '', '/wiki/workspace?page=wiki-1&pane=wiki&trace=1');
    getConnectionsForItem.mockResolvedValueOnce({
      outgoing: [{
        _id: 'edge-related',
        toType: 'wiki_page',
        toId: 'wiki-related',
        relationType: 'related',
        target: {
          title: 'Compounding Interest',
          snippet: 'A related wiki page.',
          exists: true
        }
      }],
      incoming: []
    });

    render(
      <MemoryRouter initialEntries={[{ pathname: '/wiki/workspace', search: '?page=wiki-1&pane=wiki&trace=1' }]}>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    await screen.findByRole('heading', { name: 'Enterprise AI Memory' });
    await flushDeferredWikiReadWork();

    const rail = await screen.findByRole('complementary', { name: 'Page context' });
    await waitFor(() => expect(rail).not.toHaveClass('wiki-read__rail--collapsed'));
    const traces = await screen.findByLabelText('Connections');
    expect(traces).toHaveAttribute('tabindex', '-1');
    expect(within(traces).getByRole('link', { name: /Compounding Interest/ })).toBeInTheDocument();
  });

  it('collapses overflowing citation marginalia until the reader expands it', async () => {
    window.matchMedia = jest.fn().mockReturnValue({
      matches: true,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn()
    });
    getWikiPage.mockResolvedValueOnce({
      ...page,
      body: {
        type: 'doc',
        content: [{
          type: 'paragraph',
          content: [{
            type: 'text',
            text: 'This paragraph cites a dense run of sources.',
            marks: [{
              type: 'claim',
              attrs: {
                claimId: 'claim-many',
                support: 'supported',
                citationIndexes: [1, 2, 3, 4, 5, 6],
                contradictionIndexes: []
              }
            }]
          }]
        }]
      },
      sourceRefs: Array.from({ length: 6 }, (_, index) => ({
        _id: `source-${index + 1}`,
        title: `Source ${index + 1}`,
        snippet: `Snippet ${index + 1}`
      }))
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const marginalia = await screen.findByLabelText('Citation previews');
    expect(within(marginalia).getByText('Source 1')).toBeInTheDocument();
    expect(within(marginalia).getByText('Source 4')).toBeInTheDocument();
    expect(within(marginalia).queryByText('Source 5')).not.toBeInTheDocument();

    fireEvent.click(within(marginalia).getByRole('button', { name: 'Show 2 more citation previews' }));

    expect(within(marginalia).getByText('Source 6')).toBeInTheDocument();
    expect(within(marginalia).getByRole('button', { name: 'Show fewer citation previews' })).toBeInTheDocument();
  });

  it('renders pullquote blocks in read mode', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      body: {
        ...page.body,
        content: [
          ...page.body.content,
          {
            type: 'pullquote',
            attrs: { attribution: 'Research memo' },
            content: [{
              type: 'paragraph',
              content: [{ type: 'text', text: 'Memory is a compounding asset.' }]
            }]
          }
        ]
      }
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const quote = (await screen.findByText('Memory is a compounding asset.')).closest('blockquote');
    expect(quote).toHaveClass('wiki-read-pullquote');
    expect(screen.getByText('Research memo').tagName.toLowerCase()).toBe('cite');
  });

  it('keeps standalone reader presentational even when workspace routing is canonical', async () => {

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
  });

  it('marks the reader by page type and renders an article progress hairline', async () => {
    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    expect(document.querySelector('.wiki-read')).toHaveClass('wiki-read--type-overview');
    expect(document.querySelector('.wiki-read__progress span')).toBeInTheDocument();
  });

  it('keeps the mounted article visible while a new page is loading', async () => {
    let resolveNextPage;
    getWikiPage
      .mockResolvedValueOnce(page)
      .mockImplementationOnce(() => new Promise(resolve => {
        resolveNextPage = resolve;
      }));

    const { rerender } = render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-2" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    expect(screen.queryByText('Loading Wiki page...')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    expect(document.querySelector('.wiki-read__body')).toHaveAttribute('data-state', 'exiting');
    expect(document.querySelector('.wiki-read__body')).toHaveClass('wiki-read__body--transitioning');

    await act(async () => {
      resolveNextPage({
        ...page,
        _id: 'wiki-2',
        title: 'Systems Thinking',
        body: {
          type: 'doc',
          content: [
            { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Feedback loops' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'Systems thinking keeps the page shell mounted.' }] }
          ]
        }
      });
    });

    expect(await screen.findByRole('heading', { name: 'Systems Thinking' })).toBeInTheDocument();
    expect(screen.getByText('Systems thinking keeps the page shell mounted.')).toBeInTheDocument();
    expect(document.querySelector('.wiki-read__body')).toHaveAttribute('data-state', 'entering');
  });

  it('shows recovery actions instead of a dead page when a wiki page cannot load', async () => {
    getWikiPage.mockRejectedValueOnce(new Error('missing'));

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="legacy-page-id" onEdit={jest.fn()} workspaceMode />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'This wiki page could not be opened.' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Open the wiki list to find the current page');
    expect(screen.getByRole('link', { name: 'Open wiki list' })).toHaveAttribute('href', '/wiki/workspace?view=list');
    expect(screen.getByRole('link', { name: 'Begin in Think' })).toHaveAttribute('href', '/think?tab=home');
    expect(screen.getByRole('link', { name: 'Build a page' })).toHaveAttribute('href', '/wiki');
  });

  it('updates the left contents rail as the reader scrolls through sections', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      body: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Core idea' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Core section.' }] },
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'How it works' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Mechanism section.' }] },
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Evidence' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Evidence section.' }] }
        ]
      }
    });
    const originalInnerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
    let positions = { 'core-idea': 160, 'how-it-works': 500, evidence: 900 };
    const rectSpy = jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function getRect() {
      if (this.classList?.contains('wiki-workspace__right-pane')) {
        return { top: 100, bottom: 700, left: 0, right: 0, width: 900, height: 600, x: 0, y: 100, toJSON: () => ({}) };
      }
      const top = positions[this.getAttribute('id')] ?? 0;
      return { top, bottom: top + 32, left: 0, right: 0, width: 0, height: 32, x: 0, y: top, toJSON: () => ({}) };
    });

    try {
      render(
        <MemoryRouter>
          <div className="wiki-workspace__right-pane">
            <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
          </div>
        </MemoryRouter>
      );

      expect(await screen.findByRole('link', { name: 'Core idea' })).toHaveClass('is-active');

      const pane = document.querySelector('.wiki-workspace__right-pane');
      positions = { 'core-idea': -450, 'how-it-works': 260, evidence: 640 };
      fireEvent.scroll(pane);
      await act(async () => {
        jest.advanceTimersByTime(20);
      });
      expect(screen.getByRole('link', { name: 'How it works' })).toHaveClass('is-active');

      positions = { 'core-idea': -900, 'how-it-works': -260, evidence: 250 };
      fireEvent.scroll(pane);
      await act(async () => {
        jest.advanceTimersByTime(20);
      });
      expect(screen.getByRole('link', { name: 'Evidence' })).toHaveClass('is-active');

      positions = { 'core-idea': -1200, 'how-it-works': -760, evidence: -320, 'wiki-read-references-title': 230 };
      fireEvent.scroll(pane);
      await act(async () => {
        jest.advanceTimersByTime(20);
      });
      expect(screen.getByRole('link', { name: 'References' })).toHaveClass('is-active');
    } finally {
      rectSpy.mockRestore();
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalInnerHeight });
    }
  });

  it('cleans raw bracket wikilinks in article prose and resolves them through the page catalog', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      body: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Core idea' }] },
          {
            type: 'paragraph',
            content: [{
              type: 'text',
              text: 'Margin of safety depends on [[ [2,3]Circle of Competence [2,3]]] and [[Opportunity Cost]].',
              marks: [{
                type: 'claim',
                attrs: {
                  claimId: 'claim-raw',
                  support: 'supported',
                  citationIndexes: [2, 3],
                  contradictionIndexes: []
                }
              }]
            }]
          }
        ]
      }
    });
    listWikiPages.mockResolvedValueOnce([
      { _id: 'wiki-circle', title: 'Circle of Competence' },
      { _id: 'wiki-opportunity', title: 'Opportunity Cost' }
    ]);

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} workspaceMode />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    await waitFor(() => expect(listWikiPages).toHaveBeenCalledWith({ limit: 500, summary: 1 }));

    expect(await screen.findByRole('link', { name: 'Circle of Competence' }))
      .toHaveAttribute('href', '/wiki/read/wiki-circle');
    expect(screen.getByRole('link', { name: 'Opportunity Cost' }))
      .toHaveAttribute('href', '/wiki/read/wiki-opportunity');
    expect(document.body.textContent).not.toContain('[[');
    expect(document.body.textContent).not.toContain(']]');
    expect(screen.getByRole('button', { name: 'Backlink to sources 2, 3' })).toHaveTextContent('[2,3]');
  });

  it('renders an embedded link to a zero-word Wiki target as plain text', async () => {
    listWikiPages.mockResolvedValue([{
      _id: 'wiki-related',
      title: 'Compounding interest',
      wordCount: 2,
      bodyWordCount: 0
    }]);

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    await flushDeferredWikiReadWork();
    await waitFor(() => {
      expect(screen.getByText(/Compounding interest/)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Compounding interest' })).not.toBeInTheDocument();
    });
  });

  it('strips raw wikilink markup from mentioned-in backlink snippets', async () => {
    getWikiBacklinks.mockResolvedValueOnce({
      backlinks: [{
        pageId: 'wiki-backlink',
        title: 'Opportunity Cost',
        mentionCount: 2,
        snippet: '…groups opportunity cost with the [[Circle of Competence]] and [[Margin of Safety in Value Investing]] as a core lens…'
      }],
      scanned: 3
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} workspaceMode />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    const mentionedRegion = await screen.findByLabelText('Mentioned in');
    expect(within(mentionedRegion).getByText(/Circle of Competence/)).toBeInTheDocument();
    expect(within(mentionedRegion).getByText(/Margin of Safety in Value Investing/)).toBeInTheDocument();
    expect(mentionedRegion.textContent).not.toContain('[[');
    expect(mentionedRegion.textContent).not.toContain(']]');
  });

  it('keeps five page actions and mentioned-in backlinks in the workspace reader', async () => {

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} workspaceMode />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    const actions = screen.getByRole('navigation', { name: 'Page actions' });
    expect(within(actions).getAllByRole('button').map(button => button.textContent)).toEqual(['Edit', 'History', 'Share', 'Add to project', 'Hang in museum']);
    expect(screen.queryByRole('tab', { name: 'Talk' })).not.toBeInTheDocument();
    expect(screen.queryByText('Claim health')).not.toBeInTheDocument();
    expect(await screen.findByText('Mentioned in')).toBeInTheDocument();
    expect(screen.getByText('Adjacent Memory')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Compounding interest' })).toHaveAttribute('href', '/wiki/read/wiki-related');
  });

  it('renders structured infobox rows for each supported read-mode page type', async () => {
    const cases = [
      ['entity', { metadata: { role: 'Research lab', born: 'Q1 2024' } }, ['Role', 'Research lab', 'Born', 'Q1 2024']],
      ['concept', { metadata: { definition: 'Durable knowledge from repeated review.', firstSeen: '2024-02-01' } }, ['Definition', 'Durable knowledge from repeated review.', 'First seen']],
      ['source', { metadata: { author: 'Ada Lovelace', url: 'https://example.com/source', takeaways: ['Keep citations close'] } }, ['Author', 'Ada Lovelace', 'URL', 'https://example.com/source', 'Takeaways']],
      ['question', { discussions: [{ _id: 'd1', question: 'Why?', answer: emptyAnswer(), status: 'answered' }] }, ['Question', 'Enterprise AI Memory', 'Answered', '1 discussion']],
      ['overview', { metadata: { scope: 'Workspace-wide memory system' } }, ['Scope', 'Workspace-wide memory system', 'Sections']],
      ['topic', { metadata: { summary: 'A broad research topic.' } }, ['Kind', 'Topic', 'Summary', 'A broad research topic.']]
    ];

    for (const [pageType, overrides, expectedText] of cases) {
      getWikiPage.mockResolvedValueOnce({ ...page, ...overrides, pageType });
      const { unmount } = render(
        <MemoryRouter>
          <WikiPageReadView pageId={`wiki-${pageType}`} onEdit={jest.fn()} />
        </MemoryRouter>
      );

      const rail = await screen.findByRole('complementary', { name: 'Page context' });
      // AT-22: rail starts collapsed by default — open it before asserting on infobox content.
      await flushDeferredWikiReadWork();
      const showContext = within(rail).queryByRole('button', { name: /show context/i });
      if (showContext) {
        await act(async () => { fireEvent.click(showContext); });
      }
      expectedText.forEach(text => expect(rail).toHaveTextContent(text));
      unmount();
    }
  });

  it('never prints Born: Unknown when an entity has no birth date', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      pageType: 'entity',
      metadata: { role: 'Research lab' }
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-entity" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const rail = await screen.findByRole('complementary', { name: 'Page context' });
    await flushDeferredWikiReadWork();
    const showContext = within(rail).queryByRole('button', { name: /show context/i });
    if (showContext) {
      await act(async () => { fireEvent.click(showContext); });
    }
    expect(rail.querySelector('[data-infobox-row="born"]')).not.toBeInTheDocument();
    expect(rail.textContent).not.toMatch(/Born:\s*Unknown/);
    expect(within(rail).queryByText('Unknown')).not.toBeInTheDocument();
  });

  it('caps the right-rail scope summary instead of dumping the whole lead paragraph', async () => {
    const longLead = 'Investing is the disciplined allocation of capital to assets that are expected to generate cash flows exceeding their purchase price over a horizon that matches the investor time preference while navigating behavioral pressure and market uncertainty.';
    getWikiPage.mockResolvedValueOnce({
      ...page,
      pageType: 'overview',
      metadata: {},
      body: {
        type: 'doc',
        content: [{
          type: 'paragraph',
          content: [{ type: 'text', text: longLead }]
        }]
      }
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-summary-cap" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const rail = await screen.findByRole('complementary', { name: 'Page context' });
    await flushDeferredWikiReadWork();
    const showContext = within(rail).queryByRole('button', { name: /show context/i });
    if (showContext) {
      await act(async () => { fireEvent.click(showContext); });
    }

    expect(rail).toHaveTextContent('No explicit scope yet.');
    expect(rail).not.toHaveTextContent('Investing is the disciplined allocation of capital');
    expect(rail).not.toHaveTextContent('while navigating behavioral pressure and market uncertainty');
  });

  it('does not amputate a dossier summary mid-word', async () => {
    const amputated = 'Use these traces before editing because repo bugs usually cross UI, API, service, persistence, and render boundaries while WikiRepoCreateComposer and createRepoWikiFromGitHub keep walking the view layer debugging only the v';
    getWikiPage.mockResolvedValueOnce({
      ...page,
      pageType: 'repo',
      metadata: { summary: amputated },
      body: { type: 'doc', content: [] },
      externalWatches: {
        githubRepo: { owner: 'atsokolas', repo: 'note-taker-3', status: 'active' }
      }
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-summary-whole" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const rail = await screen.findByRole('complementary', { name: 'Page context' });
    await flushDeferredWikiReadWork();
    const showContext = within(rail).queryByRole('button', { name: /show context/i });
    if (showContext) {
      await act(async () => { fireEvent.click(showContext); });
    }

    expect(rail).not.toHaveTextContent('debugging only the v');
    expect(rail).not.toHaveTextContent(/the v\.\.\.$/);
  });

  it('renders infobox numeric counts on load and live source or claim count changes', async () => {
    const { rerender } = render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const rail = await screen.findByRole('complementary', { name: 'Page context' });
    await flushDeferredWikiReadWork();
    const showContext = within(rail).queryByRole('button', { name: /show context/i });
    if (showContext) await act(async () => { fireEvent.click(showContext); });
    expect(within(rail).getByRole('button', { name: /^hide$/i })).toHaveAttribute('aria-expanded', 'true');

    const sourceValue = () => rail.querySelector('[data-infobox-row="sources"] dd');
    const claimValue = () => rail.querySelector('[data-infobox-row="claims"] dd');
    expect(sourceValue()).toHaveTextContent('2');
    expect(claimValue()).toHaveTextContent('3');

    getWikiPage.mockResolvedValueOnce({
      ...page,
      title: 'Enterprise AI Memory refreshed',
      sourceRefs: [
        ...page.sourceRefs,
        { _id: 'source-3', title: 'Fresh source', snippet: 'New source evidence.' }
      ],
      claims: [
        ...page.claims,
        { claimId: 'claim-4', text: 'Fresh claim.', support: 'partial' }
      ]
    });

    rerender(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} refreshNonce={1} />
      </MemoryRouter>
    );
    await waitFor(() => expect(getWikiPage).toHaveBeenCalledTimes(2));
    await screen.findByRole('heading', { name: 'Enterprise AI Memory refreshed' });

    expect(sourceValue().querySelector('[data-animated-number="true"]')).toHaveClass('is-counting');
    expect(claimValue().querySelector('[data-animated-number="true"]')).toHaveClass('is-counting');

    await act(async () => {
      jest.advanceTimersByTime(400);
    });

    expect(sourceValue()).toHaveTextContent('3');
    expect(claimValue()).toHaveTextContent('4');
    expect(sourceValue().querySelector('[data-animated-number="true"]')).not.toHaveClass('is-counting');
  });

  it('uses plainText as the word-count fallback when the body payload is not renderable', async () => {
    window.localStorage.setItem('noeis.wiki.read.rail_collapsed', '0');
    getWikiPage.mockResolvedValueOnce({
      ...page,
      body: null,
      plainText: 'One two three four five six.',
      sourceRefs: [],
      claims: []
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-plain-text" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const rail = await screen.findByRole('complementary', { name: 'Page context' });
    await flushDeferredWikiReadWork();
    await act(async () => {
      jest.advanceTimersByTime(820);
    });
    const words = rail.querySelector('[data-infobox-row="words"] dd');
    expect(words).toHaveTextContent('6');
  });

  it('defaults the page-context rail collapsed and toggles via Show/Hide', async () => {
    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const rail = await screen.findByRole('complementary', { name: 'Page context' });
    await flushDeferredWikiReadWork();
    expect(rail).toHaveClass('wiki-read__rail--collapsed');
    expect(window.localStorage.getItem('noeis.wiki.read.rail_collapsed')).toBe('1');

    await act(async () => { fireEvent.click(within(rail).getByRole('button', { name: /show context/i })); });
    expect(rail).not.toHaveClass('wiki-read__rail--collapsed');
    expect(rail.querySelector('.wiki-read__infobox')).toBeInTheDocument();
    const hideButton = within(rail).getByRole('button', { name: /hide/i });
    expect(hideButton).toHaveAttribute('aria-expanded', 'true');
    expect(window.localStorage.getItem('noeis.wiki.read.rail_collapsed')).toBe('0');

    await act(async () => { fireEvent.click(within(rail).getByRole('button', { name: /hide/i })); });
    expect(rail).toHaveClass('wiki-read__rail--collapsed');
    expect(window.localStorage.getItem('noeis.wiki.read.rail_collapsed')).toBe('1');
  });

  it('AT-249 — opens a previously expanded context rail even when idle callbacks never fire', async () => {
    const originalRequestAnimationFrame = window.requestAnimationFrame;
    const originalCancelAnimationFrame = window.cancelAnimationFrame;
    const originalRequestIdleCallback = window.requestIdleCallback;
    const originalCancelIdleCallback = window.cancelIdleCallback;
    window.localStorage.setItem('noeis.wiki.read.rail_collapsed', '0');
    window.requestAnimationFrame = jest.fn(() => 1);
    window.cancelAnimationFrame = jest.fn();
    window.requestIdleCallback = jest.fn(() => 1);
    window.cancelIdleCallback = jest.fn();

    try {
      render(
        <MemoryRouter>
          <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
        </MemoryRouter>
      );

      expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
      const rail = await screen.findByRole('complementary', { name: 'Page context' });
      expect(rail).not.toHaveClass('wiki-read__rail--collapsed');
      expect(within(rail).getByRole('status')).toHaveTextContent(/loading context/i);

      await act(async () => {
        jest.advanceTimersByTime(3000);
      });

      expect(within(rail).queryByRole('status')).not.toBeInTheDocument();
      expect(rail.querySelector('.wiki-read__infobox')).toBeInTheDocument();
      expect(rail).toHaveTextContent('Overview');
    } finally {
      window.requestAnimationFrame = originalRequestAnimationFrame;
      window.cancelAnimationFrame = originalCancelAnimationFrame;
      window.requestIdleCallback = originalRequestIdleCallback;
      window.cancelIdleCallback = originalCancelIdleCallback;
    }
  });

  it('AT-19 — renders the article before the since-last-visit banner mounts', async () => {
    window.localStorage.setItem('noeis.wiki.visit.wiki-1', JSON.stringify({
      lastViewedAt: new Date(Date.now() - 60_000).toISOString(),
      claimSnapshot: [],
      ledgerSnapshot: []
    }));

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    expect(screen.getByText('Memory compounds with review.')).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Changes since your last visit' })).not.toBeInTheDocument();

    await flushDeferredWikiReadWork();

    expect(screen.getByRole('status', { name: 'Changes since your last visit' })).toHaveTextContent('Claims added');
  });

  it('keeps pending signal state out of the page-level ambient presence', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      aiState: {
        ...page.aiState,
        health: {
          ...page.aiState.health,
          unsupportedClaims: [{ text: 'Maintenance generated a claim without usable evidence.' }],
          missingCitations: [{ text: 'One paragraph has no citation.' }]
        }
      }
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const presenceRail = await screen.findByRole('complementary', { name: 'Page context' });
    await flushDeferredWikiReadWork();
    expect(screen.queryByText(/in its current Wiki state\./)).not.toBeInTheDocument();
    expect(screen.queryByText(/as accepted knowledge/)).not.toBeInTheDocument();
    const presenceToggle = within(presenceRail).queryByRole('button', { name: /show context/i });
    if (presenceToggle) await act(async () => { fireEvent.click(presenceToggle); });
    expect(screen.queryByRole('status', { name: 'Partner status' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Maintain page' })).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Page actions' })).toBeInTheDocument();
    expect(screen.getAllByText(/Enterprise AI Memory depends on/).length).toBeGreaterThan(0);
  });

  it('hides legacy source rail cards in read mode', async () => {
    const longSnippet = [
      'This source contains a concise front-loaded passage about memory systems and recurring review.',
      'It then keeps going with low-insight maintenance output that should not dominate the read rail.',
      'The remaining diagnostic transcript is useful only on demand and should stay behind expansion.'
    ].join(' ');
    getWikiPage.mockResolvedValueOnce({
      ...page,
      sourceRefs: [
        { _id: 'source-1', title: 'Long maintenance source', snippet: longSnippet },
        { _id: 'source-2', title: 'Agent article', summary: 'Short source summary.' }
      ],
      claims: [
        { claimId: 'claim-1', text: 'Memory compounds with review.', support: 'supported', sourceRefIds: ['source-1'] },
        { claimId: 'claim-2', text: 'Agentic memory needs sources.', support: 'partial', sourceRefIds: ['source-1'] }
      ],
      citations: [{ _id: 'citation-1', sourceRefId: 'source-1' }]
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const rail = await screen.findByRole('complementary', { name: 'Page context' });
    expect(rail.querySelector('.wiki-read__source-list')).not.toBeInTheDocument();
    const references = screen.getByRole('heading', { name: 'References' }).closest('section');
    expect(within(references).getByText('Long maintenance source')).toBeInTheDocument();
  });

  it('routes article and highlight references back to internal Library provenance', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      sourceRefs: [
        {
          _id: 'source-article',
          type: 'article',
          objectId: 'article-1',
          title: 'Internal article',
          snippet: 'Article provenance.'
        },
        {
          _id: 'source-highlight',
          type: 'highlight',
          objectId: 'highlight-1',
          parentObjectId: 'article-1',
          title: 'Internal highlight',
          snippet: 'Highlight provenance.'
        },
        {
          _id: 'source-external',
          type: 'external',
          title: 'External source',
          url: 'https://example.com/source',
          snippet: 'External provenance.'
        }
      ]
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const references = (await screen.findByRole('heading', { name: 'References' })).closest('section');
    // The reference shows its words, and the Library door opens the reader at them.
    expect(within(references).getAllByRole('link', { name: 'Open in Library' })[0]).toHaveAttribute('href', buildArticlePassageHref({
      articleId: 'article-1',
      anchor: { text: 'Article provenance.', prefix: '', suffix: '', startOffsetApprox: null }
    }));
    expect(within(references).getByRole('link', { name: 'Open exact passage' })).toHaveAttribute('href', '/library?articleId=article-1&highlightId=highlight-1');
    expect(within(references).getByRole('link', { name: 'Open original' })).toHaveAttribute('href', 'https://example.com/source');
  });

  it('requires an explicit action before rebuilding a page marked as needing rebuild', async () => {
    const rebuiltPage = {
      ...page,
      aiState: {
        ...page.aiState,
        quality: { ok: true, status: 'pass', failures: [], rebuiltAutomatically: true }
      }
    };
    getWikiPage.mockResolvedValueOnce({
      ...page,
      aiState: {
        ...page.aiState,
        quality: {
          ok: false,
          status: 'needs_rebuild',
          failures: ['Article contains instructional scaffold.']
        }
      }
    });
    maintainWikiPage.mockResolvedValueOnce(rebuiltPage);

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    await flushDeferredWikiReadWork();
    expect(maintainWikiPage).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reread the sources' }));
    });
    await waitFor(() => {
      expect(maintainWikiPage).toHaveBeenCalledTimes(1);
      expect(maintainWikiPage).toHaveBeenCalledWith('wiki-1');
    });
    const reread = screen.getByRole('region', { name: 'Reread the sources' });
    await waitFor(() => expect(reread).toHaveAttribute('data-state', 'settled'));
    expect(within(reread).getByRole('button', { name: 'Reread the sources' })).toBeInTheDocument();
  });

  it('archives a page only after an explicit confirmation naming it', async () => {
    archiveWikiPage.mockResolvedValueOnce({});

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    await flushDeferredWikiReadWork();
    fireEvent.click(screen.getByText('Page tools'));

    const archiveTool = screen.getByRole('region', { name: 'Archive this Wiki page' });
    // The first press asks rather than acts, and it names the page — so the
    // wrong one of two same-titled duplicates cannot go quietly.
    fireEvent.click(within(archiveTool).getByRole('button', { name: 'Archive page' }));
    expect(archiveWikiPage).not.toHaveBeenCalled();
    expect(archiveTool).toHaveTextContent('Archive “Enterprise AI Memory”?');

    // Backing out leaves the page alone.
    fireEvent.click(within(archiveTool).getByRole('button', { name: 'Keep it' }));
    expect(archiveWikiPage).not.toHaveBeenCalled();

    fireEvent.click(within(archiveTool).getByRole('button', { name: 'Archive page' }));
    fireEvent.click(within(archiveTool).getByRole('button', { name: 'Yes, archive it' }));
    await waitFor(() => expect(archiveWikiPage).toHaveBeenCalledWith('wiki-1'));
  });

  it('says the page still holds when a reread changes nothing', async () => {
    const systemStatusControls = buildSystemStatusControls();
    const rebuiltPage = {
      ...page,
      aiState: {
        ...page.aiState,
        quality: { ok: true, status: 'pass', failures: [], rebuiltAutomatically: true }
      }
    };
    getWikiPage.mockResolvedValueOnce({
      ...page,
      aiState: {
        ...page.aiState,
        quality: {
          ok: false,
          status: 'needs_rebuild',
          failures: ['Article contains instructional scaffold.']
        }
      }
    });
    maintainWikiPage.mockResolvedValueOnce(rebuiltPage);

    renderReadView({}, { systemStatusControls });

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    await flushDeferredWikiReadWork();
    expect(maintainWikiPage).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reread the sources' }));
    });
    await waitFor(() => expect(maintainWikiPage).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(systemStatusControls.setLatestReceipt).toHaveBeenCalledWith(expect.objectContaining({
      title: 'The page still holds.',
      status: 'completed',
      href: '/wiki/read/wiki-1'
    })));
    expect(systemStatusControls.setBackgroundWork).toHaveBeenLastCalledWith(null);
  });

  it('surfaces a failed reread in system status', async () => {
    const systemStatusControls = buildSystemStatusControls();
    maintainWikiPage.mockRejectedValueOnce(new Error('maintenance failed'));

    renderReadView({}, { systemStatusControls });

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reread the sources' }));
    });

    await waitFor(() => expect(systemStatusControls.setRecoverableFailure).toHaveBeenCalledWith(expect.objectContaining({
      stage: 'Rereading the sources',
      message: 'maintenance failed',
      retryable: true,
      retry: expect.any(Function)
    })));
    expect(systemStatusControls.setBackgroundWork).toHaveBeenLastCalledWith(null);
  });

  it('explains a rejected ordinary Wiki candidate without presenting a blind retry', async () => {
    const systemStatusControls = buildSystemStatusControls();
    const rejection = new Error('The wiki candidate did not pass the quality bar.');
    rejection.code = 'WIKI_CANDIDATE_REJECTED';
    rejection.page = {
      ...page,
      title: 'Returned trusted payload should not remount the reader',
      sourceRefs: page.sourceRefs.slice(0, 1)
    };
    rejection.qualityFailures = [
      'No cited source directly addresses the page subject "Compound Interest"; add or import a source that explains the topic before rebuilding.'
    ];
    maintainWikiPage.mockRejectedValueOnce(rejection);

    renderReadView({}, { systemStatusControls });

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reread the sources' }));
    });

    const reread = screen.getByRole('region', { name: 'Reread the sources' });
    await waitFor(() => expect(reread).toHaveAttribute('data-state', 'research'));
    expect(reread).toHaveTextContent('The page is unchanged');
    expect(reread).toHaveTextContent(/directly addresses.*Compound Interest/i);
    expect(screen.queryByRole('heading', { name: 'Returned trusted payload should not remount the reader' }))
      .not.toBeInTheDocument();
    expect(systemStatusControls.setRecoverableFailure).not.toHaveBeenCalled();
    expect(systemStatusControls.setLatestReceipt).toHaveBeenCalledWith(expect.objectContaining({
      title: 'The page was not changed.',
      status: 'needs_review',
      href: '/wiki/read/wiki-1'
    }));
  });

  it('keeps an ordinary Wiki candidate rejection honest after reload while preserving the trusted article', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      title: 'Compound Interest',
      aiState: {
        ...page.aiState,
        draftStatus: 'ready',
        errorCode: '',
        candidateStatus: 'rejected',
        lastCandidateSummary: 'No cited source directly addresses compound interest.',
        sourceScopeAtDraft: 'selected_sources',
        lastCandidateSourceRefIds: ['source-1', 'source-2'],
        lastCandidateQuality: {
          ok: false,
          status: 'fail',
          failures: ['No cited source directly addresses compound interest.']
        }
      }
    });

    renderReadView();

    expect(await screen.findByRole('heading', { name: 'Compound Interest' })).toBeInTheDocument();
    const reread = screen.getByRole('region', { name: 'Reread the sources' });
    expect(reread).toHaveAttribute('data-state', 'research');
    expect(reread).toHaveTextContent('The last proposed change was not applied');
    expect(reread).toHaveTextContent('No cited source directly addresses compound interest');
    expect(within(reread).getByRole('button', { name: 'Sources unchanged' })).toBeDisabled();
    expect(reread).toHaveTextContent('Add or replace a source before trying again');
  });

  it('allows a new ordinary Wiki update after the attached source identities change', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      title: 'Compound Interest',
      aiState: {
        ...page.aiState,
        draftStatus: 'ready',
        candidateStatus: 'rejected',
        sourceScopeAtDraft: 'selected_sources',
        lastCandidateSummary: 'The previous candidate was too thin.',
        lastCandidateSourceRefIds: ['source-1']
      }
    });

    renderReadView();

    const reread = await screen.findByRole('region', { name: 'Reread the sources' });
    expect(within(reread).getByRole('button', { name: 'Reread the sources' })).toBeEnabled();
    expect(reread).not.toHaveTextContent('Add or replace a source before trying again');
  });

  it('does not claim an empty rejected scaffold is a trusted article', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      title: 'Parenting',
      body: { type: 'doc', content: [{ type: 'paragraph' }] },
      plainText: '',
      sourceRefs: page.sourceRefs,
      aiState: {
        ...page.aiState,
        draftStatus: 'error',
        candidateStatus: 'rejected',
        lastCandidateSummary: 'The candidate was not grounded tightly enough.'
      }
    });

    renderReadView();

    const reread = await screen.findByRole('region', { name: 'Reread the sources' });
    expect(reread).toHaveTextContent('There is no article yet: The candidate was not grounded tightly enough.');
    expect(reread).not.toHaveTextContent('was not applied');
  });

  it('does not expose dossier resume or discard actions on a generic entity page', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      pageType: 'entity',
      title: 'Generic company note',
      aiState: {
        ...page.aiState,
        draftStatus: 'error',
        errorCode: 'WIKI_DRAFT_STREAM_FAILED',
        lastError: 'Maintenance stopped.'
      }
    });

    renderReadView();

    expect(await screen.findByRole('heading', { name: 'Generic company note' })).toBeInTheDocument();
    expect(document.querySelector('.wiki-read--standard')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resume build' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Discard draft' })).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    });
    await waitFor(() => expect(maintainWikiPage).toHaveBeenCalledWith('wiki-1'));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Reread the sources' })).toHaveAttribute('data-state', 'settled'));
    expect(streamMaintainWikiPage).not.toHaveBeenCalled();
  });

  it('lets the reader ask Partner to reread the sources', async () => {
    const reviewedPage = {
      ...page,
      aiState: {
        ...page.aiState,
        maintenanceQualityIssues: ['Weak support for the claim.']
      },
      sourceRefs: [{ _id: 'source-1', title: 'Memory article' }, { _id: 'source-2', title: 'Second source' }],
      claims: [{ claimId: 'claim-1' }, { claimId: 'claim-2' }]
    };
    let resolveMaintenance;
    maintainWikiPage.mockImplementationOnce(() => new Promise((resolve) => {
      resolveMaintenance = resolve;
    }));
    window.matchMedia = jest.fn().mockReturnValue({ matches: true });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Enterprise AI Memory' })).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reread the sources' }));
    });

    const reread = screen.getByRole('region', { name: 'Reread the sources' });
    expect(reread).toHaveAttribute('data-state', 'working');
    expect(reread).toHaveTextContent('Rereading the sources…');
    await act(async () => {
      resolveMaintenance(reviewedPage);
    });
    await waitFor(() => expect(reread).toHaveAttribute('data-state', 'settled'));
    expect(reread).toHaveTextContent('The page still holds.');
  });

  it('shows a hover preview after the PRD 250ms delay for an internal wiki link', async () => {
    getWikiPage
      .mockResolvedValueOnce(page)
      .mockResolvedValueOnce({
        _id: 'wiki-related',
        title: 'Compounding interest',
        body: {
          type: 'doc',
          content: [{
            type: 'paragraph',
            content: [{ type: 'text', text: 'Small gains compound into durable knowledge.' }]
          }]
        },
        sourceRefs: [{ _id: 'source-1' }]
      });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const link = await screen.findByRole('link', { name: 'Compounding interest' });
    fireEvent.mouseEnter(link);
    await act(async () => {
      jest.advanceTimersByTime(249);
    });
    expect(getWikiPage).toHaveBeenCalledTimes(1);

    await act(async () => {
      jest.advanceTimersByTime(1);
    });

    await waitFor(() => {
      expect(getWikiPage).toHaveBeenCalledWith('wiki-related', { reader: 1 });
      const tooltip = screen.getByRole('tooltip');
      expect(tooltip).toHaveClass('wiki-read-link-preview');
      expect(tooltip).toHaveTextContent('Small gains compound into durable knowledge.');
      expect(tooltip).toHaveTextContent('1 source');
    });
  });

  it('keeps a wiki link hover preview open during the mouseout grace period into the preview', async () => {
    getWikiPage
      .mockResolvedValueOnce(page)
      .mockResolvedValueOnce({
        _id: 'wiki-related',
        title: 'Compounding interest',
        body: {
          type: 'doc',
          content: [{
            type: 'paragraph',
            content: [{ type: 'text', text: 'Small gains compound into durable knowledge.' }]
          }]
        },
        sourceRefs: [{ _id: 'source-1' }]
      });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const link = await screen.findByRole('link', { name: 'Compounding interest' });
    fireEvent.mouseEnter(link);
    await act(async () => {
      jest.advanceTimersByTime(250);
    });
    const tooltip = await screen.findByRole('tooltip');

    fireEvent.mouseOut(link, { relatedTarget: tooltip });
    await act(async () => {
      jest.advanceTimersByTime(150);
    });
    expect(screen.getByRole('tooltip')).toHaveTextContent('Compounding interest');

    fireEvent.mouseLeave(tooltip);
    await act(async () => {
      jest.advanceTimersByTime(99);
    });
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('keeps the Partner on the page while a citation is hovered', async () => {
    renderReadView();

    fireEvent.mouseOver(await screen.findByRole('button', { name: 'Backlink to source 1' }));
    await screen.findByRole('dialog', { name: 'Claim citations' });

    expect(mockUseNoeisSurface.mock.calls.map(([surface]) => surface?.claimId || '').filter(Boolean)).toEqual([]);
  });

  it('opens claim citation popovers from read-mode claim marks', async () => {
    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const citation = await screen.findByRole('button', { name: 'Backlink to source 1' });
    fireEvent.mouseOver(citation);

    const dialog = await screen.findByRole('dialog', { name: 'Claim citations' });
    expect(dialog).toHaveTextContent('Supported');
    expect(within(dialog).getByText('Memory article')).toBeInTheDocument();
    expect(within(dialog).getByText('Source snippet')).toBeInTheDocument();
  });

  it('opens the cited passage in Library from the claim popover', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      sourceRefs: [
        {
          _id: 'source-highlight',
          type: 'highlight',
          objectId: 'highlight-1',
          parentObjectId: 'article-1',
          title: 'Memory article',
          snippet: 'Source snippet'
        }
      ],
      claims: [
        { claimId: 'claim-1', text: 'Memory compounds with review.', support: 'supported', sourceRefIds: ['source-highlight'] }
      ]
    });

    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const citation = await screen.findByRole('button', { name: 'Backlink to source 1' });
    fireEvent.mouseOver(citation);

    const dialog = await screen.findByRole('dialog', { name: 'Claim citations' });
    expect(within(dialog).getByRole('link', { name: 'Open in Library →' })).toHaveAttribute(
      'href',
      '/library?articleId=article-1&highlightId=highlight-1'
    );
  });

  it('renders source references and round-trips between claim footnotes and the reference list', async () => {
    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const citation = await screen.findByRole('button', { name: 'Backlink to source 1' });
    expect(citation).toHaveAttribute('id', 'wiki-cite-claim-1-ref-1');
    expect(citation).toHaveAttribute('data-footnote-target', 'wiki-ref-1');

    const references = screen.getByRole('heading', { name: 'References' }).closest('section');
    expect(within(references).getByText('Memory article')).toBeInTheDocument();
    expect(within(references).getByText('Source snippet')).toBeInTheDocument();

    fireEvent.click(citation);
    const ref = document.getElementById('wiki-ref-1');
    expect(ref.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    expect(ref).toHaveClass('is-highlighted');
    expect(await screen.findByText('The source, in context')).toBeInTheDocument();
    expect(screen.getByText('You were checking')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy these words + reference' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Back to the cited line/i }));
    await waitFor(() => expect(citation).toHaveFocus());

    fireEvent.click(within(ref).getByRole('link', { name: 'Jump back to citation 1' }));
    expect(citation.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
  });

  it('lights the matching citation when you hover a footnote', async () => {
    render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );

    const citation = await screen.findByRole('button', { name: 'Backlink to source 1' });
    fireEvent.mouseOver(citation);

    expect(citation.closest('article')).toHaveClass('is-listening');
    expect(citation).toHaveClass('is-kin');
    expect(document.getElementById('wiki-ref-1')).toHaveClass('is-kin');
  });

  it('highlights a live edited paragraph and marks its table of contents section until clicked', async () => {
    const { rerender } = render(
      <MemoryRouter>
        <WikiPageReadView pageId="wiki-1" onEdit={jest.fn()} />
      </MemoryRouter>
    );
    await screen.findByRole('heading', { name: 'Core idea' });

    rerender(
      <MemoryRouter>
        <WikiPageReadView
          pageId="wiki-1"
          onEdit={jest.fn()}
          liveUpdate={{ pageId: 'wiki-1', anchorId: 'wiki-block-1' }}
        />
      </MemoryRouter>
    );
    await act(async () => {
      jest.advanceTimersByTime(20);
    });

    const paragraph = document.getElementById('wiki-block-1');
    expect(paragraph).toHaveClass('wiki-read__paragraph--recent');
    const toc = screen.getByRole('navigation', { name: 'Page sections' });
    expect(within(toc).getByLabelText('Recently updated')).toBeInTheDocument();

    fireEvent.click(within(toc).getByRole('link', { name: /Core idea/i }));
    expect(within(toc).queryByLabelText('Recently updated')).not.toBeInTheDocument();

    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    expect(paragraph).not.toHaveClass('wiki-read__paragraph--recent');
  });

  it('shows developer quickstart on GitHub repo wiki pages when data is present', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      _id: 'wiki-repo-1',
      title: 'Note-Taker-3 Repo Wiki',
      pageType: 'project',
      externalWatches: {
        githubRepo: {
          owner: 'atsokolas',
          repo: 'note-taker-3',
          status: 'active',
          lastCheckedAt: '2026-07-04T12:00:00.000Z'
        }
      },
      metadata: {
        quickstart: {
          apiRun: {
            command: 'npm run start',
            cwd: 'repository root',
            entrypoint: 'node server/server.js',
            sourceFile: 'package.json'
          },
          test: { command: 'npm run wiki:qa', cwd: 'repository root', sourceFile: 'package.json' },
          build: { command: 'CI=true npm run build', cwd: 'note-taker-ui', sourceFile: 'note-taker-ui/package.json' }
        },
        deployFrontend: 'Vercel · https://www.noeis.io',
        deployApi: 'Render · https://note-taker-3-unrg.onrender.com',
        keyPaths: ['note-taker-ui/', 'server/server.js']
      }
    });

    renderReadView({ pageId: 'wiki-repo-1' });
    await flushDeferredWikiReadWork();

    expect(screen.getByRole('region', { name: 'Developer quickstart' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'note-taker-3 — repo wiki' })).toBeInTheDocument();
    expect(screen.getByText('npm run start')).toBeInTheDocument();
    expect(screen.getByText('→ node server/server.js')).toBeInTheDocument();
    expect(screen.getByText('npm run wiki:qa')).toBeInTheDocument();
    expect(screen.getByText('server/server.js')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Track GitHub repo' })).toBeInTheDocument();
    expect(screen.getByLabelText('GitHub repository watch')).toHaveTextContent(/Page current/);
  });

  it('renders hybrid repo dossier overview navigation with stable section anchors', async () => {
    getWikiRepoComparison.mockResolvedValueOnce({
      comparison: {
        claimComparison: {
          deltas: {
            changed: [{ after: { section: 'Architecture map' } }]
          }
        }
      }
    });
    getWikiPage.mockResolvedValueOnce({
      ...page,
      _id: 'wiki-repo-2',
      title: 'note-taker-3 — repo wiki',
      pageType: 'repo',
      visibility: 'shared',
      plainText: 'Noeis is a source-backed research wiki for developers.',
      body: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Noeis is a source-backed research wiki for developers.' }] },
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'What this repo is' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'It connects Library, Think, and Wiki.' }] },
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Architecture map' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'server/routes/wikiRoutes.js owns wiki APIs.' }] },
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Open questions' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Which repos should enter the public fleet next?' }] }
        ]
      },
      externalWatches: {
        githubRepo: {
          owner: 'atsokolas',
          repo: 'note-taker-3',
          status: 'active',
          publishedHeadSha: 'a7cc281393dc2985c02a89a07d68d169ce3145b1',
          lastHeadSha: 'a7cc281393dc2985c02a89a07d68d169ce3145b1',
          buildStatus: 'idle',
          lastCheckedAt: '2026-07-12T12:00:00.000Z'
        }
      }
    });

    renderReadView({ pageId: 'wiki-repo-2', workspaceMode: true });
    await flushDeferredWikiReadWork();

    expect(screen.getByRole('region', { name: 'Repository dossier overview' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open', exact: true })).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Repository dossier quick links' })).toHaveTextContent('Architecture');
    expect(screen.getByRole('navigation', { name: 'Repository dossier quick links' })).toHaveTextContent('Open questions');
    expect(screen.getByRole('link', { name: /View repository maintenance comparison/i })).toHaveAttribute(
      'href',
      '/share/wiki/wiki-repo-2/comparison'
    );
    expect(document.getElementById('repo-section-architecture')).toBeInTheDocument();
  });

  it('does not show developer quickstart on ordinary wiki pages', async () => {
    renderReadView();
    await flushDeferredWikiReadWork();

    expect(screen.queryByRole('region', { name: 'Developer quickstart' })).not.toBeInTheDocument();
  });

  it('keeps a Library-created wiki on the ordinary source-backed reader', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      _id: 'library-wiki-1',
      title: 'A saved technical paper',
      pageType: 'source',
      status: 'draft',
      visibility: 'private',
      createdFrom: {
        type: 'article',
        objectId: 'article-123',
        label: 'A saved technical paper'
      },
      sourceRefs: [{
        _id: 'source-article-1',
        type: 'article',
        objectId: 'article-123',
        title: 'A saved technical paper',
        url: 'https://example.com/paper'
      }],
      investmentDossier: null,
      judgment: null
    });

    renderReadView({ pageId: 'library-wiki-1' });
    await flushDeferredWikiReadWork();

    expect(screen.getByRole('heading', { level: 1, name: 'A saved technical paper' })).toBeInTheDocument();
    expect(openShare()).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Reread the sources' })).toBeInTheDocument();
    expect(screen.getByText('A saved technical paper', { selector: '.wiki-read__reference-title' })).toBeInTheDocument();
    expect(screen.queryByText('This Week in AI publication')).not.toBeInTheDocument();
    expect(screen.queryByText('Decision record')).not.toBeInTheDocument();
    expect(document.querySelector('.wiki-read--research-edition')).not.toBeInTheDocument();
  });

  it('uses revision-bound Weekend Readings controls and suppresses generic sharing', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      _id: 'weekend-page-1',
      title: 'Weekend Readings — 2026-07-19 — Edition 1',
      pageType: 'log',
      status: 'draft',
      visibility: 'private',
      createdFrom: { type: 'sources', label: 'weekend-readings:user-1:2026-07-06:2026-07-19' }
    });
    renderReadView({ pageId: 'weekend-page-1' });
    await flushDeferredWikiReadWork();
    const publicationHeading = await screen.findByRole('heading', { name: 'Review the exact revision' });
    expect(publicationHeading).toBeInTheDocument();
    expect(within(publicationHeading.closest('section')).getByRole('status')).toHaveTextContent('Private draft — not public');
    expect(screen.queryByRole('region', { name: 'Share this wiki page' })).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Request review' }));
    });
    await waitFor(() => expect(requestWeekendReadingsReview).toHaveBeenCalledWith('weekend-page-1'));
    expect(await screen.findByText('Review requested — still private')).toBeInTheDocument();
  });

  it('uses the same revision-bound controls for This Week in AI', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      _id: 'this-week-in-ai-1',
      title: 'This Week in AI — 2026-07-26 — Issue 001',
      pageType: 'log',
      status: 'draft',
      visibility: 'private',
      createdFrom: { type: 'sources', label: 'this-week-in-ai:user-1:2026-07-20:2026-07-26' }
    });
    renderReadView({ pageId: 'this-week-in-ai-1' });
    await flushDeferredWikiReadWork();
    expect(await screen.findByText('This Week in AI publication')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Review the exact revision' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Share this wiki page' })).not.toBeInTheDocument();
    expect(screen.queryByText('Repository dossier')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Track GitHub repo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Wiki maintenance receipt' })).not.toBeInTheDocument();
    expect(screen.queryByText('Page status')).not.toBeInTheDocument();
    expect(document.querySelector('.wiki-read--research-edition')).toBeInTheDocument();
  });

  it('opens a claim in place on ordinary reading and leaves the accepted line alone', async () => {
    renderReadView();
    await flushDeferredWikiReadWork();

    const claim = screen.getByText('Memory compounds with review.');
    expect(claim).toHaveAttribute('data-claim-id', 'claim-1');
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const pocket = screen.getByLabelText('Opened sentence');
    expect(within(pocket).getByText('Source snippet', { selector: '.open-sentence-pocket__passage' })).toBeInTheDocument();
    const wording = within(pocket).getByLabelText('Try a narrower wording');
    await waitFor(() => expect(wording).toBeEnabled());
    fireEvent.change(wording, {
      target: { value: 'Memory compounds when we forget.' }
    });
    expect(document.querySelector('[data-claim-id="claim-1"]')).toHaveTextContent('Memory compounds with review.');
    expect(within(pocket).getByText(/The article still reads/)).toHaveTextContent('Memory compounds with review.');
  });

  it('accepts a live proposal onto the article and leaves the claim marks', async () => {
    const nextLine = 'Memory compounds when we forget.';
    acceptOpenedSentenceWording.mockImplementation(async (_id, { text }) => ({
      ...page,
      body: {
        ...page.body,
        content: page.body.content.map((node) => ({
          ...node,
          content: (node.content || []).map((child) => (
            child.marks?.some((mark) => mark.attrs?.claimId === 'claim-1')
              ? { ...child, text }
              : child
          ))
        }))
      },
      claims: page.claims.map((claim) => (
        claim.claimId === 'claim-1' ? { ...claim, text } : claim
      ))
    }));
    renderReadView();
    await flushDeferredWikiReadWork();
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const pocket = screen.getByLabelText('Opened sentence');
    const wording = within(pocket).getByLabelText('Try a narrower wording');
    await waitFor(() => expect(wording).toBeEnabled());
    fireEvent.change(wording, {
      target: { value: nextLine }
    });
    fireEvent.click(within(pocket).getByRole('button', { name: 'Propose this wording' }));
    await act(async () => {
      fireEvent.click(within(pocket).getByRole('button', { name: 'Accept this wording' }));
    });
    await waitFor(() => expect(acceptOpenedSentenceWording).toHaveBeenCalledWith('wiki-1', {
      claimId: 'claim-1',
      against: 'Memory compounds with review.',
      text: nextLine
    }));
    expect(document.querySelector('[data-claim-id="claim-1"]')).toHaveTextContent(nextLine);
    expect(document.querySelector('[data-claim-id="claim-1"]')).toHaveAttribute('data-support', 'supported');
    expect(document.querySelector('[data-claim-id="claim-1"]')).toHaveAttribute('data-citation-indexes', '1');
    expect(within(pocket).queryByText(/Proposed, not accepted/)).not.toBeInTheDocument();
    expect(within(pocket).getByText(/The article still reads/)).toHaveTextContent(nextLine);
  });

  it('previews the first sentence until a title is named', async () => {
    getWikiPage.mockResolvedValue({ ...page, title: '' });
    renderReadView();
    await flushDeferredWikiReadWork();
    const heading = await screen.findByRole('heading', { level: 1 });
    expect(heading).toHaveClass('is-unnamed');
    expect(heading).toHaveTextContent('Enterprise AI Memory depends on Compounding interest.');
    expect(document.querySelector('[data-claim-id="claim-1"]')).toHaveTextContent('Memory compounds with review.');
  });

  it('names the page from the opened wording and leaves the body', async () => {
    const named = 'Memory compounds with review.';
    updateWikiPage.mockImplementation(async (_id, patch) => ({ ...page, ...patch }));
    renderReadView();
    await flushDeferredWikiReadWork();
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const pocket = screen.getByLabelText('Opened sentence');
    await act(async () => {
      fireEvent.click(within(pocket).getByRole('button', { name: 'Make this the title' }));
    });
    await waitFor(() => expect(updateWikiPage).toHaveBeenCalledWith('wiki-1', { title: named }));
    expect(updateWikiPage).not.toHaveBeenCalledWith('wiki-1', expect.objectContaining({ body: expect.anything() }));
    expect(document.querySelector('[data-claim-id="claim-1"]')).toHaveTextContent(named);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(named);
    expect(screen.getByRole('heading', { level: 1 })).not.toHaveClass('is-unnamed');
    expect(within(pocket).queryByRole('button', { name: 'Make this the title' })).not.toBeInTheDocument();
  });

  it('keeps the title when naming is refused', async () => {
    updateWikiPage.mockRejectedValueOnce(new Error('That did not save.'));
    renderReadView();
    await flushDeferredWikiReadWork();
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const pocket = screen.getByLabelText('Opened sentence');
    await act(async () => {
      fireEvent.click(within(pocket).getByRole('button', { name: 'Make this the title' }));
    });
    await waitFor(() => expect(updateWikiPage).toHaveBeenCalledWith('wiki-1', {
      title: 'Memory compounds with review.'
    }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Enterprise AI Memory');
    expect(document.querySelector('[data-claim-id="claim-1"]')).toHaveTextContent('Memory compounds with review.');
    expect(within(pocket).getByRole('button', { name: 'Make this the title' })).toBeInTheDocument();
  });

  it('keeps the article when accept is refused as stale', async () => {
    const refusal = new Error('The article moved on. This proposal was not applied.');
    refusal.response = {
      data: { code: 'stale_claim', error: 'The article moved on. This proposal was not applied.' }
    };
    acceptOpenedSentenceWording.mockRejectedValueOnce(refusal);
    renderReadView();
    await flushDeferredWikiReadWork();
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const pocket = screen.getByLabelText('Opened sentence');
    const wording = within(pocket).getByLabelText('Try a narrower wording');
    await waitFor(() => expect(wording).toBeEnabled());
    fireEvent.change(wording, {
      target: { value: 'Memory compounds when we forget.' }
    });
    fireEvent.click(within(pocket).getByRole('button', { name: 'Propose this wording' }));
    await act(async () => {
      fireEvent.click(within(pocket).getByRole('button', { name: 'Accept this wording' }));
    });
    expect(await screen.findByText('The article moved on. This proposal was not applied.')).toBeInTheDocument();
    expect(document.querySelector('[data-claim-id="claim-1"]')).toHaveTextContent('Memory compounds with review.');
    expect(within(pocket).getByText(/Proposed, not accepted/)).toHaveTextContent('Memory compounds when we forget.');
  });

  it('does not open sentences inside the workspace composer shell', async () => {
    renderReadView({ workspaceMode: true });
    await flushDeferredWikiReadWork();

    expect(screen.getByText('Memory compounds with review.')).toHaveAttribute('data-claim-id', 'claim-1');
    expect(screen.queryByRole('button', { name: 'Open' })).not.toBeInTheDocument();
  });

  it('opens an isolated candidate preview without replacing the current page', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      aiState: { candidateStatus: 'awaiting_maintenance_acceptance' }
    });
    getWikiFirstHeadCandidate.mockResolvedValueOnce({
      kind: 'maintenance',
      revisionId: 'rev-candidate',
      candidate: {
        title: 'Proposed memory page',
        plainText: 'UNIQUE_CANDIDATE_SENTENCE about an experiment.',
        body: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'UNIQUE_CANDIDATE_SENTENCE about an experiment.' }] }]
        },
        sourceRefs: [{ _id: 'source-new', title: 'A new source' }],
        claims: [{ claimId: 'claim-9', text: 'UNIQUE_CANDIDATE_SENTENCE about an experiment.' }]
      }
    });

    renderReadView();
    await flushDeferredWikiReadWork();
    const proposal = await screen.findByRole('button', { name: /proposes .*adding 1 source\./ });
    expect(screen.getByRole('button', { name: 'Accept' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument();
    fireEvent.click(proposal);

    expect(await screen.findByText('You are reading the proposed change. The page itself is unchanged.')).toBeInTheDocument();
    expect(document.querySelector('.wiki-read__body'))
      .toHaveTextContent('UNIQUE_CANDIDATE_SENTENCE about an experiment.');
    expect(screen.getByRole('heading', { level: 1, name: 'Enterprise AI Memory' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Return to the current page' }));
    expect(await screen.findByText('Memory compounds with review.')).toBeInTheDocument();
    expect(document.querySelector('.wiki-read__body'))
      .not.toHaveTextContent('UNIQUE_CANDIDATE_SENTENCE about an experiment.');
  });

  it('opens an empty page on the draft waiting for the owner', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      claims: [],
      plainText: '',
      body: { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Competitive map' }] }] },
      aiState: { candidateStatus: 'awaiting_first_head_acceptance' }
    });
    getWikiFirstHeadCandidate.mockResolvedValue({
      kind: 'first_head',
      revisionId: 'rev-first',
      candidate: {
        title: 'Enterprise AI Memory',
        plainText: 'UNIQUE_FIRST_DRAFT_SENTENCE.',
        body: { type: 'doc', content: [{ type: 'paragraph', content: [{
          type: 'text',
          text: 'UNIQUE_FIRST_DRAFT_SENTENCE.',
          marks: [{ type: 'claim', attrs: { claimId: 'claim-9', support: 'supported', citationIndexes: [1] } }]
        }] }] },
        claims: [{ claimId: 'claim-9', text: 'UNIQUE_FIRST_DRAFT_SENTENCE.', support: 'supported' }]
      }
    });

    renderReadView();
    await flushDeferredWikiReadWork();

    expect(await screen.findByText('You are reading the proposed change. The page itself is unchanged.')).toBeInTheDocument();
    expect(document.querySelector('.wiki-read__body')).toHaveTextContent('UNIQUE_FIRST_DRAFT_SENTENCE.');
    // Nothing to compare a first draft against, so no sentence is marked changed.
    expect(document.querySelector('.wiki-read__changed-passage')).not.toBeInTheDocument();
  });

  it('keeps accept conflict-safe when the candidate is stale', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      aiState: { candidateStatus: 'awaiting_maintenance_acceptance' }
    });
    getWikiFirstHeadCandidate.mockResolvedValueOnce({
      kind: 'maintenance',
      candidate: {
        body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Proposed wording.' }] }] },
        plainText: 'Proposed wording.'
      }
    });
    const stale = new Error('stale');
    stale.response = { status: 409, data: { code: 'WIKI_RESEARCH_CANDIDATE_STALE' } };
    reviewWikiFirstHeadCandidate.mockRejectedValueOnce(stale);

    renderReadView();
    await flushDeferredWikiReadWork();
    fireEvent.click(await screen.findByRole('button', { name: /proposes/ }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Accept' })[0]);

    expect(await screen.findByText(/The current page changed after this proposal was prepared/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Memory compounds with review.')).toBeInTheDocument();
  });

  it('opens a retained historical body when the list only includes after.claims', async () => {
    listWikiRevisions.mockResolvedValue([{
      _id: 'rev-retained',
      createdAt: '2026-09-03T00:00:00.000Z',
      reason: 'Kept the earlier wording.',
      after: { claims: [{ claimId: 'claim-1', text: 'Memory compounds with review.' }] },
      before: {
        title: 'Enterprise AI Memory',
        body: {
          type: 'doc',
          content: [{
            type: 'paragraph',
            content: [{ type: 'text', text: 'UNIQUE_HISTORICAL_SENTENCE from a retained revision.' }]
          }]
        },
        claims: [{ claimId: 'claim-1', text: 'UNIQUE_HISTORICAL_SENTENCE from a retained revision.' }]
      }
    }]);

    renderReadView();
    await flushDeferredWikiReadWork();
    fireEvent.click(await screen.findByRole('button', { name: 'History' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Read this version' }));

    expect(await screen.findByText('Earlier version. These are the words as they were.')).toBeInTheDocument();
    expect(document.querySelector('.wiki-read__body'))
      .toHaveTextContent('UNIQUE_HISTORICAL_SENTENCE from a retained revision.');
    expect(document.querySelector('.wiki-read__body'))
      .not.toHaveTextContent('Memory compounds with review.');
    expect(document.querySelector('.wiki-reader-context')).not.toHaveTextContent('rev-retained');
  });

  it('opens the cited source and expands surrounding from the owned article', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      rev: 'rev-3',
      sourceRefs: [{
        _id: 'source-highlight',
        type: 'highlight',
        objectId: 'highlight-1',
        parentObjectId: 'article-1',
        title: 'Memory article',
        snippet: 'Source snippet sits here.'
      }]
    });
    api.get.mockImplementation((url) => {
      if (String(url).includes('/highlights')) {
        return Promise.resolve({
          data: [{ _id: 'highlight-1', text: 'Source snippet sits here.' }]
        });
      }
      return Promise.resolve({
        data: {
          _id: 'article-1',
          title: 'Memory article',
          content: '<p>Before the cited line. Source snippet sits here. After the cited line continues.</p>'
        }
      });
    });

    renderReadView();
    await flushDeferredWikiReadWork();
    const citation = await screen.findByRole('button', { name: 'Backlink to source 1' });
    await act(async () => {
      fireEvent.click(citation);
    });

    const context = document.querySelector('.wiki-reader-context');
    expect(context).toHaveTextContent('Memory article');
    expect(context).toHaveTextContent('passage claim-1');
    expect(context.querySelector('.wiki-reader-context__quote')).toHaveTextContent('Source snippet sits here.');
    const expand = await screen.findByRole('button', { name: 'Read a little around it' });
    fireEvent.click(expand);
    expect(context).toHaveTextContent('Before the cited line');
    expect(context).toHaveTextContent('After the cited line continues');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(context.querySelector('.wiki-reader-context__neighbor')).not.toBeInTheDocument();
    expect(context.querySelector('.wiki-reader-context__quote')).toHaveTextContent('Source snippet sits here.');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.querySelector('.wiki-reader-context')).not.toBeInTheDocument();
  });

  it('does not invent surrounding when the cited line is missing from the article', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      sourceRefs: [{
        _id: 'source-highlight',
        type: 'highlight',
        objectId: 'highlight-1',
        parentObjectId: 'article-1',
        title: 'Memory article',
        snippet: 'A similar-sounding neighbor was not attached.'
      }]
    });
    api.get.mockImplementation((url) => {
      if (String(url).includes('/highlights')) {
        return Promise.resolve({ data: [{ _id: 'highlight-1', text: 'A similar-sounding neighbor was not attached.' }] });
      }
      return Promise.resolve({
        data: {
          _id: 'article-1',
          content: '<p>Getting lost was part of the work. That is a different kind of care.</p>'
        }
      });
    });

    renderReadView();
    await flushDeferredWikiReadWork();
    const citation = await screen.findByRole('button', { name: 'Backlink to source 1' });
    await act(async () => {
      fireEvent.click(citation);
    });

    const context = document.querySelector('.wiki-reader-context');
    expect(context.querySelector('.wiki-reader-context__quote'))
      .toHaveTextContent('A similar-sounding neighbor was not attached.');
    expect(screen.getByRole('button', { name: 'No surrounding text available' })).toBeDisabled();
    expect(context).not.toHaveTextContent('Getting lost');
  });

  it('marks only last-visit changes in the page and leaves the rest visible when nothing qualifies', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      body: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{
              type: 'text',
              text: 'Memory compounds with review.',
              marks: [{
                type: 'claim',
                attrs: { claimId: 'claim-1', support: 'supported', citationIndexes: [1] }
              }]
            }]
          },
          {
            type: 'paragraph',
            content: [{
              type: 'text',
              text: 'Still here.',
              marks: [{
                type: 'claim',
                attrs: { claimId: 'claim-stable', support: 'supported', citationIndexes: [1] }
              }]
            }]
          }
        ]
      },
      claims: [
        { claimId: 'claim-1', text: 'Memory compounds with review.', support: 'supported' },
        { claimId: 'claim-stable', text: 'Still here.', support: 'supported' }
      ]
    });
    window.localStorage.setItem('noeis.wiki.visit.wiki-1', JSON.stringify({
      lastViewedAt: new Date(Date.now() - 60_000).toISOString(),
      claimSnapshot: ['still here.'],
      ledgerSnapshot: []
    }));

    renderReadView();
    await flushDeferredWikiReadWork();
    fireEvent.click(await screen.findByRole('button', { name: 'Show only what changed' }));

    expect(screen.getByText('Memory compounds with review.')).toHaveClass('wiki-read__changed-passage');
    expect(screen.getByText('Still here.')).not.toHaveClass('wiki-read__changed-passage');
    expect(document.querySelector('.wiki-read--diff-only')).toBeInTheDocument();
  });

  it('keeps a private accept reason with you, not on the page', async () => {
    getWikiPage.mockResolvedValueOnce({
      ...page,
      aiState: { candidateStatus: 'awaiting_maintenance_acceptance' }
    });
    getWikiFirstHeadCandidate.mockResolvedValueOnce({
      kind: 'maintenance',
      candidate: {
        body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Proposed wording.' }] }] },
        plainText: 'Proposed wording.'
      }
    });
    reviewWikiFirstHeadCandidate.mockResolvedValueOnce({
      page: { ...page, rev: 'rev-accepted' }
    });

    renderReadView();
    await flushDeferredWikiReadWork();
    fireEvent.click(await screen.findByRole('button', { name: 'Accept' }));

    const reason = await screen.findByLabelText('Your reason · private');
    fireEvent.change(reason, { target: { value: 'UNIQUE_PRIVATE_REASON' } });
    expect(readKept('wiki.private.wiki-1').reason)
      .toBe('UNIQUE_PRIVATE_REASON');
    expect(updateWikiPage).not.toHaveBeenCalled();
    expect(reviewWikiFirstHeadCandidate).toHaveBeenCalledWith('wiki-1', 'accept');
    expect(reviewWikiFirstHeadCandidate.mock.calls[0][1]).not.toEqual(expect.objectContaining({
      reason: 'UNIQUE_PRIVATE_REASON'
    }));
  });

});
