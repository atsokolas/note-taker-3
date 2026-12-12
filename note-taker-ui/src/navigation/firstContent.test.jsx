import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { FirstPage, useBackgroundReady, useFirstContent } from './firstContent';

function Page({ visible }) {
  useFirstContent(visible);
  return <div>{useBackgroundReady() ? 'ready' : 'waiting'}</div>;
}

const visit = visible => <FirstPage><Page visible={visible} /></FirstPage>;

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

test('background work waits for content and a paint, only on the first navigation', () => {
  const { rerender } = render(visit(false));
  act(() => { jest.advanceTimersByTime(1000); });
  rerender(visit(true));
  expect(screen.getByText('waiting')).toBeInTheDocument();
  act(() => { jest.advanceTimersByTime(300); });
  expect(screen.getByText('ready')).toBeInTheDocument();
  rerender(visit(false));
  expect(screen.getByText('ready')).toBeInTheDocument();
});

test('a missing or stalled page cannot suppress a warning indefinitely', () => {
  const { unmount } = render(visit(false));
  act(() => { jest.advanceTimersByTime(3000); });
  expect(screen.getByText('ready')).toBeInTheDocument();
  unmount();
  const next = render(visit(true));
  next.unmount();
  expect(jest.getTimerCount()).toBe(0);
});
