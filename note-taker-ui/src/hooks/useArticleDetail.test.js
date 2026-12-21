import { act, renderHook, waitFor } from '@testing-library/react';
import api from '../api';
import useArticleDetail, { classifyArticleDetailError } from './useArticleDetail';

jest.mock('../api', () => ({ get: jest.fn() }));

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
