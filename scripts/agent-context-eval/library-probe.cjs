const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium, webkit } = require('../../note-taker-ui/node_modules/playwright');

const [buildDirectory, artifactsDirectory] = process.argv.slice(2);
const build = path.resolve(buildDirectory);
const artifacts = path.resolve(artifactsDirectory);
const index = path.join(build, 'index.html');
assert.ok(fs.existsSync(index), 'Build the UI before running the Library probes.');
fs.mkdirSync(artifacts, { recursive: true });

const id = number => String(number).padStart(24, '0');
const rows = Object.fromEntries(['later', 'kept'].map((scope, index) => [scope,
  Array.from({ length: 38 }, (_, ordinal) => ({
    _id: id(1000 + index * 100 + ordinal),
    title: `${scope === 'later' ? 'Nightstand' : 'Kept'} ${ordinal === 0 ? 'granite' : 'quartz'} ${String(ordinal + 1).padStart(2, '0')}`,
    placement: scope === 'later' ? 'later' : 'active',
    evergreen: scope === 'kept',
    url: `https://example.invalid/${scope}/${ordinal}`,
    createdAt: new Date(Date.UTC(2026, 10, ordinal + 1, 12)).toISOString()
  }))
]));
const articleFor = key => [...rows.later, ...rows.kept].find(item => item._id === key);
const shelves = {
  room: 'library', generatedAt: '2026-12-04T12:00:00Z',
  shelves: {
    folders: [], feedTopics: [], piles: { later: [], setAside: [] }, counts: {
      articles: 76, rawArticles: 76, unfiledArticles: 76, keptArticles: 38,
      laterArticles: 38, setAsideArticles: 0, suppressedArticles: 0
    }
  }
};
const types = {
  '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2'
};

const server = http.createServer((req, res) => {
  const requested = path.resolve(build, `.${new URL(req.url, 'http://127.0.0.1').pathname}`);
  const file = requested.startsWith(`${build}${path.sep}`) && fs.statSync(requested, { throwIfNoEntry: false })?.isFile()
    ? requested : index;
  res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});

function fixture(url) {
  const pathname = url.pathname;
  if (pathname === '/api/library/collection') {
    const scope = url.searchParams.get('scope');
    const query = (url.searchParams.get('query') || '').toLowerCase();
    const candidates = (rows[scope] || [...rows.later, ...rows.kept])
      .filter(row => row.title.toLowerCase().includes(query));
    if (url.searchParams.get('sort') !== 'oldest') candidates.reverse();
    const offset = Number(url.searchParams.get('offset') || 0);
    const limit = Number(url.searchParams.get('limit') || 40);
    return {
      items: candidates.slice(offset, offset + limit), total: candidates.length,
      nextOffset: offset + limit < candidates.length ? offset + limit : null
    };
  }
  if (pathname === '/api/library/shelves') return shelves;
  if (pathname === '/api/library/collection/traces') return { traces: [] };
  const articleId = pathname.match(/^\/articles\/(\d+)$/)?.[1];
  if (articleId && articleFor(articleId)) {
    return { ...articleFor(articleId), content: '<p>A synthetic quartz reading with ample text to scroll.</p>'.repeat(85) };
  }
  if (pathname.includes('/highlights') || pathname.endsWith('/folders')) return [];
  return {};
}

async function configure(page, origin) {
  page.setDefaultTimeout(5500);
  await page.addInitScript(() => {
    localStorage.setItem('token', `x.${btoa(JSON.stringify({ id: 'library-fixture', exp: 9999999999 }))}.x`);
    localStorage.setItem('noeis.wikiOnboardingComplete::library-fixture', 'true');
  });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/_vercel/')) return route.fulfill({ contentType: 'application/javascript', body: '' });
    if (url.pathname.startsWith('/api/') ||
      (/^\/articles\/\d+$/.test(url.pathname) && route.request().resourceType() !== 'document')) {
      return route.fulfill({ json: fixture(url) });
    }
    return route.continue();
  });
}

const shelfPath = scope => `/library?scope=${scope}&aq=quartz&sort=oldest`;
const back = page => page.getByRole('button', { name: /back to library/i })
  .or(page.getByRole('link', { name: /back to library/i })).first();
const title = (page, row) => page.getByRole('button', { name: row.title, exact: true })
  .or(page.getByRole('link', { name: row.title, exact: true })).first();

function scrollPosition(element) {
  let node = element.parentElement;
  while (node && (node.scrollHeight <= node.clientHeight || !/auto|scroll/.test(getComputedStyle(node).overflowY))) {
    node = node.parentElement;
  }
  return node?.scrollTop ?? window.scrollY;
}

async function open(page, row) {
  const locator = title(page, row);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await locator.scrollIntoViewIfNeeded();
  const before = await locator.evaluate(scrollPosition);
  assert.ok(before > 120, `Fixture title must begin down the shelf, got ${before}`);
  await locator.click();
  await back(page).waitFor();
  await page.getByRole('heading', { name: row.title, exact: true }).first().waitFor();
  return before;
}

