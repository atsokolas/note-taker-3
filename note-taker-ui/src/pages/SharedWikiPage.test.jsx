import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as router from 'react-router-dom';
import SharedWikiPage, {
  buildSharedWikiSchema,
  isPublicCompanyDossierPage,
  isPublicRepoWikiPage,
  publicRepoGitHubLabel,
  publicRepoPublishedHead,
  splitPublicCompanyBrief
} from './SharedWikiPage';
import { adoptPublicWikiPage, getPublicWikiComparison, getPublicWikiPage } from '../api/wiki';
import { trackSharedWikiAdoptClicked, trackSharedWikiViewed } from '../utils/marketingAnalytics';
import { PUBLIC_PROOF_PRIVACY_STATEMENT } from '../utils/maintenanceProof';

jest.mock('../api/wiki', () => ({
  adoptPublicWikiPage: jest.fn(),
  followPublicCasebook: jest.fn(),
  forkPublicCasebook: jest.fn(),
  getPublicWikiPage: jest.fn(),
  getPublicWikiComparison: jest.fn()
}));

jest.mock('../utils/marketingAnalytics', () => ({
  trackSharedWikiAdoptClicked: jest.fn(),
  trackSharedWikiViewed: jest.fn()
}));

const mockParams = (idOrSlug) => {
  jest.spyOn(router, 'useParams').mockReturnValue({ idOrSlug });
};

