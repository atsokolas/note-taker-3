import { prepareNavigation, roomModules } from './roomModules';

test('prepares one room at a time and stops when the private shell unmounts', async () => {
  jest.useFakeTimers();
  const downloads = Object.keys(roomModules).map(path => jest.spyOn(roomModules, path).mockResolvedValue({}));
  const stop = prepareNavigation('/judgment');
  try {
    jest.advanceTimersByTime(1200);
    await Promise.resolve();
    expect(downloads[0]).not.toHaveBeenCalled();
    expect(downloads.filter(fn => fn.mock.calls.length)).toHaveLength(1);
    stop();
    jest.runOnlyPendingTimers();
    expect(downloads.filter(fn => fn.mock.calls.length)).toHaveLength(1);
  } finally {
    jest.useRealTimers();
    jest.restoreAllMocks();
  }
});
