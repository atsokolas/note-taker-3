import { Profiler } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import ReadingRail from './ReadingRail';

function article(height = window.innerHeight * 3) {
  const content = document.createElement('div');
  content.innerHTML = '<p>Opening <mark class="highlight" data-highlight-id="highlight-a">first</mark> ' +
    '<mark class="highlight" data-highlight-id="highlight-a">fragment</mark> ' +
    '<mark class="highlight" data-highlight-id="highlight-temp-1">saving</mark></p>';
  const top = height > window.innerHeight ? -window.innerHeight : 0;
  content.getBoundingClientRect = () => ({ top, bottom: top + height, height, left: 0, width: 600, right: 600 });
  for (const mark of content.querySelectorAll('mark')) {
    mark.getBoundingClientRect = () => ({ top: 20, height: 20 });
    mark.scrollIntoView = jest.fn();
  }
  content.className = 'fixture';
  document.body.append(content);
  return { current: content };
}

afterEach(() => {
  document.querySelectorAll('body > div.fixture').forEach(node => node.remove());
});

test('reports article position, seeks, and jumps once per saved passage', () => {
  const contentRef = article();
  const scroll = jest.spyOn(window, 'scrollBy').mockImplementation(() => {});
  try {
    const { rerender } = render(<ReadingRail contentRef={contentRef} />);
    const slider = screen.getByRole('slider', { name: 'Article position' });
    expect(slider).toHaveAttribute('aria-valuetext', '50% · < 1 min left');
    fireEvent.change(slider, { target: { value: '75' } });
    expect(scroll).toHaveBeenCalledWith({ top: window.innerHeight / 2, behavior: 'instant' });
    const stop = screen.getByRole('button', { name: /^Go to highlight:/ });
    fireEvent.click(stop);
    expect(contentRef.current.querySelector('mark').scrollIntoView).toHaveBeenCalledWith(
      expect.objectContaining({ block: 'center' })
    );
    rerender(<ReadingRail contentRef={contentRef} readFresh />);
    expect(screen.queryByRole('button', { name: /^Go to highlight:/ })).toBeNull();
    expect(slider).toBeVisible();
  } finally {
    scroll.mockRestore();
  }
});

test('a piece that fits on screen keeps the return action without a fake scrollbar', () => {
  render(<ReadingRail contentRef={article(140)} returnLink={<a href="/library">Back to Library</a>} />);
  expect(screen.queryByRole('slider')).toBeNull();
  expect(screen.getByRole('link', { name: 'Back to Library' })).toBeVisible();
});

test('uses the page edge and switches to compact controls when the margin shrinks', () => {
  const contentRef = article();
  const page = document.createElement('div');
  page.className = 'fixture app-shell-new__body';
  document.body.append(page);
  page.append(contentRef.current);
  page.getBoundingClientRect = () => ({ right: 850 });
  render(<ReadingRail contentRef={contentRef} />);
  const rail = screen.getByRole('group', { name: 'Reading controls' });
  expect(rail.style.getPropertyValue('--page-inset')).toBe(window.innerWidth - 850 + 'px');
  expect(rail).not.toHaveClass('is-narrow');
  page.getBoundingClientRect = () => ({ right: 635 });
  fireEvent.resize(window);
  expect(rail.style.getPropertyValue('--page-inset')).toBe(window.innerWidth - 635 + 'px');
  expect(rail).toHaveClass('is-narrow');
});

test('moving through the essay updates both labels without rerendering the controls on every frame', async () => {
  const ref = article();
  const commits = jest.fn();
  const { container } = render(<Profiler id="rail" onRender={commits}><ReadingRail contentRef={ref} /></Profiler>);
  const slider = screen.getByRole('slider');
  commits.mockClear();
  let top = 0;
  ref.current.getBoundingClientRect = () => ({ top, bottom: top + 3 * window.innerHeight, height: 3 * window.innerHeight });
  for (let i = 1; i <= 20; i++) {
    top = -window.innerHeight * i / 10 - .5;
    await act(async () => {
      fireEvent.scroll(window);
      await new Promise(requestAnimationFrame);
    });
    const percent = 5 * i + '%';
    for (const label of container.ownerDocument.querySelectorAll('.reading-rail__label, .reading-rail__compact')) {
      expect(label.querySelector('b')).toHaveTextContent(percent);
    }
  }
  expect(slider).toHaveAttribute('aria-valuetext', '100%');
  expect(document.querySelector('.reading-rail__compact')).toHaveTextContent(/^100%$/);
  expect(commits).not.toHaveBeenCalled();
});
