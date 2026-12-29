import * as anchors from '../../utils/articlePassageAnchor';
import { act, renderHook } from '@testing-library/react';
import useArticleReadingPlace from './useArticleReadingPlace';
import {
  getArticleReadingState,
  saveArticleReadingState
} from '../../api/articleReadingState';
import { anchorForReadingNode } from './articleReadingPlace';
jest.mock('../../api/articleReadingState');
let root, ref, visible;
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  root = document.createElement('div');
  root.innerHTML =
    '<p>First paragraph in the source.</p><p>Second paragraph holding the remembered place.</p><p>A third passage after meaningful reading.</p>';
  document.body.append(root);
  root.getBoundingClientRect = () => ({ top: 0, bottom: 6000, height: 6000 });
  ref = { current: root };
  visible = 0;
  [...root.children].forEach((node, index) => {
    node.scrollIntoView = jest.fn();
    node.getBoundingClientRect = () => ({
      height: 50,
      top: index === visible ? 150 : index > visible ? 1200 * index : -100,
      bottom: index === visible ? 200 : index > visible ? 1200 * index + 50 : -50
    });
  });
  getArticleReadingState.mockResolvedValue(null);
  saveArticleReadingState.mockResolvedValue();
});
afterEach(() => {
  root.remove();
  jest.useRealTimers();
});
const open = async (extra = {}) => {
  let hook;
  await act(async () => {
    hook = renderHook(() =>
      useArticleReadingPlace({
        articleId: 'a',
        contentRef: ref,
        contentKey: 'source',
        enabled: true,
        ...extra
      })
    );
  });
  return hook;
};
const move = async (index, settle = true) => {
  await act(async () => {
    window.dispatchEvent(new Event('wheel'));
    visible = index;
    window.dispatchEvent(new Event('scroll'));
    if (settle) jest.advanceTimersByTime(1400);
  });
};
test('opening resumes without writing and deduplicates unchanged settled positions', async () => {
  getArticleReadingState.mockResolvedValue({
    anchor: anchorForReadingNode(root, root.children[1]),
    ratio: 0.4,
    visitedAt: null
  });
  const hook = await open();
  expect(root.children[1].scrollIntoView).toHaveBeenCalled();
  expect(root.children[1].dataset.stopped).toBe('You stopped here.');
  expect(root.children[0].classList.contains('is-reading-before')).toBe(true);
  expect(saveArticleReadingState).not.toHaveBeenCalled();
  expect(hook.result.current).toBe('shown');
  await move(2);
  expect(root.children[1].dataset.stopped).toBeUndefined();
  expect(root.children[0].classList.contains('is-reading-before')).toBe(false);
  expect(saveArticleReadingState).toHaveBeenCalledTimes(1);
  await move(2);
  expect(saveArticleReadingState).toHaveBeenCalledTimes(1);
  hook.unmount();
  expect(saveArticleReadingState).toHaveBeenCalledTimes(1);
});
test('a place on the first screen opens at the top, unmarked', async () => {
  root.children[1].getBoundingClientRect = () => ({ height: 50, top: 300, bottom: 350 });
  getArticleReadingState.mockResolvedValue({
    anchor: anchorForReadingNode(root, root.children[1]),
    ratio: 0.1
  });
  const hook = await open();
  expect(root.children[1].scrollIntoView).not.toHaveBeenCalled();
  expect(root.children[1].dataset.stopped).toBeUndefined();
  hook.unmount();
});
test.each(['highlight', 'search passage', 'URL passage'])(
  '%s explicit arrival defeats automatic resume',
  async () => {
    getArticleReadingState.mockResolvedValue({
      anchor: anchorForReadingNode(root, root.children[1]),
      ratio: 0.4
    });
    const hook = await open({ explicitDestination: true });
    expect(root.children[1].scrollIntoView).not.toHaveBeenCalled();
    expect(saveArticleReadingState).not.toHaveBeenCalled();
    hook.unmount();
  }
);
test('flushes before a manual move and does not stamp it again on exit', async () => {
  const flushRef = { current: null };
  const hook = await open({ flushRef });
  await move(2, false);
  expect(saveArticleReadingState).not.toHaveBeenCalled();
  await act(async () => { await flushRef.current(); });
  expect(saveArticleReadingState).toHaveBeenCalledTimes(1);
  hook.unmount();
  expect(saveArticleReadingState).toHaveBeenCalledTimes(1);
  expect(flushRef.current).toBeNull();
});

test('a failed paragraph write can be retried before changing the reading list', async () => {
  const flushRef = { current: null };
  const hook = await open({ flushRef });
  await move(2, false);
  saveArticleReadingState.mockRejectedValueOnce(new Error('offline'));
  await expect(flushRef.current()).rejects.toThrow('Could not save your place');
  await flushRef.current();
  hook.unmount();
  expect(saveArticleReadingState).toHaveBeenCalledTimes(2);
});

