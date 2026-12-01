import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import SaveMark, { SLOW_SAVE_MS } from './SaveMark';

describe('SaveMark', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('says nothing while a save is under way or done', () => {
    const view = render(<SaveMark pending savedAt="2026-12-01T00:42:00.000Z" />);
    expect(screen.getByRole('status')).toHaveTextContent('');
    view.rerender(<SaveMark savedAt="2026-12-01T00:42:00.000Z" />);
    expect(screen.getByRole('status')).toHaveTextContent('');
    expect(screen.getByRole('status')).toHaveAttribute('title', expect.stringMatching(/^Saved at /));
  });

  it('speaks at once when a save failed, with a way to save now', () => {
    const onSave = jest.fn();
    render(<SaveMark pending trouble="Not saved" onSave={onSave} />);
    expect(screen.getByRole('status')).toHaveTextContent('Not saved');
    fireEvent.click(screen.getByRole('button', { name: 'Save now' }));
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('mentions unsent words only once the hand has rested', () => {
    render(<><textarea aria-label="Writing" /><SaveMark pending /></>);
    act(() => { jest.advanceTimersByTime(SLOW_SAVE_MS - 1000); });
    fireEvent.input(screen.getByLabelText('Writing'));
    act(() => { jest.advanceTimersByTime(SLOW_SAVE_MS - 1000); });
    expect(screen.getByRole('status')).toHaveTextContent('');
    act(() => { jest.advanceTimersByTime(1000); });
    expect(screen.getByRole('status')).toHaveTextContent('Not synced yet');
  });

  it('saves now on ⌘S or Ctrl+S instead of saving the web page', () => {
    const onSave = jest.fn();
    render(<SaveMark onSave={onSave} />);
    fireEvent.keyDown(document, { key: 's', metaKey: true });
    fireEvent.keyDown(document, { key: 'S', ctrlKey: true });
    fireEvent.keyDown(document, { key: 's' });
    expect(onSave).toHaveBeenCalledTimes(2);
  });
});
