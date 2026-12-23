const assert = require('assert');
const PDFDocument = require('pdfkit');
const {
  extractReadableText,
  extractTitle,
  fetchUrlForIngest,
  normalizeIngestText,
  stripHtml,
  stripSiteSuffix
} = require('./urlTextIngest');

/* Never resolve a real name in a test: the guard calls DNS, and a suite that
   does is a suite that fails on a plane. */
const publicLookup = async () => [{ address: '93.184.216.34' }];

const run = async () => {
  // Zero-padded numeric references are what Wikipedia emits. The old decoder
  // matched &#39; but not &#039;, so a new user's first page was titled
  // "Goodhart&#039;s law - Wikipedia" on production.
  assert.strictEqual(
    extractTitle('<title>Goodhart&#039;s law - Wikipedia</title>'),
    "Goodhart's law - Wikipedia"
  );
  assert.strictEqual(extractTitle('<title>Caf&#233; culture</title>'), 'Café culture');
  assert.strictEqual(extractTitle('<title>&#x27;Hex&#x27; escapes</title>'), "'Hex' escapes");
  assert.strictEqual(extractTitle('<title>Tom &amp; Jerry</title>'), 'Tom & Jerry');
  // An escaped ampersand must not be decoded twice into a live entity.
  assert.strictEqual(extractTitle('<title>&amp;#039; stays literal</title>'), '&#039; stays literal');

  const html = `
    <html>
      <head><title>Example &amp; Test</title><style>.x{}</style></head>
      <body>
        <nav>Ignore nav</nav>
        <article><h1>Example</h1><p>First paragraph.</p><p>Second &amp; third.</p></article>
      </body>
    </html>
  `;
  assert.strictEqual(extractTitle(html), 'Example & Test');
  assert.ok(extractReadableText(html).includes('First paragraph.'));
  assert.ok(!extractReadableText(html).includes('.x{}'));
  assert.strictEqual(stripHtml('<p>A&nbsp;B&amp;C</p>'), 'A B&C');
  assert.strictEqual(normalizeIngestText(' a \r\n b '), 'a\n b');

  const result = await fetchUrlForIngest({
    url: 'https://example.com/post',
    lookup: publicLookup,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      headers: { get: (name) => (String(name).toLowerCase() === 'content-type' ? 'text/html' : null) },
      text: async () => html
    })
  });
  assert.strictEqual(result.url, 'https://example.com/post');
  assert.strictEqual(result.title, 'Example & Test');
  assert.ok(result.text.includes('Second & third.'));

  const pdfBytes = await new Promise((resolve) => {
    const doc = new PDFDocument({ info: { Title: 'A PDF title' } });
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.text('Readable PDF text.');
    doc.end();
  });
  const pdfFetch = async () => new Response(pdfBytes, { headers: { 'content-type': 'application/pdf' } });
  const pdf = await fetchUrlForIngest({ url: 'https://example.com/paper.pdf', lookup: publicLookup, fetchImpl: pdfFetch });
  assert.strictEqual(pdf.title, 'A PDF title');
  assert.ok(pdf.text.includes('Readable PDF text.'));
  const largePdf = await fetchUrlForIngest({
    url: 'https://example.com/paper.pdf', lookup: publicLookup,
    fetchImpl: async () => new Response(Buffer.concat([pdfBytes, Buffer.alloc(2 * 1024 * 1024)]), { headers: { 'content-type': 'application/pdf' } })
  });
  assert.ok(largePdf.text.includes('Readable PDF text.'));
  const brokenPdf = await fetchUrlForIngest({
    url: 'https://example.com/broken.pdf', lookup: publicLookup,
    fetchImpl: async () => new Response('broken PDF', { headers: { 'content-type': 'application/pdf' } })
  });
  // A PDF that will not open yields no text, never its raw bytes.
  assert.strictEqual(brokenPdf.text, '');
  await assert.rejects(() => fetchUrlForIngest({
    url: 'https://example.com/large', lookup: publicLookup,
    fetchImpl: async () => new Response('', { headers: { 'content-type': 'text/plain', 'content-length': String(2 * 1024 * 1024 + 1) } })
  }), error => error.statusCode === 413 && error.message === 'That URL exceeds the size limit.');

  // Still refused, now by the guard and in its words rather than ours.
  await assert.rejects(
    () => fetchUrlForIngest({ url: 'file:///tmp/x' }),
    /public HTTP\(S\)/
  );

  // A direct X link can now fail explicitly. On other URLs even a notice
  // with a logo must leave neither words nor an image-only article to save.
  const notice = async () => new Response(
    '<title>X</title><body><h1>JavaScript is not available.</h1><p>Please enable JavaScript.</p><img src="/logo.jpg"></body>',
    { headers: { 'content-type': 'text/html' } }
  );
  await assert.rejects(() => fetchUrlForIngest({
    url: 'https://x.com/someone/status/1', lookup: publicLookup, fetchImpl: notice
  }), { statusCode: 422 });
  const walled = await fetchUrlForIngest({
    url: 'https://example.org/notice', lookup: publicLookup, fetchImpl: notice
  });
  assert.strictEqual(walled.text, '');
  assert.strictEqual(walled.html, '');

  // A page titles itself for a browser tab. A library of "X - Wikipedia" reads as
  // a shelf of Wikipedia rather than a shelf of ideas, so the publication comes off
  // the end — but only when something actually claims that half is a publication.
  assert.strictEqual(
    stripSiteSuffix('Survivorship bias - Wikipedia', { siteName: 'Wikipedia', hostname: 'en.wikipedia.org' }),
    'Survivorship bias'
  );

  // The host answers it when the page never names itself.
  assert.strictEqual(
    stripSiteSuffix('The Tail End | Wait But Why', { hostname: 'waitbutwhy.com' }),
    'The Tail End'
  );

  // A subtitle is part of the work. Nothing claims this half is a publisher.
  assert.strictEqual(
    stripSiteSuffix('Fooled by Randomness - The Hidden Role of Chance', {
      siteName: 'Penguin Random House', hostname: 'penguinrandomhouse.com'
    }),
    'Fooled by Randomness - The Hidden Role of Chance'
  );

  ['-', '|', '\u2013', '\u2014', ':', '\u00b7'].forEach((separator) => {
    assert.strictEqual(
      stripSiteSuffix(`Goodhart's law ${separator} Wikipedia`, { siteName: 'Wikipedia', hostname: 'en.wikipedia.org' }),
      "Goodhart's law",
      `separator ${separator} left the publication attached`
    );
  });

  // Stripping a title down to nothing is worse than leaving the suffix on.
  assert.strictEqual(
    stripSiteSuffix('Wikipedia', { siteName: 'Wikipedia', hostname: 'en.wikipedia.org' }),
    'Wikipedia'
  );

  // With no idea what the publication is, guessing would eat real titles.
  assert.strictEqual(stripSiteSuffix('Some page - Somewhere', {}), 'Some page - Somewhere');

  // End to end: the suffix is gone by the time the source reaches the library.
  const suffixed = await fetchUrlForIngest({
    url: 'https://en.wikipedia.org/wiki/Goodhart',
    lookup: publicLookup,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      headers: { get: (name) => (String(name).toLowerCase() === 'content-type' ? 'text/html' : null) },
      text: async () => '<html><head><meta property="og:site_name" content="Wikipedia">'
        + '<title>Goodhart&#039;s law - Wikipedia</title></head><body><p>A law.</p></body></html>'
    })
  });
  assert.strictEqual(suffixed.title, "Goodhart's law");

  /* The URL is pasted by a person and fetched by the server, which is the shape
     of every SSRF. A paste that resolves inward must never reach the network. */
  await assert.rejects(
    () => fetchUrlForIngest({
      url: 'http://169.254.169.254/latest/meta-data/',
      fetchImpl: async () => { throw new Error('the server should never have fetched this'); }
    }),
    /public IP addresses/
  );
  await assert.rejects(
    () => fetchUrlForIngest({
      url: 'http://localhost/admin',
      fetchImpl: async () => { throw new Error('the server should never have fetched this'); }
    }),
    /public host/
  );

  console.log('urlTextIngest tests passed');
};

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