test('flushes a changed place before leaving and does not write after a passive scroll', async () => {
  const hook = await open();
  await act(async () => {
    visible = 1;
    window.dispatchEvent(new Event('scroll'));
    jest.advanceTimersByTime(2000);
  });
  expect(saveArticleReadingState).not.toHaveBeenCalled();
  await move(2, false);
  hook.unmount();
  expect(saveArticleReadingState).toHaveBeenCalledWith(
    'a',
    expect.objectContaining({
      anchor: expect.objectContaining({ text: root.children[2].textContent })
    }),
    { keepalive: true }
  );
});
test('background failures remain quiet and retry on a later visibility flush', async () => {
  saveArticleReadingState.mockRejectedValueOnce(new Error('offline'));
  const hook = await open();
  await move(2);
  await act(async () => {
    window.dispatchEvent(new Event('pagehide'));
  });
  expect(saveArticleReadingState).toHaveBeenCalledTimes(2);
  hook.unmount();
});

const placeAt = (index) => getArticleReadingState.mockResolvedValue({
  anchor: anchorForReadingNode(root, root.children[index]),
  ratio: 0.4,
  visitedAt: null
});
test('the line fades after a moment while the marks stay until you read on', async () => {
  placeAt(1);
  const hook = await open();
  expect(root.children[1].classList.contains('is-stopped-faded')).toBe(false);
  await act(async () => { jest.advanceTimersByTime(5000); });
  expect(root.children[1].classList.contains('is-stopped-faded')).toBe(true);
  expect(root.children[1].classList.contains('is-reading-place')).toBe(true);
  hook.unmount();
  expect(root.children[1].classList.contains('is-stopped-faded')).toBe(false);
});
test('a finished piece opens unmarked: the last passage', async () => {
  placeAt(2);
  const hook = await open();
  expect(root.children[2].scrollIntoView).not.toHaveBeenCalled();
  expect(root.children[2].dataset.stopped).toBeUndefined();
  expect(hook.result.current).toBe('none');
  hook.unmount();
});
test('a finished piece opens unmarked: the last screen', async () => {
  root.getBoundingClientRect = () => ({ top: 0, bottom: 1300, height: 1300 });
  placeAt(1);
  const hook = await open();
  expect(root.children[1].dataset.stopped).toBeUndefined();
  expect(hook.result.current).toBe('none');
  hook.unmount();
});
test('no saved place, a failed read, and an explicit arrival each say so', async () => {
  let hook = await open();
  expect(hook.result.current).toBe('none');
  hook.unmount();
  getArticleReadingState.mockRejectedValue(new Error('offline'));
  hook = await open();
  expect(hook.result.current).toBe('none');
  hook.unmount();
  placeAt(1);
  hook = await open({ explicitDestination: true });
  expect(hook.result.current).toBe('explicit');
  hook.unmount();
});

test('rapid scroll builds one source snapshot on settle, even across a highlight rewrite', async () => {
  const hook = await open();
  const snapshot = jest.spyOn(anchors, 'canonicalArticleSnapshot');
  try {
    for (let i = 0; i < 24; i++) {
      if (i === 12) {
        const replacement = root.children[2].cloneNode(true);
        replacement.innerHTML = 'A <mark>third</mark> passage after meaningful reading.';
        replacement.getBoundingClientRect = root.children[2].getBoundingClientRect;
        root.children[2].replaceWith(replacement);
      }
      await move(1 + i % 2, false);
      act(() => jest.advanceTimersByTime(17));
    }
    expect(snapshot).not.toHaveBeenCalled();
    await act(async () => { jest.advanceTimersByTime(1300); });
    expect(snapshot).toHaveBeenCalledTimes(1);
    expect(saveArticleReadingState).toHaveBeenCalledTimes(1);
    expect(saveArticleReadingState.mock.calls[0][1].anchor.text).toBe(root.lastChild.textContent);
  } finally {
    snapshot.mockRestore();
    hook.unmount();
  }
});

test('leaving during the debounce keeps the last visible paragraph after detachment', async () => {
  const hook = await open();
  await move(2, false);
  act(() => jest.advanceTimersByTime(17));
  root.remove();
  for (const node of root.children) node.getBoundingClientRect = () => ({ height: 0 });
  hook.unmount();
  expect(saveArticleReadingState.mock.calls[0][1].anchor.text).toBe(root.lastChild.textContent);
});

