const { test } = require('node:test');
const assert = require('node:assert/strict');
const { findArchive, bindIn, finish, __testables: { shapeOf, titleFromSlug } } = require('./writerArchive');

const lookup = async () => [{ address: '93.184.216.34', family: 4 }];
const site = pages => async (url) => {
  const body = pages[String(url)];
  if (body === undefined) return new Response('not here', { status: 404 });
  return new Response(body, { status: 200, headers: { 'content-type': /api\/v1/.test(String(url)) ? 'application/json' : 'text/html' } });
};

test('an index page: the essays are the biggest family of links, oldest first, and the navigation stays behind', async () => {
  const essays = ['greatwork', 'superlinear', 'hwh', 'start', 'wealth', 'avg'];
  const fetchImpl = site({
    'https://paulgraham.com/articles.html': `<html><head><title>Essays</title></head><body>
      <a href="index.html"><img src="home.gif"></a><a href="rss.html">RSS</a><a href="https://twitter.com/paulg">Twitter</a>
      ${essays.map(slug => `<a href="${slug}.html">Essay ${slug}</a><br>`).join('')}
      <a href="/bio.html">Bio</a></body></html>`,
    'https://paulgraham.com/': '<html><head><title>Paul Graham</title></head><body><a href="articles.html">Essays</a></body></html>'
  });
  const found = await findArchive({ url: 'paulgraham.com/articles.html', fetchImpl, lookup });
  assert.equal(found.site, 'paulgraham.com');
  assert.equal(found.name, 'Paul Graham');
  assert.equal(found.foundIn, 'index');
  // The page lists newest first; the volume reads the way they were written.
  assert.deepEqual(found.pieces.map(piece => piece.title), [...essays].reverse().map(slug => `Essay ${slug}`));
  assert.ok(found.pieces.every(piece => piece.url.startsWith('https://paulgraham.com/') && piece.publishedAt === null));
});

test('a Substack: every post from its archive, paged by cursor, by date, under the byline', async () => {
  const post = (slug, date) => ({ title: `Post ${slug}`, canonical_url: `https://minutes.substack.com/p/${slug}`, post_date: date, publishedBylines: [{ name: 'Will Manidis' }] });
  const fetchImpl = site({
    'https://minutes.substack.com/': '<html><head><title>Minutes</title></head></html>',
    'https://minutes.substack.com/api/v1/archive?sort=new&limit=20': JSON.stringify({ posts: [post('craft', '2025-04-28T00:00:00Z'), post('fda', '2021-04-21T00:00:00Z')], nextCursor: 'abc=' }),
    'https://minutes.substack.com/api/v1/archive?sort=new&limit=20&cursor=abc%3D': JSON.stringify({ posts: [post('hard', '2020-05-18T00:00:00Z')], nextCursor: null })
  });
  const found = await findArchive({ url: 'https://minutes.substack.com/', fetchImpl, lookup });
  assert.equal(found.foundIn, 'substack');
  assert.equal(found.name, 'Will Manidis');
  assert.deepEqual(found.pieces.map(piece => piece.title), ['Post hard', 'Post fda', 'Post craft']);
  assert.equal(found.pieces[0].publishedAt.getUTCFullYear(), 2020);
});

test('an index that features favourites above its dated list keeps each in its dated place', async () => {
  const dated = ['new', 'mid', 'old', 'older', 'oldest'];
  const fetchImpl = site({
    'https://paulgraham.com/articles.html': `<a href="mid.html">Mid, featured</a><a href="older.html">Older, featured</a><br>
      ${dated.map(slug => `<a href="${slug}.html">Essay ${slug}</a>`).join('')}`,
    'https://paulgraham.com/': '<title>Paul Graham</title>'
  });
  const found = await findArchive({ url: 'paulgraham.com/articles.html', fetchImpl, lookup });
  assert.deepEqual(found.pieces.map(piece => piece.url.replace(/^.*\//, '')), [...dated].reverse().map(slug => `${slug}.html`));
  assert.equal(found.pieces[1].title, 'Older, featured');
});

test('a site with neither: nothing found is an empty archive, not a guess', async () => {
  const fetchImpl = site({ 'https://example.com/': '<html><head><title>Example</title></head><body><a href="/about">About</a></body></html>' });
  const found = await findArchive({ url: 'example.com', fetchImpl, lookup });
  assert.equal(found.pieces.length, 0);
});

test('shapes and slugs', () => {
  assert.equal(shapeOf('https://a.com/greatwork.html'), '/*.html');
  assert.equal(shapeOf('https://a.com/2021/05/a-post'), '/####/##/*');
  assert.equal(titleFromSlug('https://a.com/blog/how-to-think-for-yourself'), 'How to think for yourself');
});

const volume = (n, more = {}) => ({ ribbon: 0, newestFirst: false, pieces: Array.from({ length: n }, (_, i) => ({ url: `u${i}`, title: `t${i}`, readAt: null, articleId: null })), ...more });

test('the ribbon moves only past a piece you finish, skipping ones already read, either way round', () => {
  const writer = volume(4);
  writer.pieces[1].readAt = new Date();
  finish(writer, 2);
  assert.equal(writer.ribbon, 0, 'finishing another piece leaves your place alone');
  finish(writer, 0);
  assert.equal(writer.ribbon, 3);
  const turned = volume(4, { ribbon: 3, newestFirst: true });
  finish(turned, 3);
  assert.equal(turned.ribbon, 2);
});

test('binding a site again keeps what you read and your place, and adds what is new', () => {
  const writer = volume(3, { ribbon: 1, name: 'Old', foundIn: 'index' });
  writer.pieces[0].readAt = new Date('2026-01-01');
  writer.pieces[0].articleId = 'a0';
  const found = { name: 'Paul Graham', foundIn: 'index', pieces: [{ url: 'u0', title: 't0' }, { url: 'u1', title: 't1' }, { url: 'u2', title: 't2' }, { url: 'u3', title: 'new' }] };
  bindIn(writer, found);
  assert.equal(writer.pieces.length, 4);
  assert.equal(writer.pieces[0].articleId, 'a0');
  assert.ok(writer.pieces[0].readAt);
  assert.equal(writer.ribbon, 1);
  assert.equal(writer.name, 'Paul Graham');

  // The piece you were on is gone from the site and was never opened: the first unread one.
  writer.ribbon = 3;
  bindIn(writer, { ...found, pieces: found.pieces.slice(0, 3) });
  assert.equal(writer.ribbon, 1);

  // Every piece read, then the site publishes another: the ribbon goes to it.
  writer.pieces.forEach(piece => { piece.readAt = new Date(); });
  writer.ribbon = 2;
  bindIn(writer, { ...found, pieces: [...found.pieces.slice(0, 3), { url: 'u4', title: 'newer' }] });
  assert.equal(writer.pieces[writer.ribbon].url, 'u4');
});

test('the Morning Paper carries the next piece from each writer, and how far in you stopped', () => {
  const { renderMorningPaperEmail } = require('./morningPaperEmailService');
  const { html, text } = renderMorningPaperEmail({
    writers: [{ _id: 'w1', name: 'Paul Graham', count: 229, current: { number: 31, title: 'Hackers & Painters', stopped: 'two-thirds of the way in' } }],
    unsubscribeUrl: 'https://api.example/unsubscribe'
  });
  assert.match(html, /Next in Paul Graham, No\. 31 of 229/);
  assert.match(html, /Hackers &amp; Painters/);
  assert.match(html, /\/library\/writers\/w1\?open=next/);
  assert.match(text, /You’re two-thirds of the way in\./);
});
