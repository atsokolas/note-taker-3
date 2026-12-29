import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as Router from 'react-router-dom';
import { Writer } from './Writers';
import { markPieceRead, openPiece, readWriter } from '../../api/writers';

jest.mock('../../api/writers', () => ({
  readWriter: jest.fn(),
  openPiece: jest.fn(),
  markPieceRead: jest.fn(),
  turnWriter: jest.fn(),
  addWriter: jest.fn(),
  removeWriter: jest.fn()
}));

const piece = (index, more = {}) => ({ index, number: index + 1, url: `https://paulgraham.com/${index}.html`, title: `Essay ${index}`, publishedAt: null, read: false, stopped: '', minutes: null, ...more });
const volume = {
  _id: 'w1', name: 'Paul Graham', site: 'paulgraham.com', foundIn: 'index', newestFirst: false, count: 3, read: 1, done: false, foundAt: '2026-12-08T10:00:00Z',
  current: piece(1, { stopped: 'halfway through', minutes: 19 }),
  pieces: [piece(0, { read: true }), piece(1, { stopped: 'halfway through' }), piece(2)]
};

const navigate = Router.useNavigate();
const at = (element, search = '') => {
  jest.spyOn(Router, 'useSearchParams').mockReturnValue([new URLSearchParams(search), jest.fn()]);
  return render(element);
};

beforeEach(() => jest.clearAllMocks());

test('a writer opens at the ribbon: where you stopped, and every piece in order', async () => {
  readWriter.mockResolvedValue(volume);
  openPiece.mockResolvedValue('a1');
  at(<Writer id="w1" />);
  expect(await screen.findByRole('heading', { name: 'Paul Graham' })).toBeInTheDocument();
  expect(screen.getByText(/You’re halfway through\. It opens at the paragraph you last touched\./)).toBeInTheDocument();
  expect(screen.getByText(/· the ribbon is here/).closest('li')).toHaveAttribute('data-ribbon', 'true');
  expect(screen.getByRole('button', { name: 'Essay 0' }).closest('li')).toHaveAttribute('data-read', 'true');
  await userEvent.click(screen.getByRole('button', { name: 'Resume reading' }));
  expect(openPiece).toHaveBeenCalledWith('w1', 1);
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('/library?articleId=a1', { replace: false, state: { resumeReading: true } }));
});

test('from Home or the paper, ?open=next goes straight to the piece under the ribbon', async () => {
  readWriter.mockResolvedValue(volume);
  openPiece.mockResolvedValue('a1');
  at(<Writer id="w1" />, 'open=next');
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('/library?articleId=a1', { replace: true, state: { resumeReading: true } }));
  expect(openPiece).toHaveBeenCalledTimes(1);
});

test('Read next carries the previous essay through the writer redirect', async () => {
  const state = { resumeReading: true, readingTrail: ['earlier'] };
  const location = jest.spyOn(Router, 'useLocation').mockReturnValue({ state });
  readWriter.mockResolvedValue(volume);
  openPiece.mockResolvedValue('a1');
  at(<Writer id="w1" />, 'open=next');
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('/library?articleId=a1', { replace: true, state }));
  location.mockRestore();
});

test('saying you read it moves to what the server says is next', async () => {
  readWriter.mockResolvedValue(volume);
  markPieceRead.mockResolvedValue({ ...volume, read: 2, current: piece(2), pieces: [piece(0, { read: true }), piece(1, { read: true }), piece(2)] });
  at(<Writer id="w1" />);
  const read = await screen.findByRole('button', { name: 'Mark as read' });
  await act(async () => userEvent.click(read));
  expect(markPieceRead).toHaveBeenCalledWith('w1', 1);
  expect(await screen.findByRole('heading', { name: 'Essay 2' })).toBeInTheDocument();
});

test('the expanded contents open the selected essay directly', async () => {
  readWriter.mockResolvedValue(volume);
  openPiece.mockResolvedValue('a2');
  at(<Writer id="w1" />, 'piece=2');
  await waitFor(() => expect(openPiece).toHaveBeenCalledWith('w1', 2));
});
