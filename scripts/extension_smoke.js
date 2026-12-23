#!/usr/bin/env node
/* Loads the packed extension in Chromium and walks a reader through it,
 * against a stubbed Noeis API:
 *
 *   signed out -> noeis.io signs the toolbar in and hands it the theme
 *   -> save an article -> mark a passage that runs through an italic
 *   -> the margin offers a notebook entry, the Partner, a view to hold,
 *      the view it bears on (due), and an earlier passage
 *   -> file it -> reopen the page and the mark is drawn again
 *   -> a fresh save hears that the piece argues with a view.
 *
 * The packed copy gets one test-only grant, host access to the local
 * article server, because a test cannot press the toolbar button that gives
 * activeTab. Screenshots land in SMOKE_SHOTS when it is set. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const assert = require('assert');

// The margin reaches the API through the extension's service worker; this is
// what lets the stubbed API answer it too.
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';
const { chromium } = require('playwright');
const { pack } = require('./pack_extension');

const API = 'https://note-taker-3-unrg.onrender.com';
const SHOTS = process.env.SMOKE_SHOTS || '';
const TOKEN = `x.${Buffer.from(JSON.stringify({ id: 'u1', username: 'reader' })).toString('base64url')}.y`;
const ARTICLE = `<!doctype html><html><head><title>Why reading compounds</title>
<meta property="article:published_time" content="2026-10-01"></head>
<body style="font: 19px/1.6 Georgia; max-width: 640px; margin: 64px auto; padding: 0 16px">
<article><h1>Why reading compounds</h1><p class="byline">By Jane Writer</p>
<p id="lead">Reading compounds when you mark the passages that matter. <em>Most of what you read</em> is forgotten within a week, and the rest becomes how you think.</p>
<p>${'A second paragraph carries the argument further so the page reads as an article. '.repeat(6)}</p>
<p>Membership models hold up in downturns because the fee arrives before the shopping does.</p>
</article></body></html>`;
const THEME = process.env.SMOKE_THEME || 'light';
const NOEIS = `<!doctype html><html data-ui-theme="${THEME}"><head><link rel="stylesheet" href="/theme.css">
<script>localStorage.setItem('token', '${TOKEN}')</script></head><body>Noeis</body></html>`;
const THEME_CSS = fs.readFileSync(path.join(__dirname, '..', 'note-taker-ui/src/styles/semantic-theme.css'), 'utf8');

const calls = [];
const state = { saved: null, pushback: false, expireCapture: false, captured: null };
const answer = ({ method, url, body }) => {
  const { pathname, searchParams } = new URL(url);
  calls.push(`${method} ${pathname}`);
  if (pathname === '/api/articles/by-url') return state.saved;
  if (pathname === '/api/folders') return method === 'POST' ? { _id: 'f9', name: body.name } : [{ _id: 'f1', name: 'Investing' }];
  if (pathname === '/save-article') {
    assert.ok(body.content.includes('Reading compounds'), 'the article body is read off the page');
    assert.strictEqual(body.author, 'Jane Writer');
    return { _id: 'a1', title: body.title, placement: body.placement };
  }
  if (pathname === '/articles/a1/highlights') {
    if (body.captureId) state.captured = body;
    state.saved = { _id: 'a1', title: 'Why reading compounds', createdAt: '2026-10-16T00:00:00Z', highlights: [{ _id: 'h1', text: body.text }] };
    return { highlight: { _id: 'h1', text: body.text } };
  }
  if (pathname === '/api/notebook') return [{ _id: 'n1', title: 'On memory' }, { _id: 'n2', title: 'Old', board: { archivedAt: '2026-01-01' } }];
  if (pathname === '/api/judgment/margin') {
    return {
      view: { pageId: 'v1', view: 'Most reading is wasted.', dueBy: '2026-10-12T12:00:00Z' },
      before: { articleId: 'a0', highlightId: 'h0', title: 'On notes', text: 'What you mark, you keep.', savedAt: '2026-03-03' }
    };
  }
  if (pathname.startsWith('/api/judgment/pages/v1/evidence')) return { idempotent: false, body };
  if (pathname === '/api/judgment/pushes-against') {
    assert.strictEqual(searchParams.get('articleId'), 'a1');
    return { reading: state.pushback ? { pageId: 'v2', view: 'Membership models are fragile.', proposal: { id: 'p1', provenance: { after: 'Membership models hold up in downturns because the fee arrives before the shopping does.' } } } : null };
  }
  return {};
};

/* The margin's shadow root is closed, so the page cannot read a reader's
   views out of it; the test reads and presses it through the DevTools
   protocol, which can. */
