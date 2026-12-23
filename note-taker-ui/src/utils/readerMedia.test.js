import { renderArticleContentWithHighlights, buildTextSnapshot } from './highlightMarkup';
import { canonicalArticleSnapshot } from './articlePassageAnchor';
import { anchorForReadingNode, resolveReadingPlace } from '../components/reader/articleReadingPlace';

const url = 'https://example.org/notes/essay';
const body = (article, marks = []) => new DOMParser()
  .parseFromString(renderArticleContentWithHighlights({ url, ...article }, marks), 'text/html').body;

test('media recovery preserves marked words, offsets, paragraph order and the exact saved passage', () => {
  const article = { content: 'Intro\n\nAuthor\n\nA quotation worth marking.\n\nThe paragraph I was reading.' };
  const marks = [{ _id: 'abc', text: 'quotation worth' }];
  const original = body(article, marks);
  const anchor = anchorForReadingNode(original, original.lastElementChild);
  const items = [
    { before: 'intro', after: 'author', length: 'authoraquotationworthmarking'.length,
      post: 'https://x.com/author/status/42', media: [
        { tag: 'img', src: 'https://example.org/avatar', width: '40', height: '40' },
        { tag: 'img', src: 'https://example.org/chart' }
      ] },
    { before: 'marking', after: 'theparagraph', length: 0, media: [{ tag: 'audio', src: 'https://example.org/listen' }] }
  ];
  const restored = body({ ...article, readerMedia: { items } }, marks);
  expect(buildTextSnapshot(restored).fullText).toBe(buildTextSnapshot(original).fullText);
  expect(canonicalArticleSnapshot(restored).fullText).toBe(canonicalArticleSnapshot(original).fullText);
  expect(restored.querySelector('.reader-post mark').textContent).toBe('quotation worth');
  expect(restored.querySelector('.reader-post > .reader-avatar').src).toContain('avatar');
  expect(restored.querySelector('.reader-post p + img').src).toContain('chart');
  expect(restored.querySelector('.reader-post a').href).toBe(items[0].post);
  expect(restored.querySelector('audio').controls).toBe(true);
  const place = resolveReadingPlace(restored, { anchor, ratio: 0.65 });
  expect(place.exact).toBe(true);
  expect(place.node.textContent).toBe('The paragraph I was reading.');
});

test('lazy images, captions and native players use original URLs without loading arbitrary frames or scripts', () => {
  const root = body({ content: `<figure><img data-src="map.png" srcset="map.png 300w, /big.png 900w" alt="Map" onload="bad()"><figcaption>A map</figcaption></figure>
    <video autoplay poster="cover.jpg"><source src="/talk.mp4"></video>
    <iframe src="https://www.youtube.com/embed/talk" srcdoc="bad"></iframe>
    <iframe src="https://other.example.org/show"></iframe><iframe src="javascript:bad()"></iframe>
    <script>bad()</script>` });
  const photo = root.querySelector('img[role="button"]');
  expect(photo.src).toBe('https://example.org/notes/map.png');
  expect(photo.srcset).toBe('https://example.org/notes/map.png 300w, https://example.org/big.png 900w');
  expect(photo.getAttribute('loading')).toBe('lazy');
  expect(root.querySelector('figcaption').textContent).toBe('A map');
  expect(root.querySelector('video').poster).toBe('https://example.org/notes/cover.jpg');
  expect(root.querySelector('video').preload).toBe('none');
  expect(root.querySelector('source').src).toBe('https://example.org/talk.mp4');
  expect(root.querySelectorAll('iframe')).toHaveLength(1);
  expect(root.querySelector('a[aria-label="Open embedded media"]').href).toContain('other.example.org');
  expect(root.innerHTML).not.toMatch(/onload|srcdoc|javascript:|<script|autoplay/);
  expect(body({ content: '<img src="/image.jpg">' }).querySelector('img').src).toBe('https://example.org/image.jpg');
});

test('the clean HTML path does not reparse sanitized output to apply marks', () => {
  const parse = jest.spyOn(DOMParser.prototype, 'parseFromString');
  try {
    const output = renderArticleContentWithHighlights({ url, content: '<p>My words</p>' }, [{ _id: 'id', text: 'words' }]);
    expect(output).toContain('<mark');
    expect(parse.mock.calls.length).toBeLessThanOrEqual(1);
  } finally {
    parse.mockRestore();
  }
});
