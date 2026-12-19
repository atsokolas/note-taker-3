import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { setArticlePlacement } from '../../api/articles';
import { orderReading } from '../../api/readingRoom';
import { useReading } from './readingModel';
import Reading from './Reading';

jest.mock('../../api/readingRoom', () => ({ orderReading: jest.fn() }));
jest.mock('../../api/articles', () => ({ setArticlePlacement: jest.fn() }));
jest.mock('./readingModel', () => ({ ...jest.requireActual('./readingModel'), useReading: jest.fn() }));

const show = data => {
  const refresh = jest.fn();
  const list = { reading: [], next: [], saw: [], finished: [], shortMinutes: 15, sawDays: 30, ...data };
  useReading.mockReturnValue({ list, refresh });
  render(<MemoryRouter><Reading /></MemoryRouter>);
  return refresh;
};

test('a first paste is visible before there is anything to read', () => {
  show({});
  expect(screen.getByText(/Paste a link above/)).toBeVisible();
  expect(screen.queryByText('Inbox')).toBeNull();
});

test.each([['Add to Up next', 'later'], ['Reading now', 'reading'], ['Archive', 'stream']])('%s saves a decision and refreshes the pile', async (name, placement) => {
  const refresh = show({ saw: [{ id: 'a', title: 'A map', age: 28/30, via: 'Chrome' }] });
  expect(screen.getByText('A map').closest('li')).toHaveAttribute('data-fading');
  fireEvent.click(screen.getByRole('button', { name }));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(setArticlePlacement).toHaveBeenCalledWith('a', placement);
});

test('moves a partly read article back to Up next', async () => {
  const refresh = show({ reading: [{ id: 'a', title: 'Chips', ratio: .33, left: 7 }] });
  const menu = screen.getByRole('combobox', { name: /Move Chips/ });
  fireEvent.change(menu, { target: { value: 'later' } });
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(setArticlePlacement).toHaveBeenCalledWith('a', 'later');
});

test('moves the essay under the ribbon by its article ID', async () => {
  const writer = { _id: 'w', name: 'A writer', current: { articleId: 'piece', index: 1, number: 2 }, count: 3 };
  const refresh = show({ next: [{ id: 'w', title: 'An essay', writer }] });
  fireEvent.change(screen.getByRole('combobox', { name: /Move An essay/ }), { target: { value: 'reading' } });
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(setArticlePlacement).toHaveBeenCalledWith('piece', 'reading');
});

test('keyboard reordering persists the whole order, without changing length labels', async () => {
  show({ next: [{ id: 'a', title: 'Short', minutes: 15 }, { id: 'b', title: 'Long', minutes: 16 }] });
  expect(screen.getByText('Short').closest('li')).toHaveTextContent('tonight');
  expect(screen.getByText('Long').closest('li')).toHaveTextContent('this weekend');
  fireEvent.click(screen.getByRole('button', { name: 'Move Long' }));
  fireEvent.click(screen.getByRole('button', { name: 'Up' }));
  await waitFor(() => expect(orderReading).toHaveBeenCalledWith(['b','a']));
});

test('Up next and Inbox stay reachable even when the queue is empty', () => {
  show({ saw: [{ id: 'a', title: 'A map' }] });
  for (const [name, hash] of [['Up next', '#up-next'], ['Inbox', '#inbox']]) {
    const heading = screen.getByRole('heading', { name });
    expect(heading.id).toBe(hash.slice(1));
  }
  expect(screen.getByRole('region', { name: 'Up next' })).toHaveTextContent('Add to Up next');
});
