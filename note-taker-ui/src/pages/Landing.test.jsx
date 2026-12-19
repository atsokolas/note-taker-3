import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import Landing from './Landing';
import { getPublicWikiCollection } from '../api/wiki';
import { trackMarketingCta } from '../utils/marketingAnalytics';
import HOME from '../seo/homeCopy.json';

jest.mock('react-router-dom', () => {
  const { TextDecoder, TextEncoder } = require('node:util');
  global.TextDecoder = TextDecoder;
  global.TextEncoder = TextEncoder;
  return jest.requireActual('react-router');
});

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

  it('opens Sign in in place and leaves modified clicks to the browser', () => {
    render(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<p>Login form</p>} />
        </Routes>
      </MemoryRouter>
    );
    const link = screen.getByRole('link', { name: 'Sign in' });
    const defaults = [];
    const capture = event => { defaults.push(event.defaultPrevented); event.preventDefault(); };
    document.addEventListener('click', capture);
    try {
      fireEvent.click(link, { metaKey: true });
      fireEvent.click(link, { ctrlKey: true });
      fireEvent.click(link);
    } finally {
      document.removeEventListener('click', capture);
    }
    expect(defaults).toEqual([false, false, true]);
    expect(screen.getByText('Login form')).toBeInTheDocument();
    expect(trackMarketingCta).not.toHaveBeenCalled();
  });

  it('says what Noeis is, shows a page of it, and offers one way in', () => {
    open();
    expect(screen.getByRole('heading', { level: 1, name: HOME.headline })).toBeInTheDocument();
    expect(screen.getByText(HOME.lede)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: HOME.evidenceCta.title })).toBeInTheDocument();
    HOME.statements.forEach(({ title }) => expect(screen.getByText(title)).toBeInTheDocument());
    HOME.sources.forEach(({ title, passage }, index) => {
      const id = 'passage-' + (index + 1);
      expect(screen.getByText(passage).closest('section')).toHaveAttribute('id', id);
      expect(screen.getByRole('link', { name: 'Return to ' + title })).toHaveAttribute('href', '#' + id);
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
    expect(getPublicWikiCollection).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(HOME.more));
    expect(await screen.findByText(claim)).toBeInTheDocument();
    expect(screen.getByText(`“${snippet}”`)).toBeInTheDocument();
    expect(screen.queryByText('Uncited text.')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Read the original source' })).toHaveAttribute('href', 'https://classics.mit.edu/Aristotle/physics.1.i.html');
  });

  it('opens account setup straight from Get started', () => {
    open();
    const [start, closing] = within(screen.getByRole('main')).getAllByRole('link', { name: HOME.primaryCta.label });
    expect(closing.getAttribute('href')).toMatch(/^\/register\?via=marketing&entry=home&cta=closing/);
    expect(start.getAttribute('href')).toMatch(/^\/register\?via=marketing&entry=home&cta=hero/);
    fireEvent.click(start);
    expect(trackMarketingCta).toHaveBeenCalledWith(expect.objectContaining({ page: 'home', cta: 'hero' }));
  });
});