describe('SharedWikiPage', () => {
  let navigate;

  beforeEach(() => {
    jest.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    navigate = jest.fn();
    adoptPublicWikiPage.mockReset();
    getPublicWikiPage.mockReset();
    getPublicWikiComparison.mockReset();
    getPublicWikiComparison.mockRejectedValue({ response: { status: 404 } });
    trackSharedWikiViewed.mockReset();
    trackSharedWikiAdoptClicked.mockReset();
    mockParams('opportunity-cost');
    jest.spyOn(router, 'useNavigate').mockReturnValue(navigate);
    jest.spyOn(router, 'useLocation').mockReturnValue({
      pathname: '/share/wiki/opportunity-cost',
      search: '',
      hash: '',
      state: null,
      key: 'test'
    });
  });

  it('renders a shared wiki page for public readers', async () => {
    getPublicWikiPage.mockResolvedValue({
      page: {
        _id: 'wiki-1',
        title: 'Opportunity Cost',
        visibility: 'shared',
        updatedAt: '2026-06-08T12:00:00.000Z',
        lastReviewedAt: '2026-06-08T12:00:00.000Z',
        maintenanceProof: {
          clock: { type: 'reading', label: 'Reading and source events' },
          currentThrough: { label: 'Reader article synced Jun 7, 2026', at: '2026-06-07T00:00:00.000Z' },
          lastReviewedAt: '2026-06-08T12:00:00.000Z',
          latestMaterialEvent: {
            type: 'reading',
            summary: 'Accepted reading refresh',
            at: '2026-06-07T12:00:00.000Z'
          },
          sourceCount: 1,
          claimCount: 2
        },
        sourceRefs: [{
          _id: 'source-1',
          title: 'Munger notes',
          url: 'https://example.com/munger',
          snippet: 'A cited source.'
        }],
        body: {
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Opportunity cost frames tradeoffs.' }] },
            { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Evidence' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'The evidence section is public.' }] },
            {
              type: 'paragraph',
              content: [{
                type: 'text',
                text: 'Private neighbor',
                marks: [{ type: 'wikiLink', attrs: { pageId: 'wiki-private', title: 'Private neighbor' } }]
              }]
            }
          ]
        }
      }
    });

    const { unmount } = render(<SharedWikiPage />);

    await waitFor(() => expect(getPublicWikiPage).toHaveBeenCalledWith('opportunity-cost'));
    expect(document.documentElement).toHaveClass('noeis-public-share');
    expect(document.body).toHaveClass('noeis-public-share');
    expect(await screen.findByRole('heading', { name: 'Opportunity Cost' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Public page ready: citations included, private source notes withheld.');
    expect(screen.getByText('Current through')).toBeInTheDocument();
    expect(screen.getByText('Reader article synced Jun 7, 2026')).toBeInTheDocument();
    expect(screen.getByText('Accepted reading refresh · Jun 7, 2026')).toBeInTheDocument();
    expect(screen.getByLabelText('Adopt shared wiki')).toHaveTextContent(/every public source they cite comes into your Library/i);
    expect(screen.getAllByText('Opportunity cost frames tradeoffs.')).toHaveLength(1);
    expect(screen.getByRole('region', { name: 'References' })).toBeInTheDocument();
    expect(screen.getByText(PUBLIC_PROOF_PRIVACY_STATEMENT)).toBeInTheDocument();
    const adoptCta = screen.getByRole('button', { name: 'Add to my library' });
    expect(adoptCta).toHaveClass('shared-wiki-page__adopt-cta');
    expect(adoptCta.className).not.toMatch(/ui-quiet-button/);
    expect(screen.getByRole('link', { name: 'Munger notes' })).toHaveAttribute('href', 'https://example.com/munger');
    expect(screen.queryByRole('link', { name: 'Private neighbor' })).not.toBeInTheDocument();
    expect(screen.getByText('Private neighbor')).toHaveClass('wiki-internal-link--static');
    expect(screen.getByRole('link', { name: 'Open Noeis' })).toHaveAttribute('href', '/');
    await waitFor(() => expect(document.title).toBe('Opportunity Cost · Shared Wiki · Noeis'));
    expect(document.head.querySelector('meta[name="description"]')).toHaveAttribute(
      'content',
      'Opportunity cost frames tradeoffs.'
    );
    expect(document.head.querySelector('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://www.noeis.io/share/wiki/opportunity-cost'
    );
    expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'index,follow');
    const schema = JSON.parse(document.getElementById('seo-schema').textContent);
    expect(schema).toEqual(expect.objectContaining({
      '@type': 'Article',
      name: 'Opportunity Cost',
      mainEntityOfPage: 'https://www.noeis.io/share/wiki/opportunity-cost',
      dateReviewed: '2026-06-08T12:00:00.000Z'
    }));
    expect(schema.citation).toEqual([
      expect.objectContaining({
        '@type': 'CreativeWork',
        name: 'Munger notes',
        url: 'https://example.com/munger'
      })
    ]);
    expect(trackSharedWikiViewed).toHaveBeenCalledWith(expect.objectContaining({
      page: '/share/wiki/opportunity-cost',
      title: 'Opportunity Cost',
      sourceCount: 1
    }));
    unmount();
    expect(document.body).not.toHaveClass('noeis-public-share');
    expect(document.documentElement).not.toHaveClass('noeis-public-share');
  });

  it('does not open a private sentence pocket on a public share, even with a stored draft', async () => {
    window.localStorage.setItem('noeis.open-sentence.wiki-1.opened', 'claim-1');
    window.localStorage.setItem('noeis.open-sentence.wiki-1.claim-1', JSON.stringify({
      id: 'claim-1',
      originalText: 'Opportunity cost frames tradeoffs.',
      provisionalText: 'a private draft',
      question: 'Does the public page leak this?',
      status: 'open'
    }));
    getPublicWikiPage.mockResolvedValue({
      page: {
        _id: 'wiki-1',
        title: 'Opportunity Cost',
        visibility: 'shared',
        body: {
          type: 'doc',
          content: [{
            type: 'paragraph',
            content: [{
              type: 'text',
              text: 'Opportunity cost frames tradeoffs.',
              marks: [{
                type: 'claim',
                attrs: { claimId: 'claim-1', citationIndexes: [1] }
              }]
            }]
          }]
        },
        claims: [{ claimId: 'claim-1', text: 'Opportunity cost frames tradeoffs.' }],
        sourceRefs: [{
          _id: 'source-1',
          title: 'Munger notes',
          snippet: 'A cited source.'
        }]
      }
    });

    render(<SharedWikiPage />);

    expect(await screen.findByRole('heading', { name: 'Opportunity Cost' })).toBeInTheDocument();
    expect(screen.getAllByText('Opportunity cost frames tradeoffs.').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Open', exact: true })).not.toBeInTheDocument();
    expect(document.querySelector('.open-sentence')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Try a narrower wording')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Carry this out' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Let two contributions meet' })).not.toBeInTheDocument();
    expect(screen.queryByText('a private draft')).not.toBeInTheDocument();
  });

  it('uses the compact investor-first shell for public SEC company dossiers', async () => {
    getPublicWikiPage.mockResolvedValue({
      page: {
        _id: 'nvidia-dossier',
        title: 'NVIDIA dossier',
        visibility: 'shared',
        maintenanceProof: {
          clock: { type: 'sec_edgar', label: 'SEC filings' },
          currentThrough: { label: 'Q1 filing', at: '2026-05-20T00:00:00.000Z' },
          lastReviewedAt: '2026-07-20T00:00:00.000Z',
          sourceCount: 45,
          claimCount: 50
        },
        sourceCount: 45,
        claimCount: 50,
        body: {
          type: 'doc',
          content: [
            { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Investor brief' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'Current judgment appears once.' }] }
          ]
        },
        sourceRefs: []
      }
    });

    const { container } = render(<SharedWikiPage />);

    expect(await screen.findByRole('heading', { name: 'NVIDIA dossier' })).toBeInTheDocument();
    expect(container.querySelector('.shared-wiki-page')).toHaveClass('is-company-dossier');
    expect(screen.getAllByText('Current judgment appears once.')).toHaveLength(1);
    const investorBrief = screen.getByLabelText('Investor brief');
    const adoption = screen.getByLabelText('Adopt shared wiki');
    expect(investorBrief.compareDocumentPosition(adoption) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText('Sources')).not.toBeInTheDocument();
    expect(screen.queryByText('Claims')).not.toBeInTheDocument();
    expect(screen.getByText('45 sources')).toBeInTheDocument();
    expect(screen.getByText('50 claims')).toBeInTheDocument();
  });

  it('renders every public reference and makes claim citations navigate to their target', async () => {
    const sourceRefs = Array.from({ length: 30 }, (_, index) => ({
      _id: `source-${index + 1}`,
      title: `Source ${index + 1}`,
      url: `https://example.com/source-${index + 1}`
    }));
    sourceRefs[29].snippet = 'A precise public excerpt, with its wording intact.';
    const body = makeClaim => ({
      type: 'paragraph',
      content: [{
        type: 'text',
        text: makeClaim,
        marks: [{ type: 'claim', attrs: { claimId: 'claim-30', citationIndexes: [30] } }]
      }]
    });
    getPublicWikiPage.mockResolvedValue({
      page: {
        _id: 'wiki-citations',
        title: 'Citation navigation',
        visibility: 'shared',
        sourceRefs,
        body: {
          type: 'doc',
          content: [body('The first use of the source.'), body('The second use of the source.')]
        }
      }
    });

    const location = router.useLocation();
    const { rerender } = render(<SharedWikiPage />);

    const [, citation] = await screen.findAllByRole('button', { name: 'Backlink to source 30' });
    expect(document.getElementById('wiki-ref-30')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Source 30' })).toHaveAttribute('href', 'https://example.com/source-30');

    fireEvent.click(citation);

    const address = '#public-citation/opportunity-cost/wiki-cite-claim-30-ref-30/1';
    const state = { publicCitation: { returnKey: location.key, scope: 'opportunity-cost' } };
    expect(navigate).toHaveBeenCalledWith({ pathname: location.pathname, search: '', hash: address }, { state, replace: false });
    router.useLocation.mockReturnValue({ ...location, hash: address, key: 'citation', state });
    rerender(<SharedWikiPage />);
    const evidence = screen.getByRole('region', { name: 'Cited evidence' });
    expect(evidence).toHaveFocus();
    expect(evidence.querySelector('mark')).toHaveTextContent(sourceRefs[29].snippet);
    expect(evidence).toHaveTextContent('The second use of the source.');

    fireEvent.click(screen.getByRole('button', { name: 'Back to claim' }));
    expect(navigate).toHaveBeenLastCalledWith(-1);
    router.useLocation.mockReturnValue(location);
    rerender(<SharedWikiPage />);
    expect(screen.getByText('The second use of the source.')).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Back to claim' })).not.toBeInTheDocument();
  });

  it('sends logged-out readers through auth with a return-to adoption URL', async () => {
    getPublicWikiPage.mockResolvedValue({
      page: {
        _id: 'wiki-1',
        title: 'Opportunity Cost',
        visibility: 'shared',
        body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Shared page.' }] }] },
        sourceRefs: []
      }
    });

    render(<SharedWikiPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Add to my library' }));

    expect(trackSharedWikiAdoptClicked).toHaveBeenCalledWith(expect.objectContaining({
      page: '/share/wiki/opportunity-cost',
      title: 'Opportunity Cost'
    }));
    expect(adoptPublicWikiPage).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('auth_return_to')).toBe('/share/wiki/opportunity-cost?adopt=1');
    expect(navigate).toHaveBeenCalledWith('/register');
  });

  it('renders Weekend Readings as an immutable narrative artifact with public provenance', async () => {
    getPublicWikiPage.mockResolvedValue({
      page: {
        artifactType: 'weekend_readings',
        title: 'Weekend Readings — 2026-07-19 — Edition 1',
        slug: 'weekend-readings-2026-07-19',
        authorLabel: 'Athan Tsokolas',
        visibility: 'shared',
        status: 'published',
        publication: {
          approvedRevisionId: 'revision-public-1',
          publishedAt: '2026-07-19T12:10:00.000Z'
        },
        body: {
          type: 'doc',
          content: [
            { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Editorial note' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'Qualification durability is the central pressure in this edition.' }] },
            { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Thesis evidence' }] },
            {
              type: 'heading',
              attrs: { level: 3 },
              content: [{
                type: 'text',
                text: 'Primary filing',
                marks: [{ type: 'link', attrs: { href: 'https://example.com/filing' } }]
              }]
            },
            { type: 'paragraph', content: [{ type: 'text', text: 'It tests the demand premise with primary evidence.' }] }
          ]
        },
        sourceRefs: [{
          title: 'Primary filing',
          url: 'https://example.com/filing',
          snippet: 'It tests the demand premise with primary evidence.',
          readingRole: 'thesis_evidence',
          publicRelationship: 'The durability of service economics.'
        }]
      }
    });

    const { container } = render(<SharedWikiPage />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Weekend Readings — 2026-07-19 — Edition 1' })).toBeInTheDocument();
    expect(screen.getByText('Athan Tsokolas — researched and maintained with Noeis')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Primary filing' })).toHaveLength(2);
    expect(screen.queryByLabelText('Adopt shared wiki')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add to my library' })).not.toBeInTheDocument();
    expect(screen.queryByText(PUBLIC_PROOF_PRIVACY_STATEMENT)).not.toBeInTheDocument();
    expect(container.querySelectorAll('h1')).toHaveLength(1);
    expect(container.textContent).not.toContain('FORBIDDEN_PRIVATE_SENTINEL');
    const schema = JSON.parse(document.getElementById('seo-schema').textContent);
    expect(schema.author).toEqual({ '@type': 'Person', name: 'Athan Tsokolas' });
    expect(schema.datePublished).toBe('2026-07-19T12:10:00.000Z');
  });

  it('renders This Week in AI through the immutable research-edition reader', async () => {
    getPublicWikiPage.mockResolvedValue({
      page: {
        artifactType: 'this_week_in_ai',
        title: 'This Week in AI — 2026-07-26 — Issue 001',
        slug: 'this-week-in-ai-2026-07-26-issue-001',
        authorLabel: 'Athan Tsokolas',
        visibility: 'shared',
        status: 'published',
        publication: {
          approvedRevisionId: 'revision-ai-1',
          publishedAt: '2026-07-27T12:00:00.000Z'
        },
        body: {
          type: 'doc',
          content: [
            { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'This week’s judgment' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'Controlled utilization is becoming an independent frontier.' }] },
            {
              type: 'heading',
              attrs: { level: 3 },
              content: [{
                type: 'text',
                text: 'The Regression Tax',
                marks: [{ type: 'link', attrs: { href: 'https://arxiv.org/abs/2607.22520' } }]
              }]
            }
          ]
        },
        sourceRefs: [{
          title: 'The Regression Tax',
          url: 'https://arxiv.org/abs/2607.22520',
          snippet: 'Skills can break tasks the baseline solved.',
          readingRole: 'counterevidence'
        }]
      }
    });

    render(<SharedWikiPage />);

    expect(await screen.findByRole('heading', { level: 1, name: 'This Week in AI — 2026-07-26 — Issue 001' })).toBeInTheDocument();
    expect(screen.getByText('This Week in AI')).toBeInTheDocument();
    expect(screen.getByText('Athan Tsokolas — researched and maintained with Noeis')).toBeInTheDocument();
    expect(screen.queryByLabelText('Adopt shared wiki')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add to my library' })).not.toBeInTheDocument();
  });

  it('adopts shared pages for signed-in readers and opens the private copy', async () => {
    localStorage.setItem('token', 'test-token');
    getPublicWikiPage.mockResolvedValue({
      page: {
        _id: 'wiki-1',
        title: 'Opportunity Cost',
        visibility: 'shared',
        body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Shared page.' }] }] },
        sourceRefs: []
      }
    });
    adoptPublicWikiPage.mockResolvedValue({
      page: { _id: 'adopted-1', title: 'Opportunity Cost' }
    });

    render(<SharedWikiPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Add to my library' }));

    expect(trackSharedWikiAdoptClicked).toHaveBeenCalledWith(expect.objectContaining({
      page: '/share/wiki/opportunity-cost',
      title: 'Opportunity Cost'
    }));
    await waitFor(() => expect(adoptPublicWikiPage).toHaveBeenCalledWith('opportunity-cost'));
    expect(navigate).toHaveBeenCalledWith('/wiki/workspace?page=adopted-1', { replace: true });
  });

  it('auto-adopts after auth redirects back with adopt state', async () => {
    localStorage.setItem('token', 'test-token');
    jest.spyOn(router, 'useLocation').mockReturnValue({
      pathname: '/share/wiki/opportunity-cost',
      search: '?adopt=1',
      hash: '',
      state: null,
      key: 'test'
    });
    getPublicWikiPage.mockResolvedValue({
      page: {
        _id: 'wiki-1',
        title: 'Opportunity Cost',
        visibility: 'shared',
        body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Shared page.' }] }] },
        sourceRefs: []
      }
    });
    adoptPublicWikiPage.mockResolvedValue({
      page: { _id: 'adopted-2', title: 'Opportunity Cost' }
    });

    render(<SharedWikiPage />);

    await waitFor(() => expect(adoptPublicWikiPage).toHaveBeenCalledWith('opportunity-cost'));
    expect(navigate).toHaveBeenCalledWith('/welcome?took=adopted-2', { replace: true });
  });

  it('omits misleading maintenance copy when optional proof fields are absent', async () => {
    getPublicWikiPage.mockResolvedValue({
      page: {
        _id: 'wiki-1',
        title: 'Opportunity Cost',
        visibility: 'shared',
        lastReviewedAt: '2026-06-08T12:00:00.000Z',
        updatedAt: '2026-06-09T12:00:00.000Z',
        maintenanceProof: {
          clock: { type: 'reading', label: 'Reading and source events' },
          lastReviewedAt: '2026-06-08T12:00:00.000Z',
          sourceCount: 1,
          claimCount: 2
        },
        body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Shared page.' }] }] },
        sourceRefs: []
      }
    });

    render(<SharedWikiPage />);

    expect(await screen.findByRole('heading', { name: 'Opportunity Cost' })).toBeInTheDocument();
    expect(screen.getByText('No accepted maintenance event yet')).toBeInTheDocument();
    expect(screen.queryByText(/Updated Jun 9, 2026/i)).not.toBeInTheDocument();
  });

  it('offers public browsing when the public endpoint returns 404', async () => {
    getPublicWikiPage.mockRejectedValue({ response: { status: 404 } });

    render(<SharedWikiPage />);

    expect(await screen.findByRole('heading', { name: 'This share is unavailable.' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse public Wikis' })).toHaveAttribute('href', '/examples');
    expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex,follow');
    expect(document.getElementById('seo-schema')).not.toBeInTheDocument();
  });

  it('links to the public repository comparison only when the comparison exists', async () => {
    mockParams('noeis-repo');
    jest.spyOn(router, 'useLocation').mockReturnValue({
      pathname: '/share/wiki/noeis-repo',
      search: '',
      hash: '',
      state: null,
      key: 'test'
    });
    getPublicWikiPage.mockResolvedValue({
      page: {
        _id: 'repo-1',
        title: 'Atsokolas/Note-Taker-3 Repo Wiki',
        visibility: 'shared',
        maintenanceProof: {
          clock: { type: 'github', label: 'GitHub default-branch and release monitoring' },
          currentThrough: { label: 'Commit a7cc281', at: '2026-07-10T18:00:00.000Z' },
          lastReviewedAt: '2026-07-10T18:00:00.000Z',
          latestMaterialEvent: {
            type: 'maintenance',
            summary: 'Rewrote the provider tool-search contract from changed source paths.',
            at: '2026-07-10T18:00:00.000Z'
          },
          sourceCount: 12,
          claimCount: 67
        },
        body: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Repo dossier.' }] }]
        },
        sourceRefs: []
      }
    });
    getPublicWikiComparison.mockResolvedValue({
      comparison: {
        version: 1,
        repository: { owner: 'atsokolas', repo: 'note-taker-3' },
        baseline: { headSha: '4cbdac0' },
        current: { publishedHeadSha: 'a7cc281', observedHeadSha: '91ab3f2' },
        repositoryChanges: { added: [], changed: [], removed: [] },
        claimComparison: { counts: { preserved: 67 }, deltas: { preserved: [] } },
        rejectedCandidates: [],
        staticWikiErrors: [],
        supportingRefs: []
      }
    });

    render(<SharedWikiPage />);

    const link = await screen.findByRole('link', { name: /View repository maintenance comparison/i });
    expect(link).toHaveAttribute('href', '/share/wiki/noeis-repo/comparison');
    expect(screen.getByText(/Rewrote the provider tool-search contract from changed source paths/i)).toBeInTheDocument();
    expect(getPublicWikiComparison).toHaveBeenCalledWith('noeis-repo');
  });

  it('does not show a comparison link for non-repo shared pages', async () => {
    getPublicWikiPage.mockResolvedValue({
      page: {
        _id: 'wiki-1',
        title: 'Opportunity Cost',
        visibility: 'shared',
        maintenanceProof: {
          clock: { type: 'reading', label: 'Reading' },
          lastReviewedAt: '2026-06-08T12:00:00.000Z'
        },
        body: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Concept page.' }] }]
        },
        sourceRefs: []
      }
    });

    render(<SharedWikiPage />);
    await screen.findByRole('heading', { name: 'Opportunity Cost' });
    expect(screen.queryByRole('link', { name: /View repository maintenance comparison/i })).not.toBeInTheDocument();
    expect(getPublicWikiComparison).not.toHaveBeenCalled();
  });

  it('renders hybrid repo dossier overview, section nav, and stable anchors from the public envelope', async () => {
    mockParams('noeis-repo');
    jest.spyOn(router, 'useLocation').mockReturnValue({
      pathname: '/share/wiki/noeis-repo',
      search: '',
      hash: '',
      state: null,
      key: 'test'
    });
    getPublicWikiPage.mockResolvedValue({
      page: {
        _id: 'repo-1',
        slug: 'noeis-repo',
        title: 'atsokolas/note-taker-3 Repo Wiki',
        pageType: 'repo',
        visibility: 'shared',
        wordCount: 1200,
        maintenanceProof: {
          clock: { type: 'github', label: 'GitHub default-branch and release monitoring' },
          currentThrough: {
            label: 'Commit a7cc281',
            at: '2026-07-10T18:00:00.000Z',
            ref: 'https://github.com/atsokolas/note-taker-3/commit/a7cc281393dc2985c02a89a07d68d169ce3145b1'
          },
          lastReviewedAt: '2026-07-10T18:00:00.000Z',
          sourceCount: 12,
          claimCount: 67
        },
        body: {
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Noeis is a source-backed research wiki for developers.' }] },
            { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'What this repo is' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'It connects Library, Think, and Wiki.' }] },
            { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Architecture map' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'server/routes/wikiRoutes.js owns wiki APIs.' }] },
            { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Open questions' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'Which repos should enter the public fleet next?' }] },
            {
              type: 'paragraph',
              content: [{
                type: 'text',
                text: 'Private architecture note',
                marks: [{ type: 'wikiLink', attrs: { pageId: 'private-repo-note', title: 'Private architecture note' } }]
              }]
            }
          ]
        },
        sourceRefs: []
      }
    });
    getPublicWikiComparison.mockResolvedValue({
      comparison: {
        claimComparison: {
          deltas: {
            changed: [{ after: { section: 'Architecture map' } }]
          }
        }
      }
    });

    render(<SharedWikiPage />);

    expect(await screen.findByRole('region', { name: 'Repository dossier overview' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'note-taker-3 — repo wiki' })).toBeInTheDocument();
    expect(screen.getByText('atsokolas/note-taker-3')).toBeInTheDocument();
    expect(screen.getByText('a7cc281')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Repository dossier quick links' })).toHaveTextContent('Architecture');
    expect(screen.getByRole('navigation', { name: 'Repository dossier quick links' })).toHaveTextContent('Open questions');
    expect(screen.getByRole('complementary', { name: 'Repository dossier contents' })).toHaveTextContent('Overview');
    expect(document.getElementById('repo-section-architecture')).toBeInTheDocument();
    expect(screen.getByText(/All sections are expanded below/i)).toBeInTheDocument();
    const disclosureSections = Array.from(document.querySelectorAll('details.wiki-read__repo-dossier-section'));
    expect(disclosureSections).toHaveLength(3);
    expect(disclosureSections.every(section => section.hasAttribute('open'))).toBe(true);
    expect(screen.getAllByText('Expanded')).toHaveLength(3);
    await waitFor(() => {
      expect(screen.getByRole('link', { name: /View repository maintenance comparison/i })).toBeInTheDocument();
    });
    expect(screen.getByText(PUBLIC_PROOF_PRIVACY_STATEMENT)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Private architecture note' })).not.toBeInTheDocument();
    expect(screen.getByText('Private architecture note')).toHaveClass('wiki-internal-link--static');
    expect(screen.queryByText('Shared wiki')).not.toBeInTheDocument();
  });

  it('does not leak authenticated-only fields when they appear on the transport payload', async () => {
    getPublicWikiPage.mockResolvedValue({
      page: {
        _id: 'repo-leak-test',
        title: 'note-taker-3 — repo wiki',
        pageType: 'repo',
        visibility: 'shared',
        maintenanceProof: {
          clock: { type: 'github', label: 'GitHub default-branch and release monitoring' },
          currentThrough: {
            label: 'Commit deadbeef',
            ref: 'https://github.com/atsokolas/note-taker-3/commit/deadbeef'
          }
        },
        externalWatches: {
          githubRepo: {
            owner: 'secret-owner',
            repo: 'secret-repo',
            errorMessage: 'FORBIDDEN_WATCH_ERROR',
            candidateHeadSha: 'FORBIDDEN_CANDIDATE_SHA'
          }
        },
        claims: [{ claimId: 'FORBIDDEN_CLAIM_123', text: 'secret claim body' }],
        notes: 'FORBIDDEN_NOTES_FIELD',
        highlights: [{ text: 'FORBIDDEN_HIGHLIGHT_TEXT' }],
        backlinks: [{ title: 'FORBIDDEN_BACKLINK_TITLE' }],
        discussions: [{ text: 'FORBIDDEN_DISCUSSION_TEXT' }],
        aiState: { maintenanceSummary: 'FORBIDDEN_AGENT_STATE_SUMMARY' },
        body: {
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Public repo overview paragraph.' }] },
            { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'What this repo is' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'Public section copy only.' }] }
          ]
        },
        sourceRefs: [{
          _id: 'FORBIDDEN_SOURCE_ID',
          title: 'Public reference title',
          url: 'https://example.com/public-ref'
        }]
      }
    });

    const { container } = render(<SharedWikiPage />);
    await screen.findByRole('region', { name: 'Repository dossier overview' });

    const rendered = container.textContent || '';
    const denylist = [
      'FORBIDDEN_WATCH_ERROR',
      'FORBIDDEN_CANDIDATE_SHA',
      'FORBIDDEN_CLAIM_123',
      'secret claim body',
      'FORBIDDEN_NOTES_FIELD',
      'FORBIDDEN_HIGHLIGHT_TEXT',
      'FORBIDDEN_BACKLINK_TITLE',
      'FORBIDDEN_DISCUSSION_TEXT',
      'FORBIDDEN_AGENT_STATE_SUMMARY',
      'FORBIDDEN_SOURCE_ID',
      'secret-owner',
      'secret-repo',
      'externalWatches'
    ];
    denylist.forEach(token => expect(rendered).not.toContain(token));
    expect(screen.getByRole('link', { name: 'Public reference title' })).toBeInTheDocument();
  });
});

describe('public repo dossier helpers', () => {
  it('detects repo dossiers from public-safe envelope fields only', () => {
    expect(isPublicRepoWikiPage({
      githubRepo: { owner: 'atsokolas', repo: 'note-taker-3' }
    })).toBe(true);
    expect(isPublicRepoWikiPage({
      pageType: 'repo',
      maintenanceProof: { clock: { type: 'github' } }
    })).toBe(true);
    expect(isPublicRepoWikiPage({
      title: 'Margin of Safety',
      maintenanceProof: { clock: { type: 'reading' } }
    })).toBe(false);
  });

  it('detects company dossiers only from the public SEC clock', () => {
    expect(isPublicCompanyDossierPage({
      maintenanceProof: { clock: { type: 'sec_edgar' } }
    })).toBe(true);
    expect(isPublicCompanyDossierPage({
      title: 'NVIDIA dossier',
      maintenanceProof: { clock: { type: 'reading' } }
    })).toBe(false);
  });

  it('derives GitHub slug from public maintenance proof refs', () => {
    expect(publicRepoGitHubLabel({
      githubRepo: { owner: 'OpenAI', repo: 'openai-agents-js', fullName: 'OpenAI/openai-agents-js' }
    })).toBe('OpenAI/openai-agents-js');
    expect(publicRepoGitHubLabel({
      title: 'Fallback title',
      maintenanceProof: {
        currentThrough: {
          ref: 'https://github.com/atsokolas/note-taker-3/commit/a7cc281'
        }
      }
    })).toBe('atsokolas/note-taker-3');
  });

  it('uses the accepted published head from the explicit public envelope', () => {
    expect(publicRepoPublishedHead({
      githubRepo: { publishedHeadSha: 'ABC1234567890' },
      maintenanceProof: { currentThrough: { label: 'Commit fallback1' } }
    })).toBe('ABC1234');
  });
});

describe('public company dossier helpers', () => {
  it('extracts the opening investor brief without duplicating it in the remainder', () => {
    const body = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Investor brief' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Current judgment.' }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Five questions' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Question one.' }] }
      ]
    };

    const split = splitPublicCompanyBrief(body);
    expect(split.brief.content).toHaveLength(2);
    expect(split.remainder.content).toHaveLength(2);
    expect(split.brief.content[0].content[0].text).toBe('Investor brief');
    expect(split.remainder.content[0].content[0].text).toBe('Five questions');
  });
});

describe('buildSharedWikiSchema', () => {
  it('builds CreativeWork schema with public citations', () => {
    const schema = buildSharedWikiSchema({
      canonicalPath: '/share/wiki/opportunity-cost',
      description: 'Opportunity cost frames tradeoffs.',
      wordCount: 120,
      sourceCount: 1,
      claimCount: 2,
      page: {
        title: 'Opportunity Cost',
        lastReviewedAt: '2026-06-08T12:00:00.000Z',
        updatedAt: '2026-06-08T12:00:00.000Z',
        maintenanceProof: {
          lastReviewedAt: '2026-06-08T12:00:00.000Z'
        },
        sourceRefs: [
          { title: 'Munger notes', url: 'https://example.com/munger' }
        ]
      }
    });

    expect(schema).toEqual(expect.objectContaining({
      '@context': 'https://schema.org',
      '@type': 'Article',
      name: 'Opportunity Cost',
      url: 'https://www.noeis.io/share/wiki/opportunity-cost',
      wordCount: 120,
      isAccessibleForFree: true
    }));
    expect(schema.citation).toEqual([
      expect.objectContaining({
        '@type': 'CreativeWork',
        name: 'Munger notes',
        url: 'https://example.com/munger'
      })
    ]);
    expect(schema.keywords).toEqual(expect.arrayContaining([
      'source-grounded research',
      'public source references',
      'evidence-backed claims'
    ]));
  });
});

describe('public casebook share', () => {
  let navigate;

  beforeEach(() => {
    jest.restoreAllMocks();
    localStorage.clear();
    navigate = jest.fn();
    getPublicWikiPage.mockReset();
    getPublicWikiComparison.mockReset();
    getPublicWikiComparison.mockRejectedValue({ response: { status: 404 } });
    mockParams('compute-stays-scarce');
    jest.spyOn(router, 'useNavigate').mockReturnValue(navigate);
    jest.spyOn(router, 'useLocation').mockReturnValue({
      pathname: '/share/wiki/compute-stays-scarce',
      search: '',
      hash: '',
      state: null,
      key: 'test'
    });
  });

  it('renders a sealed public casebook without wiki vanity chrome', async () => {
    getPublicWikiPage.mockResolvedValue({
      page: {
        _id: 'wiki-1',
        title: 'Compute stays scarce',
        visibility: 'shared',
        body: { type: 'doc', content: [] }
      },
      casebook: {
        kind: 'casebook',
        claim: { text: 'Compute stays scarce through 2027.', bornAt: '2026-01-15T12:00:00.000Z' },
        evidence: [{ title: 'DOE capacity report', url: 'https://example.com/doe-capacity' }],
        lineage: {
          origin: { title: 'The first compute case', slug: 'first-compute', action: 'fork' },
          branches: []
        },
        seal: { signature: 'deadbeef', hash: 'abc', signedAt: '2026-08-31T12:00:00.000Z' }
      }
    });

    render(<SharedWikiPage />);

    expect(await screen.findByRole('heading', { name: 'Compute stays scarce through 2027.' })).toBeInTheDocument();
    expect(screen.getByText('Public casebook')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Follow' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fork' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Adopt' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Adopt shared wiki')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Wiki page metrics')).not.toBeInTheDocument();
    expect(screen.queryByText(/followers/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'DOE capacity report' })).toHaveAttribute('href', 'https://example.com/doe-capacity');
  });
});