const marginSessions = new WeakMap();
const inMargin = async (page) => {
  if (!marginSessions.has(page)) marginSessions.set(page, await page.context().newCDPSession(page));
  const cdp = marginSessions.get(page);
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const find = (node, test) => (test(node) ? node : [...(node.children || []), ...(node.shadowRoots || [])]
    .reduce((found, child) => found || find(child, test), null));
  const shadow = find(root, node => node.nodeName === 'NOEIS-MARGIN')?.shadowRoots?.[0];
  const textOf = node => (node.nodeType === 3 ? node.nodeValue : (node.nodeName === 'STYLE' ? '' : (node.children || []).map(textOf).join('')));
  const match = (tag, className) => find(shadow, node => node.nodeName === tag
    && node.attributes?.some((value, i) => i % 2 === 0 && value === 'class' && node.attributes[i + 1].split(' ').includes(className)));
  return {
    text: shadow ? textOf(shadow) : '',
    measure: async (tag, className) => {
      const node = match(tag, className);
      assert.ok(node, `the margin renders ${className}`);
      const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: node.backendNodeId });
      const { result } = await cdp.send('Runtime.callFunctionOn', {
        objectId: object.objectId, returnByValue: true,
        functionDeclaration: `function () { return { ...this.getBoundingClientRect().toJSON(), hidden: this.hidden, expanded: this.getAttribute('aria-expanded'), focused: this.getRootNode().activeElement === this }; }`
      });
      return result.value;
    },
    focus: (tag, className) => cdp.send('DOM.focus', { backendNodeId: match(tag, className).backendNodeId }),
    press: async (label) => {
      const button = find(shadow, node => node.nodeName === 'BUTTON' && textOf(node).trim() === label);
      assert.ok(button, `the margin offers “${label}”`);
      await cdp.send('DOM.scrollIntoViewIfNeeded', { backendNodeId: button.backendNodeId });
      const { model } = await cdp.send('DOM.getBoxModel', { backendNodeId: button.backendNodeId });
      const [x1, y1, , , x3, y3] = model.content;
      await page.mouse.click((x1 + x3) / 2, (y1 + y3) / 2);
    }
  };
};

const waitForMarginText = async (page, text) => {
  const deadline = Date.now() + 15000;
  let margin;
  do {
    margin = await inMargin(page);
    if (margin.text.includes(text)) return margin;
    await page.waitForTimeout(200);
  } while (Date.now() < deadline);
  assert.fail(`the margin did not show “${text}”. It contained “${margin.text}”`);
};

const shot = async (page, name) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

