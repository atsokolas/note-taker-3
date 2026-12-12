import React from 'react';
import { render, screen } from '@testing-library/react';
import * as router from 'react-router-dom';
import { getPublicWikiPage } from '../api/wiki';
import SharedJudgments from './SharedJudgments';

jest.mock('../api/wiki', () => ({ getPublicWikiPage: jest.fn() }));
const id = n => String(n).padStart(24, '0');
afterEach(() => { jest.restoreAllMocks(); jest.clearAllMocks(); });

it('opens bounded public casebooks only and drops revoked, incomplete and duplicate entries', async () => {
  jest.spyOn(router, 'useLocation').mockReturnValue({ hash: '#' + [id(1), id(1), 'invalid', id(2), id(3), id(4), id(5), id(6)].join(',') });
  getPublicWikiPage.mockRejectedValue(new Error('revoked')).mockResolvedValueOnce({
    page: { body: 'unrelated body' },
    casebook: { claim: { bornAt: '2026-01-01', text: 'The claim.' }, criterion: 'The test.',
      verdicts: [{ label: 'Older verdict', recordedAt: '2025-12-01' }, { label: 'Held up', recordedAt: '2026-12-01' }] }
  }).mockResolvedValueOnce({ casebook: { claim: { text: 'No test', bornAt: '2026-01-01' } } });
  render(<SharedJudgments />);
  expect(await screen.findByText('The claim.')).toHaveAttribute('href', '/share/wiki/' + id(1));
  expect(screen.getByText('The test.')).toBeVisible();
  expect(screen.getByText('Held up')).toBeVisible();
  expect(screen.queryByText(/Older verdict|unrelated body|No test/)).toBeNull();
  expect(getPublicWikiPage.mock.calls).toEqual([1, 2, 3, 4, 5].map(n => [id(n), { ledger: true }]));
});

it('gives an unavailable page with no share action when every link is private', async () => {
  jest.spyOn(router, 'useLocation').mockReturnValue({ hash: '#' + id(1) });
  getPublicWikiPage.mockRejectedValue(new Error('not available'));
  render(<SharedJudgments />);
  expect(await screen.findByText('This share is unavailable.')).toBeInTheDocument();
  expect(screen.queryByText('Copy page link')).toBeNull();
});
