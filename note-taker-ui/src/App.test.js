import { render, screen } from '@testing-library/react';
import App, { isPublicPage, isPublicSharePath } from './App';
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

jest.mock('./onboarding/FirstRunGate', () => () => null);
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
  const { container } = render(<App />);
  expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
  expect(container.querySelector('.app-shell-new')).toBeNull();
});

test.each([
  ['/data-integrations?source=readwise&readwise=connected#readwise', '/connections?source=readwise&readwise=connected#readwise'],
  ['/data-integrations?source=readwise', '/connections?source=readwise#sources'],
  ['/integrations', '/integrations'],
  ['/connections', '/connections']
])('opens Connections from %s without losing the return parameters', async (path, destination) => {
  hasUsableStoredToken.mockReturnValue(true);
  window.history.replaceState({}, '', path);
  const { container } = render(<App />);
  expect(await screen.findByRole('heading', { name: 'Connections fixture' })).toBeInTheDocument();
  expect(container.querySelector('.app-shell-new')).toBeInTheDocument();
  expect(window.location.pathname + window.location.search + window.location.hash).toBe(destination);
});
