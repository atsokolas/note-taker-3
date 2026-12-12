import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { fetchTourState, updateTourState } from '../api/tourApi';
import TourProvider, { useTour } from './TourProvider';

jest.mock('../api/tourApi', () => ({ fetchTourState: jest.fn(), updateTourState: jest.fn() }));

const visit = () => renderHook(useTour, { wrapper: ({ children }) => <TourProvider>{children}</TourProvider> });
const account = id => localStorage.setItem('token', 'test.' + btoa(JSON.stringify({ id })) + '.test');
afterEach(() => localStorage.clear());

test('a closed guide waits for resume, then uses the step reached on another device', async () => {
  account('one');
  const page = visit();
  expect(fetchTourState).not.toHaveBeenCalled();
  fetchTourState.mockResolvedValue({ status: 'paused', currentStepId: 'capture_first_highlight' });
  updateTourState.mockImplementation(async patch => patch);
  await act(async () => { await page.result.current.resumeTour(); });
  expect(updateTourState).toHaveBeenCalledWith({ status: 'in_progress', currentStepId: 'capture_first_highlight' });
  expect(page.result.current.state.open).toBe(true);
  page.unmount();
  account('two');
  const other = visit();
  expect(other.result.current.state.open).toBe(false);
  expect(fetchTourState).toHaveBeenCalledTimes(1);
  other.unmount();
  account('one');
  await act(async () => { visit(); });
  expect(fetchTourState).toHaveBeenCalledTimes(2);
});
