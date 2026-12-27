import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.node';
import EditionCover from './EditionCover';

const paper = { profile: 'weekly', title: 'Weekend Dispatch', issueLabel: 'No.' };
const issue = { windowStart: '2025-06-21', windowEnd: '2025-06-27' };
const cover = (publication, row) => new DOMParser().parseFromString(
  renderToStaticMarkup(<EditionCover paper={publication} issue={row} />), 'text/html'
).body.firstElementChild;

// Compare the illustration independently of the printed date and reading count.
function illustration(publication, row) {
  const svg = cover(publication, row).querySelector('svg');
  svg.querySelectorAll('text').forEach(text => text.remove());
  return { ink: svg.getAttribute('fill'), drawing: svg.innerHTML };
}

it('prints the last filing date, full reading count and issue label on a cached cover', () => {
  const cached = cover(paper, {
    ...issue, number: 6, newCount: 1, itemCount: 8,
    cover: [{ filedAt: new Date(2025, 5, 22, 12).toISOString() }]
  });
  expect(cached.textContent).toContain('June 22, 2025');
  expect(cached.textContent).toContain('8 readings');
  expect(cached.textContent).toContain('No. 6');
  expect(cached.getAttribute('aria-hidden')).toBe('true');
  expect(cached.querySelector('svg').getAttribute('focusable')).toBe('false');
});

it('uses real section names and UTC window dates, and omits unknown reading counts', () => {
  const preview = cover(paper, issue);
  expect(preview.textContent).toContain('June 21, 2025');
  expect(preview.textContent).not.toMatch(/reading/i);
  const full = cover(paper, { ...issue, items: [{}], sections: [{ label: 'Medicine' }, { label: 'Culture' }] });
  expect(full.textContent).toContain('Medicine / Culture');
  expect(full.textContent).toContain('1 reading');
  expect(full.textContent).not.toContain('1 readings');
});

it.each(['Weekend Dispatch', 'Research Papers', 'Research Curation', 'AI Dispatch', 'Unclassified'])(
  '%s keeps the same ink but changes its illustration on unnumbered issues',
  title => {
    const publication = { ...paper, title };
    const before = illustration(publication, issue);
    expect(illustration(publication, { ...issue, newCount: 7, items: [{}] })).toEqual(before);
    const next = illustration(publication, { ...issue, windowStart: '2025-06-28' });
    expect(next.ink).toBe(before.ink);
    expect(next.drawing).not.toEqual(before.drawing);
  }
);

it('gives each subject its own ink and varies numbered issues within the same window', () => {
  const titles = ['Research Papers', 'Research Curation', 'Weekend Dispatch', 'AI Dispatch'];
  expect(new Set(titles.map(title => illustration({ title }, issue).ink)).size).toBe(titles.length);
  expect(illustration(paper, { ...issue, number: 4 }).drawing)
    .not.toEqual(illustration(paper, { ...issue, number: 5 }).drawing);
});
