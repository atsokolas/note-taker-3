import { act, renderHook } from '@testing-library/react';
import useNotebookWorkbench from './useNotebookWorkbench';
import { updateNotebookWorkbench } from '../../../api/notebook';

jest.mock('../../../api/notebook', () => ({ updateNotebookWorkbench: jest.fn() }));

it('guards a reload until the actual workbench write succeeds', async () => {
  let finish;
  updateNotebookWorkbench.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const { result, unmount } = renderHook(() => useNotebookWorkbench({ _id: 'note', workingState: {} }));
  act(() => result.current.update(current => ({ ...current, looseThoughts: [{ id: 'thought', text: 'Keep this.' }] })));
  expect(result.current.saveState).toBe('dirty');
  const leaving = new Event('beforeunload', { cancelable: true });
  act(() => window.dispatchEvent(leaving));
  expect(leaving.defaultPrevented).toBe(true);
  expect(updateNotebookWorkbench).toHaveBeenCalledWith('note', expect.objectContaining({ looseThoughts: [expect.objectContaining({ text: 'Keep this.' })] }), 0);
  await act(async () => finish({ ...result.current.state, revision: 1 }));
  expect(result.current.saveState).toBe('saved');
  const savedLeave = new Event('beforeunload', { cancelable: true });
  act(() => window.dispatchEvent(savedLeave));
  expect(savedLeave.defaultPrevented).toBe(false);
  unmount();
});

it.each([true, false])('waits for the latest scratchpad edit before leaving, including failure (saved %s)', async success => {
  let first, second, flush, leaving;
  updateNotebookWorkbench.mockReset()
    .mockImplementationOnce(() => new Promise(resolve => { first = resolve; }))
    .mockImplementationOnce(() => new Promise((resolve, reject) => {
      second = () => success ? resolve({ revision: 2 }) : reject(new Error('offline'));
    }));
  const { result } = renderHook(() => useNotebookWorkbench({ _id: 'note', workingState: {} }));
  const write = text => result.current.update(state => ({ ...state, looseThoughts: [{ id: 'keep', text }] }));
  const done = jest.fn();
  act(() => { write('First'); flush = result.current.flush(); });
  act(() => { write('Latest'); leaving = result.current.flush().then(done); });
  await act(async () => first({ revision: 1 }));
  expect(done).not.toHaveBeenCalled();
  expect(updateNotebookWorkbench).toHaveBeenCalledTimes(2);
  expect(updateNotebookWorkbench).toHaveBeenLastCalledWith('note', expect.objectContaining({
    looseThoughts: [expect.objectContaining({ text: 'Latest' })]
  }), 1);
  await act(async () => { second(); await Promise.all([flush, leaving]); });
  expect(done).toHaveBeenCalledWith(success);
  expect(result.current.saveState).toBe(success ? 'saved' : 'error');
  expect(result.current.state.looseThoughts[0].text).toBe('Latest');
});