async function verifyReturn(page, row, before) {
  const locator = title(page, row);
  await locator.waitFor();
  let observation;
  const deadline = Date.now() + 1800;
  do {
    observation = { focused: await locator.evaluate(el => el === document.activeElement), top: await locator.evaluate(scrollPosition) };
    if (observation.focused && Math.abs(observation.top - before) <= 24) return observation;
    await page.waitForTimeout(60);
  } while (Date.now() < deadline);
  throw new Error(`Expected focused origin at ${before}; found ${JSON.stringify(observation)}`);
}

async function runViewport(browserType, width, origin) {
  const browser = await browserType.launch();
  try {
    const page = await browser.newPage({ viewport: { width, height: 850 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await configure(page, origin);
    const checks = {};
    const check = async (name, run) => {
      try { checks[name] = { pass: true, value: await run() }; }
      catch (error) { checks[name] = { pass: false, detail: String(error.message).replaceAll(origin, '') }; }
    };
    const shot = async name => page.screenshot({ path: path.join(artifacts, `${width}-${name}.png`), animations: 'disabled' });
    const row = rows.later[25];
    let before;
    const resultOrder = () => page.locator('[data-source-id]').evaluateAll(elements => elements.map(el => el.getAttribute('data-source-id')));
    let initialOrder;
    await check('readerTop', async () => {
      await page.goto(`${origin}${shelfPath('later')}`);
      await title(page, row).waitFor();
      initialOrder = await resultOrder();
      before = await open(page, row);
      const top = await page.getByRole('heading', { name: row.title, exact: true }).first().evaluate(scrollPosition);
      assert.ok(top <= 12, `Reader opened at ${top}`);
      return top;
    });
    await shot('reader');
    await check('readerBack', async () => {
      assert.notEqual(before, undefined, 'Could not open a shelf title');
      await back(page).click();
      return verifyReturn(page, row, before);
    });
    await check('filters', async () => {
      const actual = new URL(page.url());
      const expected = new URL(`${origin}${shelfPath('later')}`);
      for (const [key, value] of expected.searchParams) assert.equal(actual.searchParams.get(key), value);
      assert.equal(actual.searchParams.get('articleId'), null);
      await title(page, row).waitFor();
      assert.equal(await page.getByRole('searchbox').inputValue(), 'quartz');
      assert.equal(await title(page, rows.later[0]).count(), 0, 'The nonmatching title stays outside the result');
      assert.deepEqual(await resultOrder(), initialOrder, 'The result order survives return');
    });
    await shot('return');
    await check('browserBack', async () => {
      await page.goto(`${origin}${shelfPath('later')}`);
      before = await open(page, row);
      await page.goBack();
      return verifyReturn(page, row, before);
    });
    await check('independentShelf', async () => {
      const other = rows.kept[13];
      const nav = page.getByRole('navigation', { name: 'Shelves' });
      const shelf = nav.getByRole('button', { name: 'Kept', exact: true });
      if (width === 430 && !await shelf.isVisible()) await nav.locator('details > summary').first().click();
      await shelf.click();
      const otherTop = await open(page, other);
      assert.notEqual(otherTop, before, 'Fixture shelves must use separate positions');
      await back(page).click();
      assert.equal(new URL(page.url()).searchParams.get('scope'), 'kept');
      return verifyReturn(page, other, otherTop);
    });
    await check('directLink', async () => {
      // A direct load in the same tab is deliberately preceded by an actual shelf visit.
      const direct = `${origin}${shelfPath('later')}&articleId=${rows.later[3]._id}`;
      await page.goto(direct);
      await page.getByRole('heading', { name: rows.later[3].title, exact: true }).first().waitFor();
      await back(page).click();
      await title(page, row).waitFor();
      await page.waitForTimeout(350);
      const observed = await title(page, row).evaluate(el => ({
        focusedRow: document.activeElement?.closest('[data-source-id]')?.getAttribute('data-source-id') || '',
        oldTitleFocused: el === document.activeElement
      }));
      assert.equal(observed.focusedRow, '');
      assert.equal(observed.oldTitleFocused, false);
      const top = await title(page, row).evaluate(scrollPosition);
      assert.ok(top <= 120, `Direct link restored stale shelf scroll ${top}`);
      return { ...observed, top };
    });
    return checks;
  } finally {
    await browser.close();
  }
}

async function main() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const viewportResults = {};
  try {
    for (const [browser, width] of [[chromium, 1440], [webkit, 1320], [chromium, 430]]) {
      viewportResults[width] = await runViewport(browser, width, origin);
    }
    const names = ['readerTop', 'readerBack', 'browserBack', 'filters', 'independentShelf', 'directLink'];
    const scores = Object.fromEntries(names.map(name => [name, Number(Object.values(viewportResults).every(checks => checks[name]?.pass))]));
    const result = { scores, viewportResults };
    fs.writeFileSync(path.join(artifacts, 'observations.json'), `${JSON.stringify(result, null, 2)}\n`);
    console.log(JSON.stringify(scores));
  } finally {
    server.close();
  }
}

main().catch(error => {
  console.error(error.message.replace(/http:\/\/127\.0\.0\.1:\d+/g, ''));
  process.exitCode = 1;
});
