import { act, renderHook, waitFor } from '@testing-library/react';
import api from '../api';
import { cancelReadingPress, prepareReadingPlace } from '../api/articleReadingState';
import { readingLink } from '../components/library/readingModel';
import { endSession, recordReadingProgress } from '../system/authScopedSnapshotCache';
import useArticleDetail, { classifyArticleDetailError } from './useArticleDetail';

jest.mock('../api', () => ({ get: jest.fn() }));
jest.mock('../navigation/roomModules', () => ({ prepareRoom: jest.fn() }));

const articleResponse = (id) => ({ data: { _id: id, title: `Source ${id}` } });

const supportingResponse = (url) => url.endsWith('/highlights')
  ? { data: [] }
  : { data: { notebookBlocks: [], collections: [] } };

describe('useArticleDetail', () => {
  beforeEach(() => {
    api.get.mockReset();
  });

  it('uses calm, stable error categories instead of leaking transport copy', () => {
    expect(classifyArticleDetailError({ response: { status: 404 } })).toEqual({
      kind: 'missing',
      message: 'This source is no longer available in your Library.'
    });
    expect(classifyArticleDetailError({ response: { status: 403 } }).kind).toBe('unavailable');
    expect(classifyArticleDetailError(new Error('socket exploded'))).toEqual({
      kind: 'failed',
      message: 'Library could not open this source.'
    });
  });

  it('retries the exact source identity after a recoverable failure', async () => {
    let articleAttempts = 0;
    api.get.mockImplementation((url) => {
      if (url === '/articles/a1') {
        articleAttempts += 1;
        return articleAttempts === 1
          ? Promise.reject(new Error('offline'))
          : Promise.resolve(articleResponse('a1'));
      }
      return Promise.resolve(supportingResponse(url));
    });

    const { result } = renderHook(() => useArticleDetail('a1'));
    await waitFor(() => expect(result.current.errorKind).toBe('failed'));
    expect(result.current.article).toBeNull();

    await act(async () => { await result.current.refresh(); });

    expect(result.current.article?._id).toBe('a1');
    expect(result.current.error).toBe('');
    expect(articleAttempts).toBe(2);
  });

  it('opens the source before what links to it has answered', async () => {
    let answerLinks;
    api.get.mockImplementation((url) => {
      if (url === '/articles/a1') return Promise.resolve(articleResponse('a1'));
      if (url.endsWith('/backlinks')) return new Promise(resolve => { answerLinks = resolve; });
      return Promise.resolve(supportingResponse(url));
    });

    const { result } = renderHook(() => useArticleDetail('a1'));
    await waitFor(() => expect(result.current.article?._id).toBe('a1'));
    expect(result.current.references.collections).toEqual([]);

    await act(async () => { answerLinks({ data: { notebookBlocks: [], collections: [{ _id: 'c1' }] } }); });
    expect(result.current.references.collections).toEqual([{ _id: 'c1' }]);
  });

  describe('Resume presses', () => {
    const path = '/api/articles/a1/reading-state';
    const link = readingLink({ id: 'a1', ratio: 0.6 });
    const press = () => link.onPointerDown({ type: 'pointerdown', button: 0 });
    const open = () => renderHook(() => useArticleDetail('a1', link.state));
    const lookups = () => api.get.mock.calls.filter(([url]) => url.endsWith('/reading-state'));
    beforeEach(() => {
      api.get.mockImplementation(async url => {
        if (url.endsWith('/reading-state')) return { data: { readingState: { visit: lookups().length } } };
        return url === '/articles/a1' ? articleResponse('a1') : supportingResponse(url);
      });
    });
    afterEach(cancelReadingPress);

    it.each(['pointer', 'Enter'])('starts only the place on %s and consumes it once', async input => {
      if (input === 'pointer') press();
      else link.onKeyDown({ type: 'keydown', key: 'Enter' });
      expect(api.get.mock.calls.map(([url]) => url)).toEqual([path]);
      const first = open();
      await waitFor(() => expect(first.result.current.initialPlace).toEqual({ visit: 1 }));
      expect(lookups()).toHaveLength(1);
      first.unmount();
      const second = open();
      await waitFor(() => expect(second.result.current.initialPlace).toEqual({ visit: 2 }));
    });

    it.each([
      ['cancellation', link.onPointerCancel],
      ['new session', endSession],
      ['saved progress', recordReadingProgress]
    ])('discards an old place after %s', async (_, invalidate) => {
      press();
      const signal = lookups()[0][1].signal;
      invalidate();
      const { result } = open();
      expect(signal.aborted).toBe(true);
      await waitFor(() => expect(result.current.initialPlace).toEqual({ visit: 2 }));
    });

    it('leaving the prewarmed Home does not cancel a consumed activation', async () => {
      const release = prepareReadingPlace('a1');
      link.onClick({ button: 0 });
      release();
      const { result } = open();
      await waitFor(() => expect(result.current.initialPlace).toEqual({ visit: 1 }));
      expect(lookups()).toHaveLength(1);
      expect(api.get.mock.calls.filter(([url]) => url === '/articles/a1')).toHaveLength(1);
    });

    it('discarding one prewarm never cancels intent for a different article', () => {
      const release = prepareReadingPlace('a1');
      prepareReadingPlace('a2');
      const signal = lookups()[1][1].signal;
      release();
      expect(signal.aborted).toBe(false);
    });

    it('starts only the place on hover and focus, then starts the article on activation and consumes both once', async () => {
      link.onPointerEnter({ type: 'pointerenter', pointerType: 'mouse' });
      link.onFocus({ type: 'focus' });
      press();
      expect(api.get.mock.calls.map(([url]) => url)).toEqual([path]);
      link.onClick({ button: 0, defaultPrevented: true });
      link.onClick({ button: 0, metaKey: true });
      expect(api.get.mock.calls.map(([url]) => url)).toEqual([path]);
      link.onClick({ button: 0 });
      expect(api.get.mock.calls.map(([url]) => url)).toEqual([path, '/articles/a1']);
      link.onBlur();
      const first = open();
      await waitFor(() => expect(first.result.current.initialPlace).toEqual({ visit: 1 }));
      expect(api.get.mock.calls.filter(([url]) => url === '/articles/a1')).toHaveLength(1);
      expect(lookups()).toHaveLength(1);
      first.unmount();
      const second = open();
      await waitFor(() => expect(second.result.current.initialPlace).toEqual({ visit: 2 }));
      expect(api.get.mock.calls.filter(([url]) => url === '/articles/a1')).toHaveLength(2);
    });

    it('discards place and activated source if the account changes before the route mounts', async () => {
      link.onClick({ button: 0 });
      const signals = api.get.mock.calls.map(([, options]) => options.signal);
      endSession();
      const { result } = open();
      expect(signals.every(signal => signal.aborted)).toBe(true);
      await waitFor(() => expect(result.current.initialPlace).toEqual({ visit: 2 }));
      expect(api.get.mock.calls.filter(([url]) => url === '/articles/a1')).toHaveLength(2);
    });

    it('does not cancel the touch request when the pointer leaves on release before click', async () => {
      link.onPointerDown({ type: 'pointerdown', button: 0, pointerType: 'touch' });
      link.onPointerLeave({ pointerType: 'touch' });
      link.onFocus({ type: 'focus' });
      link.onClick({ button: 0 });
      const { result } = open();
      await waitFor(() => expect(result.current.initialPlace).toEqual({ visit: 1 }));
      expect(lookups()).toHaveLength(1);
      expect(api.get.mock.calls.filter(([url]) => url === '/articles/a1')).toHaveLength(1);
    });

    it('does not stamp a visit when hover ends without an activation', () => {
      link.onPointerEnter({ type: 'pointerenter', pointerType: 'mouse' });
      const signal = lookups()[0][1].signal;
      link.onPointerLeave({ pointerType: 'mouse' });
      expect(signal.aborted).toBe(true);
      expect(api.get.mock.calls.map(([url]) => url)).toEqual([path]);
    });

    it('does not discard an activated article if its place lookup fails before mounting', async () => {
      api.get.mockRejectedValueOnce(new Error('offline'));
      link.onClick({ button: 0 });
      await act(async () => {});
      const { result } = open();
      await waitFor(() => expect(result.current.article?._id).toBe('a1'));
      expect(result.current.initialPlace).toBeNull();
      expect(api.get.mock.calls.filter(([url]) => url === '/articles/a1')).toHaveLength(1);
    });

    it('expires a hover before opening and obtains the current saved place on activation', async () => {
      jest.useFakeTimers();
      try {
        link.onFocus({ type: 'focus' });
        await act(async () => {});
        jest.advanceTimersByTime(3000);
        link.onClick({ button: 0 });
        const { result } = open();
        await waitFor(() => expect(result.current.initialPlace).toEqual({ visit: 2 }));
        expect(lookups()).toHaveLength(2);
        expect(api.get.mock.calls.filter(([url]) => url === '/articles/a1')).toHaveLength(1);
      } finally {
        jest.useRealTimers();
      }
    });

    it('expires even a completed lookup when a press never opens the reader', async () => {
      jest.useFakeTimers();
      try {
        await act(async () => { press(); });
        jest.advanceTimersByTime(3000);
        expect(lookups()[0][1].signal.aborted).toBe(true);
        expect(api.get).toHaveBeenCalledTimes(1);
        const { result } = open();
        await waitFor(() => expect(result.current.initialPlace).toEqual({ visit: 2 }));
      } finally {
        jest.useRealTimers();
      }
    });

    it('never reuses a different article or a failed press', async () => {
      readingLink({ id: 'a2', ratio: 0.1 }).onPointerDown({ type: 'pointerdown', button: 0 });
      const first = open();
      await waitFor(() => expect(first.result.current.initialPlace).toEqual({ visit: 2 }));
      first.unmount();
      api.get.mockRejectedValueOnce(new Error('offline'));
      await act(async () => { press(); });
      const second = open();
      await waitFor(() => expect(second.result.current.initialPlace).toEqual({ visit: 4 }));
    });

    it('ignores modified presses, secondary input, new articles, books and writer lists', () => {
      link.onPointerDown({ type: 'pointerdown', button: 0, metaKey: true });
      link.onPointerDown({ type: 'pointerdown', button: 1 });
      link.onKeyDown({ type: 'keydown', key: 'Tab' });
      link.onKeyDown({ type: 'keydown', key: 'Enter', repeat: true });
      expect(api.get).not.toHaveBeenCalled();
      for (const item of [{ ratio: 0 }, { book: true }, { writer: { _id: 'a1' } }]) {
        expect(readingLink({ id: 'a1', ratio: 0.6, ...item }).onPointerDown).toBeUndefined();
      }
    });
  });

  it('requests the place with the article and opens both together ahead of slow marks', async () => {
    let source, place, marks;
    api.get.mockImplementation(url => {
      if (url === '/articles/a1') return new Promise(resolve => { source = resolve; });
      if (url.endsWith('/reading-state')) return new Promise(resolve => { place = resolve; });
      if (url.endsWith('/highlights')) return new Promise(resolve => { marks = resolve; });
      return Promise.resolve(supportingResponse(url));
    });
    const { result } = renderHook(() => useArticleDetail('a1', { showTextFirst: true, resumeReading: true }));
    expect(place).toBeDefined();
    await act(async () => { source({ data: { _id: 'a1', content: 'Long read' } }); });
    expect(result.current.article).toBeNull();
    const readingState = { anchor: { text: 'Part two' } };
    await act(async () => { place({ data: { readingState } }); });
    expect(result.current.article._id).toBe('a1');
    expect(result.current.initialPlace).toEqual(readingState);
    expect(result.current.loading).toBe(true);
    await act(async () => { marks({ data: [] }); });
    expect(result.current.loading).toBe(false);
  });

  it('releases the text and cancels a stalled place even if the transport never answers', async () => {
    jest.useFakeTimers();
    try {
      let signal;
      api.get.mockImplementation((url, options) => {
        if (url.endsWith('/reading-state')) {
          signal = options.signal;
          return new Promise(() => {});
        }
        return Promise.resolve(url === '/articles/a1' ? articleResponse('a1') : supportingResponse(url));
      });
      const { result } = renderHook(() => useArticleDetail('a1', { resumeReading: true }));
      await act(async () => { jest.advanceTimersByTime(3000); });
      expect(signal.aborted).toBe(true);
      expect(result.current.article._id).toBe('a1');
      expect(result.current.initialPlace).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('ignores a previous place and opens the new source when its place request fails', async () => {
    let previous;
    api.get.mockImplementation(url => {
      if (url.endsWith('/a1/reading-state')) return new Promise(resolve => { previous = resolve; });
      if (url.endsWith('/reading-state')) return Promise.reject(new Error('timeout'));
      if (url.startsWith('/articles/')) return Promise.resolve(articleResponse(url.split('/').pop()));
      return Promise.resolve(supportingResponse(url));
    });
    const { result, rerender } = renderHook(id => useArticleDetail(id, { resumeReading: true }), { initialProps: 'a1' });
    rerender('a2');
    await waitFor(() => expect(result.current.article?._id).toBe('a2'));
    await act(async () => { previous({ data: { readingState: { ratio: 0.3 } } }); });
    expect(result.current.article._id).toBe('a2');
    expect(result.current.initialPlace).toBeNull();
    expect(result.current.error).toBe('');
  });

  it('shows text while marks load and preserves additions, replacements and removals', async () => {
    let finish;
    api.get.mockImplementation(url => {
      if (url === '/articles/a1') return Promise.resolve({ data: { _id: 'a1', content: 'A long read.' } });
      if (url.endsWith('/highlights')) return new Promise(resolve => { finish = resolve; });
      return Promise.resolve(supportingResponse(url));
    });
    const { result } = renderHook(() => useArticleDetail('a1', { showTextFirst: true }));
    await waitFor(() => expect(result.current.article?.content).toBe('A long read.'));
    expect(result.current.loading).toBe(true);
    act(() => {
      result.current.addHighlightOptimistic({ _id: 'temporary', text: 'new' });
      result.current.replaceHighlight('temporary', { _id: 'recent', text: 'new' });
      result.current.removeHighlight('removed');
    });
    await act(async () => {
      finish({ data: [{ _id: 'saved', text: 'earlier' }, { _id: 'recent', text: 'old' }, { _id: 'removed' }] });
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.highlights.map(mark => mark.text)).toEqual(['earlier', 'new']);
  });

  it('ignores annotations that belong to an earlier article', async () => {
    let finish;
    api.get.mockImplementation(url => {
      if (url.includes('/a1/highlights')) return new Promise(resolve => { finish = resolve; });
      if (url.startsWith('/articles/')) return Promise.resolve({ data: { _id: url.split('/').pop(), content: 'Text.' } });
      return Promise.resolve(supportingResponse(url));
    });
    const { result, rerender } = renderHook(id => useArticleDetail(id, { showTextFirst: true }), { initialProps: 'a1' });
    await waitFor(() => expect(result.current.article?._id).toBe('a1'));
    rerender('a2');
    await waitFor(() => expect(result.current.article?._id).toBe('a2'));
    await act(async () => { finish({ data: [{ _id: 'wrong' }] }); });
    expect(result.current.highlights).toEqual([]);
  });

  it('does not let a late response replace a newer source', async () => {
    let resolveFirst;
    const first = new Promise(resolve => { resolveFirst = resolve; });
    api.get.mockImplementation((url) => {
      if (url === '/articles/a1') return first;
      if (url === '/articles/a2') return Promise.resolve(articleResponse('a2'));
      return Promise.resolve(supportingResponse(url));
    });

    const { result, rerender } = renderHook(
      ({ id }) => useArticleDetail(id),
      { initialProps: { id: 'a1' } }
    );
    rerender({ id: 'a2' });
    await waitFor(() => expect(result.current.article?._id).toBe('a2'));

    await act(async () => { resolveFirst(articleResponse('a1')); });

    expect(result.current.article?._id).toBe('a2');
  });

  it('clears the prior source immediately when identity changes', async () => {
    let resolveSecond;
    const second = new Promise(resolve => { resolveSecond = resolve; });
    api.get.mockImplementation((url) => {
      if (url === '/articles/a1') return Promise.resolve(articleResponse('a1'));
      if (url === '/articles/a2') return second;
      return Promise.resolve(supportingResponse(url));
    });

    const { result, rerender } = renderHook(
      ({ id }) => useArticleDetail(id),
      { initialProps: { id: 'a1' } }
    );
    await waitFor(() => expect(result.current.article?._id).toBe('a1'));

    rerender({ id: 'a2' });
    await waitFor(() => expect(result.current.loading).toBe(true));
    expect(result.current.article).toBeNull();

    await act(async () => { resolveSecond(articleResponse('a2')); });
  });
});
