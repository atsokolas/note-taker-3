/* Run from the checkout with esbuild available and the UI dependencies installed.
   node scripts/bench_reader_media.cjs /path/to/baseline-checkout
   Both checkouts need the same UI dependencies. This times markup only. */
const path = require('node:path');
const { buildSync } = require('esbuild');
const { chromium } = require('../note-taker-ui/node_modules/playwright-core');

async function compare(baseline) {
  if (!baseline) throw new Error('Pass a path to the baseline checkout.');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage();
    await page.route('**/*', route => route.abort());
    for (const [name, root] of [['before', baseline], ['after', process.cwd()]]) {
      const bundle = buildSync({
        entryPoints: [path.resolve(root, 'note-taker-ui/src/utils/highlightMarkup.js')],
        bundle: true, write: false, minify: true, globalName: 'Reader'
      });
      const content = bundle.outputFiles[0].text + ';window.' + name + '=Reader.renderArticleContentWithHighlights';
      await page.addScriptTag({ content });
    }
    for (const size of [100, 1000]) {
      const samples = await page.evaluate(measure, size);
      for (const [name, values] of Object.entries(samples)) {
        const sorted = values.slice(4).sort((a, b) => a - b);
        console.log({ size, name, n: sorted.length, medianMs: (sorted[9] + sorted[10]) / 2, p95Ms: sorted[18] });
      }
    }
  } finally {
    await browser.close();
  }
}

function measure(size) {
  const content = Array.from({ length: size }, (_, i) =>
    `<p>Paragraph ${i} the source of an interesting observation, repeated with enough words to make a paragraph.</p>` +
    (i % 10 ? '' : `<figure><img src="/image.jpg" alt="chart" width="600" height="400"><figcaption>Figure ${i}</figcaption></figure>`)
  ).join('');
  const article = { url: 'https://example.org/essay', content };
  const marks = Array.from({ length: size / 10 }, (_, i) => ({ _id: String(i), text: 'Paragraph ' + i * 10 + ' the source' }));
  const samples = { before: [], after: [] };
  for (let i = 0; i < 24; i++) {
    const text = {};
    for (const name of i % 2 ? ['after', 'before'] : ['before', 'after']) {
      const start = performance.now();
      const result = window[name](article, marks);
      samples[name].push(performance.now() - start);
      const doc = new DOMParser().parseFromString(result, 'text/html');
      if (doc.querySelectorAll('mark').length !== marks.length || doc.images.length !== marks.length) {
        throw new Error('Missing media or marks');
      }
      text[name] = doc.body.textContent;
    }
    if (text.before !== text.after) throw new Error('Reader text changed');
  }
  return samples;
}

compare(process.argv[2]).catch(error => { console.error(error); process.exitCode = 1; });
