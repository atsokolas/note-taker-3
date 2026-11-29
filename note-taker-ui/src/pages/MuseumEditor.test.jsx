import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { saveMuseum } from '../api/museum';
import MuseumEditor from './MuseumEditor';
import useOwnMuseum from '../components/museum/useOwnMuseum';

jest.mock('../components/museum/useOwnMuseum', () => jest.fn());
jest.mock('../components/museum/HangInMuseum', () => () => null);
jest.mock('../api/museum', () => ({ rehang: jest.fn(), saveMuseum: jest.fn() }));

const hamming = { accession: '2026.1', own: false, passage: 'Work on the important problems.', why: '', title: 'You and Your Research', author: 'Richard Hamming', medium: 'Talk', year: '1986', room: '', ledTo: [], url: '', reviewedAt: null };
const wall = (pieces) => ({ museum: { name: '', handle: '', intro: '', open: false, retired: [], pieces }, kept: [] });
const paint = (own) => {
  useOwnMuseum.mockReturnValue(own);
  return render(<MemoryRouter><MuseumEditor /></MemoryRouter>);
};

test('an empty wall offers no door to visitors yet, only its settings to save', () => {
  paint(wall([]));
  expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Open the wall' })).not.toBeInTheDocument();
});

test('a wall with a piece on it can be opened to visitors', () => {
  paint(wall([hamming]));
  expect(screen.getByRole('button', { name: 'Open the wall' })).toHaveAccessibleDescription(/Anyone with the address.*individual piece links offline/);
});

test('the owner can close the saved public wall without submitting a draft address', async () => {
  const own = wall([hamming]);
  own.museum = { ...own.museum, open: true, name: 'Reading room', handle: 'reading-room' };
  saveMuseum.mockResolvedValue({});
  const { rerender } = paint(own);
  fireEvent.click(screen.getByText('Wall settings · Open to visitors'));
  expect(screen.getByRole('link', { name: 'Open visitor page' })).toHaveAttribute('href', '/museum/reading-room');
  fireEvent.change(screen.getByRole('textbox', { name: 'Address' }), { target: { value: 'Unsubmitted address!' } });
  fireEvent.click(screen.getByRole('button', { name: 'Close the wall' }));
  expect(await screen.findByText('Wall closed. Its public links no longer open.')).toBeInTheDocument();
  expect(saveMuseum).toHaveBeenCalledWith({ open: false });
  useOwnMuseum.mockReturnValue({ ...own, museum: { ...own.museum, open: false } });
  rerender(<MemoryRouter><MuseumEditor /></MemoryRouter>);
  expect(screen.getByText('Wall settings · Private')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Open visitor page' })).not.toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Address' })).toHaveValue('Unsubmitted address!');
});
