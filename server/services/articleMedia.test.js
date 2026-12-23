const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fetchUrlForIngest } = require('./import/urlTextIngest');
const { fetchReadableArticle, fetchArticleBody } = require('./readableArticle');
const { articleHtml } = require('./articleMedia');
const { mediaLayer } = require('./restoreArticleMedia');

const lookup = async () => [{ address: '93.184.216.34', family: 4 }];
const url = 'https://example.org/notes/today';
const intro = 'Comparing each observation with the one that preceded it. '.repeat(8);
const html = `<main><article><p>${intro}</p>
  <figure><picture><source srcset="small.jpg 300w, figures/large.jpg 1800w"><img src="thumb.jpg" alt="The full chart" onerror="alert(1)"></picture>
  <figcaption>Annual returns</figcaption></figure>
  <a href="https://x.com/writer/status/123"><div class="twitter-embed"><div>Ann @ann</div><p>This was a surprise.</p><img src="//images.example.org/post.png"></div></a>
  <video autoplay poster="cover.jpg"><source src="clip.mp4"></video>
  <audio src="/commentary.mp3"></audio>
  <iframe src="https://www.youtube.com/embed/clip"></iframe>
  <iframe src="https://other.example.org/widget"></iframe>
  <img width="1" height="1" src="/pixel"><a href="javascript:alert(1)">No</a>
  <script>dropThis()</script><p>The last paragraph.</p>
</article></main>`;
const fetchImpl = async () => new Response(html, { headers: { 'Content-Type': 'text/html' } });

test('paste, Edition save and filling a bare link keep the same in-place, inert media', async () => {
  const paste = await fetchUrlForIngest({ url, lookup, fetchImpl });
  const fetched = await fetchReadableArticle({ url, lookup, fetchImpl });
  assert.equal(paste.html, await fetchArticleBody({ url, fetchReadable: async () => fetched }));
  assert.match(paste.html, /observation[\s\S]*https:\/\/example.org\/notes\/figures\/large.jpg[\s\S]*<figcaption>Annual returns/);
  assert.match(paste.html, /class="reader-post" cite="https:\/\/x.com\/writer\/status\/123"/);
  assert.match(paste.html, /https:\/\/images.example.org\/post.png/);
  assert.match(paste.html, /<video controls preload="none" src="https:\/\/example.org\/notes\/clip.mp4"/);
  assert.match(paste.html, /<audio controls preload="none" src="https:\/\/example.org\/commentary.mp3"/);
  assert.match(paste.html, /<iframe src="https:\/\/www.youtube.com\/embed\/clip"/);
  assert.match(paste.html, /href="https:\/\/other.example.org\/widget" aria-label="Open embedded media/);
  assert.doesNotMatch(paste.html, /javascript:|onerror|dropThis|autoplay|pixel|<script/);
  assert.equal(mediaLayer(paste.text, paste.html).length, 6);
  assert.deepEqual(mediaLayer('Someone has changed the page.', paste.html), []);
  assert.equal(articleHtml('<p>Just words</p>', url), '');
});

const tweet = (id, text, reply, author = '1') => ({
  id, text, author: { name: 'Reader', id: author, screen_name: 'reader' }, replying_to_status: reply
});
const postUrl = 'https://x.com/reader/status/3';
const posts = fixtures => async href => {
  const key = String(href).split('/').pop();
  assert.equal(href, 'https://api.fxtwitter.com/status/' + key);
  return Response.json({ tweet: fixtures[key] });
};

test('collects the linked thread in order without crossing authors or following a cycle', async () => {
  const fixtures = { 1: tweet('1', 'Other', null, '2'), 2: tweet('2', 'First', '1'), 3: tweet('3', 'Last', '2') };
  const result = await fetchUrlForIngest({ url: postUrl + '?private=yes', lookup, fetchImpl: posts(fixtures) });
  assert.match(result.html, /First[\s\S]*Last/);
  assert.doesNotMatch(result.html, /Other|private/);
  fixtures[2].replying_to_status = '3';
  const loop = await fetchUrlForIngest({ url: postUrl, lookup, fetchImpl: posts(fixtures) });
  assert.equal(loop.html.match(/reader-post/g).length, 2);
});

test('X articles keep their body, image blocks and quoted posts, with one fetch per status', async () => {
  const article = {
    title: 'Long form',
    content: {
      blocks: [{ type: 'header-two', text: 'Chapter' }, { type: 'atomic', entityRanges: [{ key: 0 }] },
        { type: 'unstyled', text: '<script>Text only</script>' }, ...[1, 1].map(key => ({ type: 'atomic', entityRanges: [{ key }] }))],
      entityMap: [{ key: '0', value: { data: { mediaItems: [{ mediaId: '8' }] } } },
        { key: '1', value: { data: { tweetId: '9' } } }]
    },
    media_entities: [{ media_id: '8', media_info: { original_img_url: 'https://example.org/map.jpg' } }]
  };
  const fetch = posts({ 3: { ...tweet('3', ''), article }, 9: tweet('9', 'Quoted post') });
  const calls = [];
  const result = await fetchUrlForIngest({ url: postUrl, lookup, fetchImpl: href => { calls.push(href); return fetch(href); } });
  assert.equal(result.title, 'Long form');
  assert.match(result.html, /<h2>Chapter<\/h2>[\s\S]*map.jpg[\s\S]*&lt;script&gt;[\s\S]*Quoted post/);
  assert.equal(calls.length, 2);
});

test('an inaccessible post fails rather than saving the X error page', async () => {
  const request = { url: postUrl, lookup, fetchImpl: async () => new Response('JavaScript is not available.') };
  await assert.rejects(fetchUrlForIngest(request), { statusCode: 422 });
  assert.equal((await fetchReadableArticle(request)).ok, false);
});
