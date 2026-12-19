import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  useReading.mockReturnValue({ list, refresh, applyOrder: jest.fn() });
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
  fireEvent.click(screen.getByRole('button', { name: /Move Chips/ }));
  expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Up next', 'Inbox']);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Up next' }));
  expect(screen.queryByRole('menu')).toBeNull();
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(setArticlePlacement).toHaveBeenCalledWith('a', 'later');
});

test('moves the essay under the ribbon by its article ID', async () => {
  const writer = { _id: 'w', name: 'A writer', current: { articleId: 'piece', index: 1, number: 2 }, count: 3 };
  const refresh = show({ next: [{ id: 'w', title: 'An essay', writer }] });
  fireEvent.click(screen.getByRole('button', { name: /Move An essay/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Reading now' }));
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(setArticlePlacement).toHaveBeenCalledWith('piece', 'reading');
});

test('the move strip supports keyboard navigation and light dismissal', () => {
  const refresh = show({ reading: [{ id: 'a', title: 'Chips' }] });
  const trigger = screen.getByRole('button', { name: /Move Chips/ });
  fireEvent.click(trigger);
  const [next, inbox] = screen.getAllByRole('menuitem');
  expect(next).toHaveFocus();
  fireEvent.keyDown(next, { key: 'ArrowRight' });
  expect(inbox).toHaveFocus();
  fireEvent.keyDown(inbox, { key: 'Escape' });
  expect(trigger).toHaveFocus();
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(trigger);
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole('menu')).toBeNull();
  expect(refresh).not.toHaveBeenCalled();
});

test('a failed move can be retried from the same row', async () => {
  setArticlePlacement.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({});
  const refresh = show({ reading: [{ id: 'a', title: 'Chips' }] });
  const trigger = screen.getByRole('button', { name: /Move Chips/ });
  const queue = () => {
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Up next' }));
  };
  queue();
  await screen.findByText('Retry move');
  expect(refresh).not.toHaveBeenCalled();
  queue();
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(trigger).toHaveTextContent('Up next');
});

async function dragArticle(title, destination, cancel = false) {
  const handle = screen.getByText(title).closest('li').querySelector('.reading-grip');
  const previous = document.elementFromPoint;
  document.elementFromPoint = () => screen.queryByRole('heading', { name: destination }) || screen.getByText(destination);
  const pointer = (type, y) => Object.assign(new MouseEvent(type, {
    bubbles: true, clientX: 25, clientY: y, button: 0
  }), { isPrimary: true, pointerType: 'touch', pointerId: 1 });
  try {
    fireEvent(handle, pointer('pointerdown', 300));
    fireEvent(document, pointer('pointermove', 275));
    fireEvent(document, pointer('pointermove', 100));
    await waitFor(() => expect(document.querySelector('[data-receiving], [data-insert]')).toBeTruthy());
    // The pointer sensor suppresses clicks briefly after release.
    jest.useFakeTimers();
    await act(async () => {
      if (cancel) fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });
      fireEvent(document, pointer('pointerup', 100));
      jest.runOnlyPendingTimers();
    });
  } finally {
    jest.useRealTimers();
    document.elementFromPoint = previous;
  }
}

test.each(['saw', 'next'])('a single article from %s can be dragged into empty Reading now', async lane => {
  const refresh = show({ [lane]: [{ id: 'a', title: 'Essay' }] });
  await dragArticle('Essay', 'Reading now');
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(setArticlePlacement).toHaveBeenLastCalledWith('a', 'reading');
});

test.each(['reading', 'next'])('reorders %s without moving articles or downloading the whole list again', async lane => {
  const rows = [{ id: 'a', title: 'First' }, { id: 'b', title: 'Second' }, { id: 'c', title: 'Third' }];
  const refresh = show({ [lane]: rows });
  const { applyOrder } = useReading();
  setArticlePlacement.mockClear();
  await dragArticle('Third', 'Second');
  expect(orderReading).toHaveBeenLastCalledWith(lane, ['a', 'c', 'b']);
  expect(applyOrder).toHaveBeenCalledWith(lane, [rows[0], rows[2], rows[1]]);
  expect(setArticlePlacement).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
});

test('Reading now keeps the server order after a failed reorder', async () => {
  orderReading.mockRejectedValueOnce(new Error('offline'));
  const refresh = show({ reading: [{ id: 'b', title: 'Book', book: true }, { id: 'a', title: 'Essay' }] });
  fireEvent.click(screen.getByRole('button', { name: 'Reorder Essay' }));
  fireEvent.click(screen.getByRole('button', { name: 'Up' }));
  expect(await screen.findByText(/didn’t save/)).toBeVisible();
  expect(useReading().applyOrder).not.toHaveBeenCalled();
  expect(refresh).toHaveBeenCalledTimes(1);
});

test('a writer moves from an Up next volume to an article in Reading now', async () => {
  const writer = { _id: 'writer', name: 'Author', current: { articleId: 'article', index: 0, number: 1 }, count: 5 };
  show({ reading: [{ id: 'a', title: 'First' }], next: [{ id: 'writer', title: 'Essay', writer }] });
  await dragArticle('Essay', 'Reading now');
  expect(orderReading).toHaveBeenLastCalledWith('reading', ['article', 'a']);
});

test('a drop on the Up next heading inserts before the first item', async () => {
  show({ next: [{ id: 'a', title: 'Essay' }], saw: [{ id: 'b', title: 'Story' }] });
  await dragArticle('Story', 'Up next');
  await waitFor(() => expect(orderReading).toHaveBeenCalledWith('next', ['b', 'a']));
  expect(setArticlePlacement).toHaveBeenLastCalledWith('b', 'later');
});

test('keeps a saved move visible if the separate ordering request fails', async () => {
  orderReading.mockRejectedValueOnce(new Error('offline'));
  const refresh = show({ next: [{ id: 'a', title: 'Essay' }], saw: [{ id: 'b', title: 'Story' }] });
  await dragArticle('Story', 'Up next');
  expect(await screen.findByText(/Added to Up next. Drag it again/)).toBeVisible();
  expect(refresh).toHaveBeenCalledTimes(1);
});

test('cancelling a drag never moves the article', async () => {
  const refresh = show({ next: [{ id: 'a', title: 'Essay' }] });
  setArticlePlacement.mockClear();
  await dragArticle('Essay', 'Reading now', true);
  expect(setArticlePlacement).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
});

test('keyboard reordering persists the whole order, without changing length labels', async () => {
  show({ next: [{ id: 'a', title: 'Short', minutes: 15 }, { id: 'b', title: 'Long', minutes: 16 }] });
  expect(screen.getByText('Short').closest('li')).toHaveTextContent('tonight');
  expect(screen.getByText('Long').closest('li')).toHaveTextContent('this weekend');
  fireEvent.click(screen.getByRole('button', { name: 'Reorder Long' }));
  fireEvent.click(screen.getByRole('button', { name: 'Up' }));
  await waitFor(() => expect(orderReading).toHaveBeenCalledWith('next', ['b','a']));
});

test('Up next and Inbox stay reachable even when the queue is empty', () => {
  show({ saw: [{ id: 'a', title: 'A map' }] });
  for (const [name, hash] of [['Up next', '#up-next'], ['Inbox', '#inbox']]) {
    const heading = screen.getByRole('heading', { name });
    expect(heading.id).toBe(hash.slice(1));
  }
  expect(screen.getByRole('region', { name: 'Up next' })).toHaveTextContent('Add to Up next');
});
