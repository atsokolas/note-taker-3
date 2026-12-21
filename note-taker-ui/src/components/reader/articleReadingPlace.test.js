import {
  anchorForReadingNode,
  previewPassage,
  resolveReadingPlace,
  stoppedHereLine
} from './articleReadingPlace';
import { canonicalArticleSnapshot } from '../../utils/articlePassageAnchor';
const rootFor = (html) => {
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
};
const html =
  '<p>First passage with enough words.</p><p>Same sentence appears here.</p><p>A different surrounding thought.</p><p>Same sentence appears here.</p>';
test('exact anchor survives layout changes and distinguishes repeated passages', () => {
  const root = rootFor(html),
    node = root.lastElementChild;
  const anchor = anchorForReadingNode(root, node);
  const resized = rootFor(`<section style="width:320px">${html}</section>`);
  const result = resolveReadingPlace(resized, { anchor, ratio: 0.9 });
  expect(result.exact).toBe(true);
  expect(result.node).toBe(resized.querySelector('section').lastElementChild);
});
test('changed or ambiguous text returns approximately, without claiming exactness', () => {
  const root = rootFor(html);
  const changed = {
    text: 'A passage that is no longer here.',
    prefix: '',
    suffix: '',
    startOffsetApprox: 30
  };
  expect(resolveReadingPlace(root, { anchor: changed, ratio: 0.5 }).exact).toBe(
    false
  );
  const repeated = {
    text: 'Same sentence appears here.',
    prefix: '',
    suffix: '',
    startOffsetApprox: 5
  };
  expect(
    resolveReadingPlace(root, { anchor: repeated, ratio: 0.5 }).exact
  ).toBe(false);
  expect(resolveReadingPlace(root, { anchor: changed, ratio: 2 })).toBe(null);
});
test('source anchors exclude private controls and Peek resolves the exact matching passage', () => {
  const root = rootFor(html);
  const original = canonicalArticleSnapshot(root).fullText;
  root.firstElementChild.insertAdjacentHTML(
    'afterend',
    '<aside data-reader-control><p>A private thought must never enter source text.</p></aside>'
  );
  expect(canonicalArticleSnapshot(root).fullText).toBe(original);
  expect(previewPassage(root, { query: 'surrounding' }).text).toBe(
    'A different surrounding thought.'
  );
  expect(previewPassage(root, { query: 'private thought' })).toBe(null);
});

test('the stopped line names the day the way a person would', () => {
  const now = new Date(2026, 9, 11, 9);
  expect(stoppedHereLine(new Date(2026, 9, 11, 7), { now })).toBe('You stopped here earlier today.');
  expect(stoppedHereLine(new Date(2026, 9, 10, 22), { now })).toBe('You stopped here yesterday.');
  expect(stoppedHereLine(new Date(2026, 9, 6, 12), { now })).toBe('You stopped here on Tuesday.');
  expect(stoppedHereLine(new Date(2026, 8, 28, 12), { now })).toBe('You stopped here on September 28.');
  expect(stoppedHereLine(new Date(2026, 9, 6, 12), { now, exact: false })).toBe('You stopped near here on Tuesday.');
  expect(stoppedHereLine(null)).toBe('You stopped here.');
});

test('a saved place maps text runs across ink, emphasis and synthetic gaps', () => {
  const lead = 'a'.repeat(12000);
  const root = rootFor('<p>' + lead + '</p><p>re<mark class="highlight" data-highlight-id="h">ad</mark>er\t  📚<em>here</em></p>');
  const snapshot = canonicalArticleSnapshot(root);
  expect(snapshot.fullText).toBe(lead + ' reader 📚 here');
  expect(snapshot.runs).toHaveLength(5);
  const target = root.lastElementChild;
  const anchor = anchorForReadingNode(root, target, snapshot);
  expect(anchor).toMatchObject({ text: 'reader 📚 here', startOffsetApprox: lead.length + 1 });
  const ratio = (lead.length + 0.5) / snapshot.fullText.length;
  expect(resolveReadingPlace(root, { anchor: { ...anchor, text: 'removed' }, ratio }, snapshot))
    .toEqual({ node: target, exact: false });
});

test('import cleanup preserves the same canonical text and destination', () => {
  const root = rootFor('<p>Name: [[Margin of Safety]] ( attr(href) ) | Reading Time: 2 minutes</p><p>Last | line</p>');
  const snapshot = canonicalArticleSnapshot(root);
  expect(snapshot.fullText).toBe('Margin of Safety Last · line');
  const anchor = anchorForReadingNode(root, root.lastElementChild, snapshot);
  expect(resolveReadingPlace(root, { anchor }, snapshot)).toEqual({ node: root.lastElementChild, exact: true });
});
