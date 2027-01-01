import React, { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SealedGuess from './SealedGuess';
import { breakSeal, sealArticle } from '../../api/articleReadingState';

jest.mock('../../api/articleReadingState', () => ({ sealArticle: jest.fn(), breakSeal: jest.fn() }));

const sealedAt = '2026-12-21T21:14:00Z';

test('a sealed guess shows only when it was sealed, then names its hits, its misses and your surprises', async () => {
  sealArticle.mockResolvedValue({ sealedAt, openedAt: null });
  breakSeal.mockResolvedValue({
    sealedAt,
    openedAt: '2026-12-21T22:00:00Z',
    guesses: [{ text: 'Some books are to be tasted.', hit: true }, { text: 'Reading maketh a full man.', hit: false }],
    surprises: ['Histories make men wise.'],
    surprisesThisYear: 41
  });
  render(<SealedGuess articleId="a1" contentRef={createRef()} />);

  expect(await screen.findByText(/when you first opened this/)).toBeInTheDocument();
  expect(screen.queryByText(/Some books/)).not.toBeInTheDocument();
  expect(sealArticle).toHaveBeenCalledWith('a1');

  await userEvent.click(screen.getByText('Break the seal'));
  expect(breakSeal).toHaveBeenCalledWith('a1');
  expect(await screen.findByText(/It knew 1 of 2\. What it didn’t see coming is where you’re changing\./)).toBeInTheDocument();
  expect(screen.getByText('It guessed this')).toBeInTheDocument();
  expect(screen.getByText('It thought you’d mark this')).toBeInTheDocument();
  expect(screen.getByText(/Histories make men wise/).closest('li')).toHaveClass('is-surprise');
  expect(screen.getByText(/this year: 41/)).toBeInTheDocument();
});

test('no seal, nothing at the foot of the piece', async () => {
  sealArticle.mockResolvedValue(null);
  const { container } = render(<SealedGuess articleId="a2" contentRef={createRef()} />);
  await screen.findByText(() => true).catch(() => {});
  expect(container).toBeEmptyDOMElement();
});