test('Resume lands and focuses in one snapshot without fetching or saving again', async () => {
  const target = root.children[1];
  const initialPlace = { anchor: anchorForReadingNode(root, target) };
  const snapshot = jest.spyOn(anchors, 'canonicalArticleSnapshot');
  try {
    const hook = await open({ initialPlace, focusOnArrival: true });
    expect(hook.result.current).toBe('shown');
    expect(target).toHaveFocus();
    expect(target.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(snapshot).toHaveBeenCalledTimes(1);
    hook.unmount();
    expect(getArticleReadingState).not.toHaveBeenCalled();
    expect(saveArticleReadingState).not.toHaveBeenCalled();
  } finally {
    snapshot.mockRestore();
  }
});

test('an empty Resume result opens the article without retrying the request', async () => {
  const hook = await open({ initialPlace: null, focusOnArrival: true });
  expect(hook.result.current).toBe('none');
  expect(getArticleReadingState).not.toHaveBeenCalled();
  hook.unmount();
});

test('late highlights preserve the Resume marker and focus until the reader takes over', async () => {
  const initialPlace = { anchor: anchorForReadingNode(root, root.children[1]) };
  const hook = await open({ initialPlace, focusOnArrival: true });
  await act(async () => {
    root.innerHTML = root.innerHTML.replace('remembered', '<mark>remembered</mark>');
    root.querySelectorAll('[class]').forEach(node => node.removeAttribute('class'));
  });
  expect(root.children[1]).toHaveClass('is-reading-place');
  expect(root.children[1]).toHaveFocus();
  expect(root.children[0]).toHaveClass('is-reading-before');
  await act(async () => {
    window.dispatchEvent(new Event('wheel'));
    root.children[1].replaceWith(root.children[1].cloneNode(true));
  });
  expect(root.children[1]).not.toHaveFocus();
  expect(saveArticleReadingState).not.toHaveBeenCalled();
  hook.unmount();
});

test('Resume compensates for a late header only until the first input', async () => {
  const reader = document.createElement('div');
  document.body.append(reader);
  reader.append(root);
  const target = root.children[1];
  const initialPlace = { anchor: anchorForReadingNode(root, target) };
  const hook = await open({ initialPlace, focusOnArrival: true });
  try {
    expect(target.scrollIntoView).toHaveBeenCalledTimes(1);
    target.getBoundingClientRect = () => ({ top: 1300, bottom: 1350, height: 50 });
    await act(async () => { reader.prepend(document.createElement('header')); });
    expect(target.scrollIntoView).toHaveBeenCalledTimes(2);
    await act(async () => {
      window.dispatchEvent(new Event('wheel'));
      reader.firstElementChild.remove();
    });
    expect(target.scrollIntoView).toHaveBeenCalledTimes(2);
  } finally {
    hook.unmount();
    reader.remove();
  }
});

test.each([false, true])('font changes realign only before input (wheel %s)', async moved => {
  const fonts = Object.getOwnPropertyDescriptor(document, 'fonts');
  let loaded;
  const ready = new Promise(resolve => { loaded = resolve; });
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready } });
  const target = root.children[1];
  const initialPlace = { anchor: anchorForReadingNode(root, target) };
  try {
    await open({ initialPlace });
    expect(target.scrollIntoView).toHaveBeenCalledTimes(1);
    target.getBoundingClientRect = () => ({ top: 1300, bottom: 1350, height: 50 });
    await act(async () => {
      if (moved) window.dispatchEvent(new Event('wheel'));
      loaded();
    });
    expect(target.scrollIntoView).toHaveBeenCalledTimes(moved ? 1 : 2);
  } finally {
    if (fonts) Object.defineProperty(document, 'fonts', fonts);
    else delete document.fonts;
  }
});

test('a long essay keeps the first visible paragraph without rescanning the preceding pages every frame', async () => {
  let reads = 0;
  root.innerHTML = Array.from({ length: 300 }, (_, i) => '<p>Paragraph in the long essay ' + i + '.</p>').join('');
  [...root.children].forEach((node, i) => {
    node.getBoundingClientRect = () => {
      reads++;
      const top = 100 + (i - visible) * 60;
      return { top, bottom: top + 55, height: 55 };
    };
  });
  const hook = await open();
  await move(220);
  reads = 0;
  for (let i = 221; i <= 260; i++) {
    await move(i, false);
    act(() => jest.advanceTimersByTime(17));
  }
  await act(async () => jest.advanceTimersByTime(1300));
  expect(saveArticleReadingState).toHaveBeenCalledTimes(2);
  expect(saveArticleReadingState.mock.calls[1][1].anchor.text).toBe('Paragraph in the long essay 260.');
  const forwardReads = reads;
  await move(36);
  expect(saveArticleReadingState.mock.calls[2][1].anchor.text).toBe('Paragraph in the long essay 36.');
  hook.unmount();
  expect(forwardReads).toBeLessThan(40 * 6);
});
