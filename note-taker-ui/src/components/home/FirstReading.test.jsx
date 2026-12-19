import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { importPastedText, importPastedUrl } from '../../api/imports';
import TourContext from '../../tour/TourContext';
import FirstReading from './FirstReading';

jest.mock('../../api/imports', () => ({ importPastedText: jest.fn(), importPastedUrl: jest.fn() }));
const article = { _id: 'a', title: 'Chosen' };
const setup = () => {
  const saved = jest.fn();
  const reads = ['One', 'Two', 'Three', 'Four'].map(title => ({ title, id: title, minutes: 1 }));
  render(<MemoryRouter><TourContext.Provider value={{ saved }}>
    <FirstReading reads={reads} />
  </TourContext.Provider></MemoryRouter>);
  return saved;
};
const paste = value => fireEvent.change(screen.getByRole('textbox'), { target: { value } });
const save = () => fireEvent.click(screen.getByText('Save →'));

beforeEach(() => jest.clearAllMocks());

it('offers a direct import link and only saves the read chosen from the next three', async () => {
  const saved = setup();
  expect(screen.getByRole('link', { name: 'Import' })).toHaveAttribute('href', '/library/import');
  fireEvent.click(screen.getByText(/More reads/));
  expect(importPastedText).not.toHaveBeenCalled();
  importPastedText.mockResolvedValueOnce({ article });
  fireEvent.click(screen.getByText('Four'));
  await waitFor(() => expect(saved).toHaveBeenCalledWith('/library?articleId=a', article, 'Saved to Library'));
  expect(importPastedText).toHaveBeenCalledWith({ shortReadId: 'Four' });
});

it('keeps mixed prose and links intact, including after a lost response', async () => {
  Object.defineProperty(window, 'crypto', { configurable: true, value: { randomUUID: () => 'retry-id' } });
  const saved = setup();
  const text = 'An idea.\n\nSee https://example.com/ and compare.';
  paste(text);
  importPastedText.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({ article });
  save();
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.getByRole('textbox')).toHaveValue(text);
  expect(saved).not.toHaveBeenCalled();
  save();
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect(importPastedUrl).not.toHaveBeenCalled();
  expect(importPastedText).toHaveBeenCalledWith(expect.objectContaining({ text, captureId: 'retry-id' }));
  expect(importPastedText.mock.calls[0]).toEqual(importPastedText.mock.calls[1]);
});

it('opens an existing link with an accurate receipt', async () => {
  const saved = setup();
  importPastedUrl.mockResolvedValueOnce({ article, existing: true });
  paste('example.com');
  save();
  await waitFor(() => expect(saved).toHaveBeenCalledWith('/library?articleId=a', article, 'Already in Library'));
  expect(importPastedUrl).toHaveBeenCalledWith({ url: 'https://example.com/' });
});