(async () => {
  const { out } = pack();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noeis-extension-'));
  fs.cpSync(out, dir, { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  manifest.host_permissions.push('http://127.0.0.1/*');
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

  const server = http.createServer((_req, res) => res.end(ARTICLE)).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const articleUrl = `http://127.0.0.1:${server.address().port}/why-reading-compounds`;

  const context = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'noeis-profile-')), {
    headless: true,
    channel: 'chromium',
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`]
  });
  const errors = [];
  context.on('weberror', error => errors.push(error.error().message));
  await context.route(`${API}/**`, async (route) => {
    const request = route.request();
    try {
      if (state.expireCapture && new URL(request.url()).pathname === '/articles/a1/highlights') {
        state.expireCapture = false;
        return route.fulfill({ status: 401, json: { error: 'Session expired' } });
      }
      await route.fulfill({ json: answer({ method: request.method(), url: request.url(), body: request.postDataJSON?.() || null }) });
    } catch (error) {
      errors.push(error.message);
      await route.fulfill({ status: 500, json: { error: error.message } });
    }
  });
  await context.route('https://www.noeis.io/**', route => route.fulfill(route.request().url().endsWith('/theme.css')
    ? { contentType: 'text/css', body: THEME_CSS }
    : { contentType: 'text/html', body: NOEIS }));

  let [worker] = context.serviceWorkers();
  worker ||= await context.waitForEvent('serviceworker');
  const id = new URL(worker.url()).host;

  const reader = await context.newPage();
  await reader.setViewportSize({ width: 1440, height: 900 });
  await reader.goto(articleUrl);

  /* The popup, opened the way the toolbar opens it: on the reader's tab. */
  const popup = async () => {
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width: 360, height: 560 });
    await page.addInitScript((url) => {
      const query = chrome.tabs.query.bind(chrome.tabs);
      chrome.tabs.query = async options => (options?.active
        ? (await query({})).filter(tab => tab.url === url)
        : query(options));
    }, articleUrl);
    await page.goto(`chrome-extension://${id}/popup.html`);
    return page;
  };

  try {
    let card = await popup();
    await card.waitForSelector('body[data-view="signin"]');
    await shot(card, 'popup-signin');
    await card.close();

    /* noeis.io signs the toolbar in, says the extension is here, and lends its theme. */
    const noeis = await context.newPage();
    await noeis.goto('https://www.noeis.io/library');
    await noeis.waitForFunction(() => document.documentElement.dataset.noeisExtensionAuth === 'connected');
    const stored = await worker.evaluate(() => chrome.storage.local.get(['token', 'palette']));
    assert.ok(stored.token, 'signing in on noeis.io signs the toolbar in');
    assert.ok(stored.palette['--noeis-paper'] && stored.palette['--noeis-ink'], 'the reader’s theme travels');
    await noeis.close();

    card = await popup();
    await card.waitForSelector('body[data-view="page"]');
    await card.waitForSelector('#folder option[value="f1"]', { state: 'attached' });
    assert.strictEqual(await card.textContent('#pageTitle'), 'Why reading compounds');
    assert.strictEqual(await card.textContent('#who'), 'Signed in as reader');
    await shot(card, 'popup-save');
    await card.selectOption('#folder', 'f1');
    await card.click('#save');
    await card.waitForSelector('#receipt:has-text("Saved in your Library · Investing")');
    await shot(card, 'popup-saved');
    await card.close();

    /* A passage through an italic: one mark per text node it touches. */
    await reader.bringToFront();
    await reader.evaluate(() => {
      const lead = document.getElementById('lead');
      const range = document.createRange();
      range.setStart(lead.firstChild, 0);
      range.setEnd(lead.querySelector('em').firstChild, 10);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await reader.waitForTimeout(100);
    await shot(reader, 'margin-pill');
    await (await inMargin(reader)).press('Mark');
    await reader.waitForFunction(() => document.querySelectorAll('noeis-mark').length === 2);
    assert.strictEqual(await reader.evaluate(() => [...document.querySelectorAll('noeis-mark')].map(m => m.textContent).join('')),
      'Reading compounds when you mark the passages that matter. Most of wh');
    await reader.waitForFunction(() => getComputedStyle(document.querySelector('noeis-mark')).backgroundColor !== 'rgba(0, 0, 0, 0)');
    const margin = await waitForMarginText(reader, 'You marked something like this in On notes');
    await shot(reader, 'margin-card-1440');
    assert.ok(calls.includes('POST /api/judgment/margin'), 'the margin reads the passage against what you hold');
    ['Add to “On memory”', 'Ask Partner about this', 'I think this is right',
      'This is about your view that Most reading is wasted.', 'Did it hold up?',
      'You marked something like this in On notes'].forEach(words => assert.ok(margin.text.includes(words), `the margin says “${words}”`));
    assert.ok(!margin.text.includes('Old'), 'an archived notebook entry is not offered');
    await margin.press('For');
    await waitForMarginText(reader, 'Filed for your view.');
    await (await inMargin(reader)).press('Add to “On memory”');
    await waitForMarginText(reader, 'Added to On memory');
    assert.ok(calls.includes('POST /api/notebook/n1/append-highlight'));

    for (const width of [1320, 430, 320]) {
      await reader.setViewportSize({ width, height: 900 });
      await reader.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await shot(reader, `margin-card-${width}`);
      let margin = await inMargin(reader);
      const panel = await margin.measure('DIV', 'mark-actions');
      if (width === 1320) {
        assert.ok(panel.height > 0 && !panel.hidden, 'a wide gutter still shows the actions');
        continue;
      }
      const staysClear = async () => {
        const card = await (await inMargin(reader)).measure('ASIDE', 'card');
        const marks = await reader.locator('noeis-mark').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()));
        assert.ok(marks.every(mark => card.bottom <= mark.top || card.top >= mark.bottom), 'the card clears the marked passage');
        assert.ok(card.top >= 0 && card.bottom <= 900 && card.left >= 0 && card.right <= width, 'the card fits the viewport');
        return card;
      };
      assert.ok(panel.hidden, 'without a gutter, actions start collapsed');
      const toggle = await margin.measure('BUTTON', 'card-toggle');
      assert.ok(toggle.width >= 44 && toggle.height >= 44, 'the actions toggle has a usable touch target');
      const receipt = await staysClear();
      assert.ok(receipt.height <= 64, 'the initial mark receipt is one line');
      await margin.focus('BUTTON', 'card-toggle');
      await reader.keyboard.press('Enter');
      margin = await inMargin(reader);
      assert.strictEqual((await margin.measure('BUTTON', 'card-toggle')).expanded, 'true');
      assert.ok((await margin.measure('DIV', 'mark-actions')).height > 0, 'keyboard disclosure opens the original actions');
      assert.ok((await staysClear()).height > receipt.height, 'opening the panel reveals more than the receipt');
      await shot(reader, `margin-card-${width}-expanded`);
      await reader.keyboard.press('Escape');
      assert.ok((await margin.measure('ASIDE', 'card')).hidden, 'Escape dismisses the card');
      assert.strictEqual(await reader.evaluate(() => document.activeElement.tagName), 'NOEIS-MARK');
      await reader.keyboard.press('Enter');
      await reader.waitForTimeout(200);
      const reopened = await inMargin(reader);
      assert.ok((await reopened.measure('DIV', 'mark-actions')).hidden, 'Enter reopens a compact receipt at the same mark');
      assert.ok((await reopened.measure('BUTTON', 'card-toggle')).focused, 'keyboard reopening focuses Actions');
    }

    await reader.setViewportSize({ width: 320, height: 480 });
    await reader.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await (await inMargin(reader)).press('Actions');
    const compact = await waitForMarginText(reader, 'This is about your view that Most reading is wasted.');
    const upperCard = await compact.measure('ASIDE', 'card');
    const firstMarkTop = await reader.locator('noeis-mark').first().evaluate(mark => mark.getBoundingClientRect().top);
    assert.ok(upperCard.top >= 0 && upperCard.bottom <= firstMarkTop, 'the expanded card uses the room above when below is tight');
    await compact.press('For');
    await waitForMarginText(reader, 'Filed for your view.');
    await reader.locator('noeis-mark').first().evaluate(mark => mark.replaceWith(...mark.childNodes));
    await reader.setViewportSize({ width: 1440, height: 900 });
    await reader.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.ok(!(await (await inMargin(reader)).measure('DIV', 'mark-actions')).hidden, 'the saved actions remain visible if the page replaces the mark');

    /* Reopening the page draws what was marked. */
    await reader.reload();
    card = await popup();
    await card.waitForSelector('#receipt:has-text(", 1 highlight.")');
    assert.match(await card.textContent('#receipt'), /Already saved/);
    await shot(card, 'popup-already-saved');
    await card.close();
    await reader.waitForFunction(() => document.querySelectorAll('noeis-mark').length === 2);

    /* A fresh save listens for the view the piece argues with. */
    state.saved = null;
    state.pushback = true;
    await reader.reload();
    card = await popup();
    await card.waitForSelector('#folder option[value="f1"]', { state: 'attached' });
    await card.getByRole('button', { name: 'Add to Up next' }).click();
    await card.click('#save');
    await card.waitForSelector('#receipt:has-text("Saved in Up next")');
    await card.close();
    await reader.waitForFunction(() => document.querySelector('noeis-margin'));
    const pushback = 'This piece argues against your view that Membership models are fragile';
    await waitForMarginText(reader, pushback);
    await shot(reader, 'margin-pushback');

    /* An expired session between the article and the mark keeps the chosen
       folder and passage, even after the page selection is gone. */
    state.saved = null;
    state.expireCapture = true;
    await reader.reload();
    const selected = await reader.evaluate(() => {
      const phrase = document.querySelector('#lead em');
      getSelection().selectAllChildren(phrase);
      return phrase.textContent;
    });
    card = await popup();
    await card.waitForSelector('#folder option[value="f1"]', { state: 'attached' });
    await card.selectOption('#folder', 'f1');
    await card.getByRole('button', { name: 'Add to Up next' }).click();
    const saves = calls.filter(call => call === 'POST /save-article').length;
    await card.click('#save');
    await card.waitForSelector('body[data-view="signin"] #signInCapture:visible');
    const draft = await worker.evaluate(() => chrome.storage.local.get('noeis.capture:u1'));
    assert.strictEqual(draft['noeis.capture:u1'].anchor.text, selected);
    assert.strictEqual(draft['noeis.capture:u1'].placement, 'later');
    assert.strictEqual(draft['noeis.capture:u1'].folderId, 'f1');
    await card.close();
    await reader.evaluate(() => getSelection().removeAllRanges());
    await worker.evaluate(token => chrome.storage.local.set({ token }), TOKEN);
    card = await popup();
    await card.getByRole('button', { name: 'Finish save' }).waitFor();
    await shot(card, 'popup-resume-passage');
    await card.getByRole('button', { name: 'Finish save' }).click();
    const openMark = card.getByRole('link', { name: 'Open saved passage' });
    await openMark.waitFor();
    assert.match(await openMark.getAttribute('href'), /articleId=a1&highlightId=h1/);
    assert.strictEqual(state.captured.text, selected);
    assert.match(state.captured.anchor.prefix, /passages that matter/);
    assert.strictEqual(state.captured.captureId, draft['noeis.capture:u1'].captureId);
    assert.strictEqual(calls.filter(call => call === 'POST /save-article').length, saves + 1);
    await card.close();

    // Run the packed content script on a local conversation fixture.
    const thread = await context.newPage();
    const tweet = (handle, number, message) => `<article data-testid="tweet">
      <a href="/${handle}/status/${number}"><time>Today</time></a>
      <div data-testid="tweetText">${message}</div></article>`;
    await thread.route('https://x.com/**', route => route.fulfill({ contentType: 'text/html',
      body: `<main><div data-testid="primaryColumn"><section>
        ${tweet('ann', 1, 'First')}${tweet('ann', 2, 'Second &lt;example&gt;')}${tweet('ann', 3, 'Third')}
        ${tweet('bob', 4, 'Reply')}${tweet('ann', 5, 'Other conversation')}
      </section></div></main>` }));
    await thread.goto('https://x.com/ann/status/2');
    await thread.evaluate(() => {
      window.chrome.runtime = { onMessage: { addListener: fn => { window.read = fn; } } };
    });
    await thread.addScriptTag({ path: path.join(dir, 'margin.js') });
    const captured = await thread.evaluate(() => new Promise(resolve => window.read({ type: 'read' }, {}, resolve)));
    assert.match(captured.content, /First[\s\S]*Second &lt;example&gt;[\s\S]*Third/);
    assert.doesNotMatch(captured.content, /Reply|Other conversation/);
    await thread.close();

    assert.deepStrictEqual(errors, [], 'no script errors in the popup or the worker');
    console.log(`Extension smoke passed (${calls.length} API calls).`);
  } catch (error) {
    console.error(error);
    if (errors.length) console.error('Script errors:', errors.join('\n'));
    console.error('API calls:', calls.join('\n'));
    process.exitCode = 1;
  } finally {
    await context.close();
    server.close();
  }
})();
