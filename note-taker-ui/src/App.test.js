import { render, screen } from '@testing-library/react';
import App from './Entry';
import { isPublicPage, isPublicSharePath } from './App';
import { hasUsableStoredToken } from './api';

jest.mock('react-router-dom', () => {
  const { TextDecoder, TextEncoder } = require('node:util');
  global.TextDecoder = TextDecoder;
  global.TextEncoder = TextEncoder;
  return jest.requireActual('react-router');
});

jest.mock('axios', () => ({
  create: () => ({
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
    interceptors: {
      request: { use: jest.fn() },
      response: { use: jest.fn() }
    }
  })
}));

jest.mock('./api', () => ({
  clearStoredTokens: jest.fn(),
  hasUsableStoredToken: jest.fn(() => false)
}));

jest.mock('./api/uiSettings', () => ({
  fetchUiSettings: jest.fn(() => Promise.resolve({})),
  saveUiSettings: jest.fn(() => Promise.resolve({}))
}));

jest.mock('./utils/marketingAnalytics', () => ({
  trackMarketingEvent: jest.fn()
}));

jest.mock('@vercel/analytics/react', () => ({
  Analytics: () => null
}), { virtual: true });

jest.mock('@vercel/analytics', () => ({
  track: jest.fn()
}), { virtual: true });

jest.mock('./pages/Forum', () => () => <main>Forum fixture</main>);
jest.mock('./pages/Integrations', () => () => <h1>Connections fixture</h1>);
jest.mock('./pages/SharedWikiPage', () => () => <h1>Shared wiki fixture</h1>);
jest.mock('./pages/SharedQuestion', () => () => <h1>Shared question fixture</h1>);

beforeEach(() => {
  hasUsableStoredToken.mockReturnValue(false);
  window.history.pushState({}, '', '/');
});

test('renders without crashing', () => {
  const { container } = render(<App />);
  expect(container).toBeTruthy();
});

test('retains a protected deep link through the sign-in entry', async () => {
  const destination = '/editions/issue?item=story&source=1#note';
  window.history.replaceState({}, '', destination);
  render(<App />);
  expect(await screen.findByRole('textbox', { name: 'Username' })).toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Public navigation' })).toBeNull();
  expect(sessionStorage.getItem('auth_return_to')).toBe(destination);
  sessionStorage.removeItem('auth_return_to');
});

test('treats shared routes as public even when auth is available', () => {
  expect(isPublicSharePath('/share/wiki/example-page')).toBe(true);
  expect(isPublicSharePath('/share/wiki/collection/mental-models')).toBe(true);
  expect(isPublicSharePath('/share/concepts/opportunity-cost')).toBe(true);
  expect(isPublicSharePath('/share/notebooks/essay-slug')).toBe(true);
  expect(isPublicSharePath('/share/volumes/volume-slug')).toBe(true);
  expect(isPublicSharePath('/museum/athan/2016.1')).toBe(true);
  expect(isPublicSharePath('/museum')).toBe(false);
  expect(isPublicSharePath('/wiki/workspace')).toBe(false);
});

test.each(['/forum?view=new', '/forum/a-discussion', '/forum/share/article/reading'])(
  'keeps the workspace and active Forum link for members at %s', async path => {
    hasUsableStoredToken.mockReturnValue(true);
    window.history.replaceState({}, '', path);
    render(<App />);
    expect(await screen.findByText('Forum fixture')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Forum' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
  }
);

test.each(['/forum', '/forum/a-discussion'])('lets visitors read %s without workspace navigation', async path => {
  window.history.replaceState({}, '', path);
  render(<App />);
  expect(await screen.findByText('Forum fixture')).toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Primary navigation' })).toBeNull();
});

test('draws pages that read the same signed in or out from one tree', () => {
  expect(isPublicPage('/privacy')).toBe(true);
  expect(isPublicPage('/terms')).toBe(true);
  expect(isPublicPage('/support')).toBe(true);
  expect(isPublicPage('/guides')).toBe(true);
  expect(isPublicPage('/design-preview/open-sentence')).toBe(true);
  expect(isPublicPage('/share/concepts/opportunity-cost')).toBe(true);
  expect(isPublicPage('/library')).toBe(false);
});

test.each([
  ['/share/wiki/published', 'Shared wiki fixture'],
  ['/share/questions/published', 'Shared question fixture']
])('keeps %s outside the authenticated shell', async (path, heading) => {
  hasUsableStoredToken.mockReturnValue(true);
  window.history.replaceState({}, '', path);
  render(<App />);
  expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Primary navigation' })).toBeNull();
});

test.each([
  ['/data-integrations?source=readwise&readwise=connected#readwise', '/connections?source=readwise&readwise=connected#readwise'],
  ['/data-integrations?source=readwise', '/connections?source=readwise#sources'],
  ['/integrations', '/integrations'],
  ['/connections', '/connections']
])('opens Connections from %s without losing the return parameters', async (path, destination) => {
  hasUsableStoredToken.mockReturnValue(true);
  window.history.replaceState({}, '', path);
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Connections fixture' })).toBeInTheDocument();
  expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeInTheDocument();
  expect(window.location.pathname + window.location.search + window.location.hash).toBe(destination);
});
