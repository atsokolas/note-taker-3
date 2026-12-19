import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import PlacementSwitch from './PlacementSwitch';
import {
  createReturnQueueEntry,
  listReturnQueue,
  updateReturnQueueEntry
} from '../api/returnQueue';

jest.mock('../api/returnQueue', () => ({
  listReturnQueue: jest.fn(),
  createReturnQueueEntry: jest.fn(),
  updateReturnQueueEntry: jest.fn()
}));

const NOW = new Date('2026-10-01T12:00:00.000Z').getTime();

const parked = (props = {}) => render(
  <PlacementSwitch articleId="a1" placement="later" onChange={jest.fn()} now={NOW} {...props} />
);

describe('the switch', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    listReturnQueue.mockResolvedValue([]);
    createReturnQueueEntry.mockResolvedValue({ _id: 'q1', itemType: 'article', itemId: 'a1', status: 'pending' });
    updateReturnQueueEntry.mockResolvedValue({ _id: 'q1', status: 'completed' });
  });

  /* A group of toggles, not a radio group. A radio group needs a chosen
     option, which is why home had to be drawn as one — and a control claiming
     a selection when nothing is selected tells a screen reader the piece is
     nowhere. Neither pressed is a state, and it means home. */
  it('is two toggles, with at most one pressed', async () => {
    await act(async () => { parked(); });
    const group = screen.getByRole('group', { name: 'Where this sits' });
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    const toggles = within(group).getAllByRole('button').filter(b => b.hasAttribute('aria-pressed'));
    expect(toggles).toHaveLength(2);
    expect(toggles.filter(b => b.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
  });

  it('leaves both unpressed for a piece that is home', () => {
    render(<PlacementSwitch articleId="a1" placement="stream" onChange={jest.fn()} now={NOW} />);
    const group = screen.getByRole('group', { name: 'Where this sits' });
    const toggles = within(group).getAllByRole('button').filter(b => b.hasAttribute('aria-pressed'));
    expect(toggles.every(b => b.getAttribute('aria-pressed') === 'false')).toBe(true);
  });

  /* Pressing the lit pile has always sent a piece home. Nothing ever said so,
     which is why it needed a second control to spell it out. */
  it('says the way back on the pile the piece is already in', async () => {
    await act(async () => { parked({ folderName: 'Costco', asFeed: true }); });
    expect(screen.getByRole('button', { name: 'Take it back to Costco' })).toBeInTheDocument();
  });

  it('says simply home when the folder was never screened', async () => {
    await act(async () => { parked({ folderName: 'Investing', asFeed: false }); });
    expect(screen.getByRole('button', { name: 'Take it back home' })).toBeInTheDocument();
  });
});

describe('the clock cap and its strip', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    listReturnQueue.mockResolvedValue([]);
    createReturnQueueEntry.mockResolvedValue({ _id: 'q1', status: 'pending' });
    updateReturnQueueEntry.mockResolvedValue({ _id: 'q1', status: 'completed' });
  });

  it('grows a cap only while the piece is parked', async () => {
    const { rerender } = parked({ placement: 'stream' });
    expect(document.querySelector('.placement-switch__cap')).toBeNull();

    await act(async () => { rerender(<PlacementSwitch articleId="a1" placement="later" onChange={jest.fn()} now={NOW} />); });
    expect(document.querySelector('.placement-switch__cap')).not.toBeNull();
  });

  it('unfolds a strip rather than opening a modal', async () => {
    await act(async () => { parked(); });
    fireEvent.click(document.querySelector('.placement-switch__cap'));

    expect(screen.getByLabelText('When to bring it back')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('writes the promise the reader chose', async () => {
    parked();
    fireEvent.click(document.querySelector('.placement-switch__cap'));
    fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));

    await waitFor(() => expect(createReturnQueueEntry).toHaveBeenCalledWith(
      expect.objectContaining({ itemType: 'article', itemId: 'a1', cadence: null })
    ));
  });

  it('keeps a recurring promise recurring', async () => {
    parked();
    fireEvent.click(document.querySelector('.placement-switch__cap'));
    fireEvent.click(screen.getByRole('button', { name: 'Every Monday' }));

    await waitFor(() => expect(createReturnQueueEntry).toHaveBeenCalledWith(
      expect.objectContaining({ cadence: 'weekly' })
    ));
  });

  it('clears a promise without moving the piece', async () => {
    listReturnQueue.mockResolvedValue([
      { _id: 'q1', itemType: 'article', itemId: 'a1', status: 'pending', dueAt: '2026-10-06T12:00:00.000Z' }
    ]);
    parked();
    await waitFor(() => expect(document.querySelector('.placement-switch__cap').textContent).toBe('TUE'));

    fireEvent.click(document.querySelector('.placement-switch__cap'));
    fireEvent.click(screen.getByRole('button', { name: 'No clock' }));

    await waitFor(() => expect(updateReturnQueueEntry).toHaveBeenCalledWith('q1', { action: 'done' }));
  });

  it('prints the promised day in the product’s one time word', async () => {
    listReturnQueue.mockResolvedValue([
      { _id: 'q1', itemType: 'article', itemId: 'a1', status: 'pending', dueAt: '2026-11-01T12:00:00.000Z' }
    ]);
    parked();
    await waitFor(() => expect(document.querySelector('.placement-switch__cap').textContent).toBe('NOV 1'));
  });

  it('says the same thing Keep says when the write does not land', async () => {
    createReturnQueueEntry.mockRejectedValue(new Error('nope'));
    parked();
    fireEvent.click(document.querySelector('.placement-switch__cap'));
    fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('That did not save.');
  });
});
