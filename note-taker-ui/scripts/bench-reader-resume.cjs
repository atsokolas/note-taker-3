// Run against a production build with every API request intercepted.
// Delays are controlled fixture inputs, not production measurements.
// Usage: node scripts/bench-reader-resume.cjs build 3 /tmp/resume.json
// VERIFY_HISTORY=1 additionally checks reload/back/forward and saves screenshots.
const { chromium } = require('playwright');
const { installDevAuth } = require('../e2e/helpers/session');
const fs = require('fs');
const http = require('http');
const path = require('path');

const root = path.resolve(process.argv[2] || 'build');
const repetitions = Number(process.argv[3] || 3);
const output = process.argv[4] || '/tmp/resume.json';
const id = '100000000000000000000001';
const paragraphs = Array.from({ length: 100 }, (_, i) =>
  `Section ${i + 1}. A fictional illustration of patient observation and careful thinking. We can see the same evidence differently when we consider the other explanation.`);
const source = {
  _id: id, title: 'A Fictional Reading Fixture', author: 'Nora Example', placement: 'reading',
  url: 'https://example.invalid', content: paragraphs.map(p => '<p>' + p + '</p>').join(''), highlights: []
};
const full = paragraphs.join(' ');
const target = paragraphs[48];
const offset = full.indexOf(target);
const anchorAt = (text, start) => ({
  text, prefix: full.slice(Math.max(0, start - 80), start),
  suffix: full.slice(start + text.length, start + text.length + 80), startOffsetApprox: start
});
const place = { anchor: anchorAt(target, offset), ratio: offset / full.length, visitedAt: '2026-12-30T12:00:00Z' };
const markedText = 'patient observation';
const mark = { _id: 'synthetic-mark', text: markedText, anchor: anchorAt(markedText, offset + target.indexOf(markedText)) };
const list = {
  reading: [{ id, title: source.title, ratio: place.ratio, minutes: 10, left: 5 }],
  next: [], saw: [], upNext: { version: 1 }, hasOrder: true
};
const sourcePath = '/articles/' + id;
const placePath = '/api/articles/' + id + '/reading-state';
const marksPath = '/api/articles/' + id + '/highlights';
const delays = { source: 180, place: 450, marks: 700, lazyChunk: 60, readyIntent: 550 };
const mime = {
  '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.avif': 'image/avif', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

const server = http.createServer((req, res) => {
  const requested = path.join(root, new URL(req.url, 'http://localhost').pathname);
  const file = fs.existsSync(requested) && fs.statSync(requested).isFile() ? requested : path.join(root, 'index.html');
  res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});

const sample = async (browser, base, width, height, mode, run) => {
  const context = await browser.newContext({
    viewport: { width, height }, hasTouch: width < 900, serviceWorkers: 'block', reducedMotion: 'reduce'
  });
  try {
    const page = await context.newPage();
    const requests = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await installDevAuth(page);
    await page.route('**/*', async route => {
      const request = route.request();
      const { pathname, origin } = new URL(request.url());
      if (!['fetch', 'xhr'].includes(request.resourceType())) {
        if (origin !== base) return route.abort();
        if (pathname.startsWith('/_vercel/')) return route.fulfill({ body: '', contentType: 'application/javascript' });
        if (request.resourceType() === 'script' && /\/static\/js\/\d+\./.test(pathname)) await wait(delays.lazyChunk);
        return route.continue();
      }
      const reply = json => route.fulfill({ json });
      requests.push({ path: pathname, method: request.method(), t: Date.now() });
      if (pathname === '/api/library/reading' || pathname === '/api/library/reading/next') return reply(list);
      if (pathname === '/api/home') return reply({ kept: [], asks: [], forNow: [], underneath: [] });
      if (pathname === sourcePath) { await wait(delays.source); return reply(source); }
      if (pathname === placePath) { await wait(delays.place); return reply({ readingState: place }); }
      if (pathname === marksPath) { await wait(delays.marks); return reply([mark]); }
      if (pathname === '/api/ui-settings') return reply({ theme: 'light' });
      if (pathname.endsWith('/explorations')) return reply({ explorations: [] });
      return reply([]);
    });

    await page.goto(base);
    const link = page.getByRole('link', { name: 'Resume reading' });
    await link.waitFor({ timeout: 20000 });
    if (mode === 'hover') await link.hover();
    if (mode === 'focus') await link.focus();
    if (['hover', 'focus', 'touch-ready'].includes(mode)) await wait(delays.readyIntent);

    // Measure the first animation frame in which the saved passage is visible;
    // a painted article at the wrong position is a failing sample, not a speedup.
    await page.evaluate(({ target }) => {
      window.__clickAt = null;
      window.__arrivedAt = null;
      window.__wrongPaint = false;
      document.addEventListener('click', event => {
        if (event.target.closest('.evening__resume')) window.__clickAt = performance.now();
      }, true);
      const observe = () => {
        const content = document.querySelector('.article-reader-content');
        const node = content?.querySelector('.is-reading-place');
        const rect = node?.getBoundingClientRect();
        if (window.__clickAt !== null && window.__arrivedAt === null && content?.querySelector('p')) {
          if (node?.textContent === target && rect?.top >= 0 && rect?.top < innerHeight) {
            window.__arrivedAt = performance.now();
            window.__rect = rect.top;
          } else window.__wrongPaint = true;
        }
        requestAnimationFrame(observe);
      };
      requestAnimationFrame(observe);
    }, { target });

    const clickedAt = Date.now();
    if (mode === 'hover') await link.click();
    else if (mode === 'focus') await page.keyboard.press('Enter');
    else if (mode.startsWith('touch')) await link.tap();
    else await link.evaluate(node => node.click());
    await page.waitForFunction(() => window.__arrivedAt !== null, null, { timeout: 20000 });
    const metrics = await page.evaluate(() => ({
      ms: window.__arrivedAt - window.__clickAt, top: window.__rect,
      focus: document.activeElement?.classList.contains('is-reading-place'), wrongPaint: window.__wrongPaint
    }));

    const restored = page.locator('.article-reader-content .is-reading-place');
    const verifyPlace = async () => {
      await restored.waitFor();
      const visible = await restored.evaluate(node => ({ text: node.textContent, top: node.getBoundingClientRect().top }));
      if (visible.text !== target || visible.top < 0 || visible.top >= height) {
        throw Error('Wrong saved position ' + JSON.stringify(visible));
      }
      return visible;
    };
    await page.locator('.article-reader-content .is-reading-place mark').waitFor();
    const late = await verifyPlace();
    if (!metrics.focus || metrics.wrongPaint || errors.length) throw Error(JSON.stringify({ metrics, late, errors }));

    const reads = requests.filter(r => [sourcePath, placePath].includes(r.path)).map(r => ({ ...r, t: r.t - clickedAt }));
    if (reads.filter(r => r.path === sourcePath).length !== 1
      || reads.filter(r => r.path === placePath).length !== 1
      || reads.some(r => r.method !== 'GET')) throw Error('Unexpected requests ' + JSON.stringify(reads));

    if (process.env.VERIFY_HISTORY) {
      await page.screenshot({ path: `/tmp/resume-${width}-${mode}.png` });
      await page.reload();
      await verifyPlace();
      await page.goBack();
      await link.waitFor();
      await page.goForward();
      await verifyPlace();
      if (requests.some(r => r.method === 'PUT' && r.path === placePath)) throw Error('Restore unexpectedly wrote a place');
    }
    return { width, mode, run, ...metrics, lateTop: late.top, requests: reads, errors };
  } finally {
    await context.close();
  }
};

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({
    headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined, args: ['--disable-gpu']
  });
  const samples = [];
  try {
    const cases = [[1440, 930, 'cold'], [1440, 930, 'hover'], [1440, 930, 'focus'],
      [390, 844, 'touch'], [390, 844, 'touch-ready']];
    for (const [width, height, mode] of cases) {
      for (let run = 0; run < repetitions; run++) {
        const row = await sample(browser, base, width, height, mode, run);
        samples.push(row);
        console.log(JSON.stringify(row));
      }
    }
    fs.writeFileSync(output, JSON.stringify({ delays, samples }, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
