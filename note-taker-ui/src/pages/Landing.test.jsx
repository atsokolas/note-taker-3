import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import Landing from './Landing';
import { getPublicWikiCollection } from '../api/wiki';
import { trackMarketingCta } from '../utils/marketingAnalytics';
import HOME from '../seo/homeCopy.json';

jest.mock('../api/wiki', () => ({ getPublicWikiCollection: jest.fn() }));

jest.mock('../utils/marketingAnalytics', () => ({
  trackMarketingCta: jest.fn()
}));

describe('Landing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getPublicWikiCollection.mockResolvedValue({});
  });

  const open = () => render(
    <MemoryRouter initialEntries={['/']}>
      <Landing />
    </MemoryRouter>
  );

  it('says what Noeis is, shows a page of it, and offers one way in', () => {
    open();
    expect(screen.getByRole('heading', { level: 1, name: HOME.headline })).toBeInTheDocument();
    expect(screen.getByText(HOME.lede)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: HOME.evidenceCta.title })).toBeInTheDocument();
    HOME.statements.forEach(({ title, copy }) => {
      expect(screen.getByText(title)).toBeInTheDocument();
      expect(screen.getByText(copy)).toBeInTheDocument();
    });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    expect(screen.getByRole('link', { name: HOME.evidenceCta.label })).toHaveAttribute('href', HOME.evidenceCta.href);
  });

  it('shows the exact public excerpt from the featured claim and keeps its original source', async () => {
    const claim = 'A claim from the public Wiki.';
    const snippet = 'For we do not think that we know a thing until we are acquainted with its primary conditions or first principles';
    getPublicWikiCollection.mockResolvedValue({
      collection: { name: 'Mental Models', pages: [{
        _id: 'starter:mental-models:first-principles-thinking',
        title: HOME.evidenceCta.title,
        body: { content: [
          { type: 'heading', content: [{ text: HOME.evidenceCta.title }] },
          { type: 'paragraph', content: [{ text: claim, marks: [{ type: 'claim', attrs: { citationIndexes: [2] } }] }] }
        ] },
        sourceRefs: [
          { title: 'Other source', snippet: 'Uncited text.', url: 'https://example.com' },
          { title: 'Physics, Book I', snippet, url: 'https://classics.mit.edu/Aristotle/physics.1.i.html' }
        ]
      }] }
    });
    open();
    expect(await screen.findByText(claim)).toBeInTheDocument();
    expect(screen.getByText(`“${snippet}”`)).toBeInTheDocument();
    expect(screen.queryByText('Uncited text.')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Read the original source' })).toHaveAttribute('href', 'https://classics.mit.edu/Aristotle/physics.1.i.html');
  });

  it('opens account setup straight from Get started', () => {
    open();
    const start = within(screen.getByRole('main')).getByRole('link', { name: HOME.primaryCta.label });
    expect(start.getAttribute('href')).toMatch(/^\/register\?via=marketing&entry=home&cta=hero/);
    fireEvent.click(start);
    expect(trackMarketingCta).toHaveBeenCalledWith(expect.objectContaining({ page: 'home', cta: 'hero' }));
  });
});
