const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('../note-taker-ui/node_modules/@playwright/test');
const { fixture } = require('./forum_fixture');

const output = process.env.FORUM_OUTPUT || path.resolve('forum-captures');
const build = path.resolve('note-taker-ui/build');
const { FORUM_BROWSER, FORUM_AXE, FORUM_BEFORE } = process.env;

async function check() {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: FORUM_BROWSER });
  let f;
  let current;
  const errors = [];
  async function reader(width, index, server = f) {
    const page = await browser.newPage({
      viewport: { width, height: width === 390 ? 844 : 1024 },
      deviceScaleFactor: width === 390 ? 2 : 1,
      isMobile: width === 390, hasTouch: width === 390, serviceWorkers: 'block'
    });
    page.setDefaultTimeout(10000);
    await page.addInitScript(() => localStorage.setItem('ui-settings.v1', JSON.stringify({ theme: 'light' })));
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === server.url ? route.continue() : route.abort());
    if (index !== null) await page.addInitScript(token => localStorage.setItem('token', token), server.token(index));
    return page;
  }
  const go = async (page, route, selector, server = f) => {
    current = page;
    await page.goto(server.url + route);
    await page.locator(selector).first().waitFor();
  };
  async function checkReturn(width) {
    const page = await reader(width, 11);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await go(page, '/forum?view=following', '.forum-row');
    await page.locator('.forum-row').first().click();
    const open = page.locator('#forum-open');
    await open.scrollIntoViewIfNeeded();
    const place = () => page.evaluate(() => [
      location.pathname + location.search, scrollY,
      document.querySelector('.forum-row[aria-current] strong').textContent,
      document.querySelectorAll('.forum-descriptor').length
    ]);
    const before = await place();
    await open.click();
    await page.locator('#forum-credit').click();
    await page.locator('.forum-shelf').waitFor();
    await page.getByRole('button', { name: '← Discussion' }).click();
    await page.locator('.forum-discussion').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'forum-credit');
    assert.equal(await page.locator('.forum-thread').evaluate(el => getComputedStyle(el).animationName), 'none');
    const calls = [];
    page.on('request', req => { if (req.url().includes('/api/forum')) calls.push(req.method()); });
    await page.getByRole('button', { name: 'Save source privately' }).click();
    await page.locator('.forum-saved').waitFor();
    await capture(page, 'saved', true);
    assert.deepEqual(calls, ['POST']);
    await page.getByRole('button', { name: '← Following' }).click();
    await open.waitFor();
    assert.deepEqual(await place(), before);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'forum-open');
    await capture(page, 'returned');
    await go(page, '/forum?view=topics&topic=Sound', '.forum-row');
    await page.locator('.forum-row').last().click();
    await open.scrollIntoViewIfNeeded();
    const topic = await place();
    await open.click();
    await page.locator('.forum-discussion').waitFor();
    await page.goBack();
    await open.waitFor();
    assert.deepEqual(await place(), topic);

    await go(page, '/forum', '.forum-row');
    await page.locator('.forum-notes').click();
    await page.locator('.forum-row').last().click();
    const original = page.locator('#forum-original');
    if (width === 1440) await page.evaluate(() => window.scrollTo(0, 90));
    await original.scrollIntoViewIfNeeded();
    const ledger = await place();
    assert.ok(ledger[1] > 0);
    await original.click();
    await page.getByTestId('shared-edition').waitFor();
    await page.goBack();
    await original.waitFor();
    assert.deepEqual(await place(), ledger);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'forum-original');
    const stored = await page.evaluate(() => history.state.forumPlace);
    assert.deepEqual(Object.keys(stored).sort(), ['focus', 'notes', 'scope', 'selected', 'top']);
    assert.doesNotMatch(JSON.stringify(stored), /PRIVATE_|100 units|ledger|eyJ/);
    await open.click();
    await page.locator('.forum-discussion').waitFor();
    console.log('Saved, returned through Museum, Following, Topics and Edition, reduced motion, exact scroll', width, ledger[1]);
    return page;
  }
  async function keepPassage(page) {
    await go(page, '/forum', '.forum-row');
    const requests = [];
    page.on('request', r => {
      if (r.url().includes('/api/forum')) requests.push(r.method());
    });
    await page.locator('.forum-row').first().press('Enter');
    await capture(page, 'discover', true);
    await page.getByRole('button', { name: 'Save source privately' }).click();
    await page.locator('.forum-saved').waitFor();
    assert.deepEqual(requests, ['POST']);
    const open = page.getByRole('button', { name: 'Keep passage…' });
    await open.press('Enter');
    await page.keyboard.press('Escape');
    await open.press('Enter');
    const preview = page.getByRole('dialog');
    await preview.getByRole('checkbox').check();
    const thought = 'Could the change be in attention rather than volume?';
    const field = preview.getByRole('textbox');
    await field.fill(thought);
    await capture(page, 'keep');
    assert.doesNotMatch(await preview.innerText(), /PRIVATE_/);
    const confirm = preview.getByRole('button', { name: 'Keep privately' });
    await page.route('**/capture', route => route.fulfill({ status: 503, json: {} }), { times: 1 });
    await confirm.press('Enter');
    await preview.getByRole('alert').waitFor();
    assert.equal(await field.inputValue(), thought);
    let resume;
    const gate = new Promise(resolve => { resume = resolve; });
    await page.route('**/capture', async route => { await gate; await route.continue(); }, { times: 1 });
    const response = page.waitForResponse(r => r.url().endsWith('/capture'));
    await confirm.press('Enter');
    const saving = preview.getByRole('button', { name: 'Saving…' });
    await saving.waitFor();
    assert.ok(await saving.isDisabled());
    resume();
    const data = await (await response).json();
    assert.ok(data.highlightId);
    assert.deepEqual(requests, ['POST', 'POST', 'POST']);
    const next = page.getByRole('link', { name: /Open passage in Library/ });
    await next.waitFor();
    await capture(page, 'kept');
    await next.click();
    const credit = page.locator('.passage-credit').first();
    await credit.waitFor();
    await page.waitForLoadState('networkidle');
    for (const path of ['articles/' + data.articleId, 'api/articles/' + data.articleId + '/highlights']) {
      const denied = await page.request.get(f.url + '/' + path, { headers: { Authorization: 'Bearer ' + f.token(1) } });
      assert.equal(denied.status(), 404);
    }
    assert.match(await credit.innerText(), /Mara Vale/);
    assert.match(await credit.innerText(), /Eli Moss/);
    assert.match(await credit.innerText(), /Did the wall change/);
    assert.ok((await page.locator('body').innerText()).includes(thought));
    assert.doesNotMatch(await page.locator('body').innerText(), /PRIVATE_/);
    assert.doesNotMatch(await page.locator('body').innerText(), /Failed to|Couldn’t load/);
    await page.locator('.article-passage-use summary').click();
    await page.getByRole('button', { name: 'Quote in a note' }).waitFor();
    await capture(page, 'library');
    await page.reload();
    await credit.waitFor();
    console.log('Capture, save, provenance, permissions, keyboard, retry and reopen passed', page.viewportSize().width);
    await page.close();
  }
  async function assertStory(page, pieces) {
    await page.locator('.museum-story').waitFor();
    const displayed = await page.locator('.museum-plate').evaluateAll(rows => rows.map(row => ({
      accession: row.dataset.accession,
      passage: row.querySelector('.museum-plate__words').textContent,
      source: row.querySelector('.museum-plate__by').textContent,
      why: row.querySelector('.story-caption')?.textContent || ''
    })));
    assert.deepEqual(displayed, pieces.map(({ accession, title, author, passage, why }) => ({
      accession, passage, source: [author, title, accession.split('.')[0]].join(' · '), why
    })));
    assert.doesNotMatch(await page.locator('main').innerText(), /PRIVATE_/);
    const shelf = await page.locator('.forum-shelf').boundingBox();
    const last = await page.locator('.museum-plate').last().boundingBox();
    assert.ok(shelf.y >= last.y + last.height - 1 && shelf.height < 310);
    for (const title of await page.locator('.forum-shelf strong').all()) {
      const bounds = await title.boundingBox();
      assert.ok(bounds.width > 125 && bounds.x + bounds.width <= page.viewportSize().width);
    }
    const first = await page.locator('.story-caption').first().boundingBox();
    assert.ok(first.y + first.height <= page.viewportSize().height);
  }
  const capture = async (page, name, audit = false) => {
    current = page;
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(0, 0);
    const width = page.viewportSize().width;
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 1, name + ' overflow ' + overflow);
    await page.screenshot({ path: path.join(output, name + '-' + width + '.png'), fullPage: !['keep', 'library', 'rooms-editor'].includes(name), animations: 'disabled' });
    if (FORUM_AXE && audit) {
      await page.addScriptTag({ path: FORUM_AXE });
      const issues = await page.evaluate(async () => (await window.axe.run(document.querySelector('main'), {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
      })).violations.map(v => [v.id, v.nodes.map(n => n.target)]));
      if (issues.length) errors.push([name, width, issues]);
    }
    console.log('Captured', name, width);
  };
  try {
    if (FORUM_BEFORE) {
      const baseline = await fixture(FORUM_BEFORE);
      try {
        for (const width of [1440, 390]) {
          const visitor = await reader(width, null, baseline);
          await go(visitor, '/museum/mara', '.museum-plate', baseline);
          await visitor.waitForLoadState('networkidle');
          await capture(visitor, 'before-museum');
          await go(visitor, '/', '.garden__hero', baseline);
          await capture(visitor, 'before-landing');
          const member = await reader(width, 10, baseline);
          await go(member, '/', '.home__depths', baseline);
          await capture(member, 'before-home');
          await member.close();
          await visitor.close();
        }
      } finally { await baseline.close(); }
    }
    f = await fixture(build);
    const screens = [];
    const newcomer = await reader(1440, 7);
    await go(newcomer, '/forum/' + f.posts[0], '.forum-discussion');
    await newcomer.getByRole('button', { name: 'Follow', exact: true }).click();
    await newcomer.getByRole('button', { name: 'Unfollow' }).waitFor();
    await newcomer.getByText('Respond with evidence').click();
    await newcomer.getByLabel('Public name').fill('Rin Lake');
    await newcomer.getByLabel('Response').fill('The recorder log places the second microphone under the bridge.');
    await newcomer.getByLabel('Source URL').fill('https://walk.example/log');
    await newcomer.getByText('Preview reply').click();
    await newcomer.getByText('Post public reply').click();
    await newcomer.locator('.forum-discussion article').getByText(/recorder log/).waitFor();
    await newcomer.getByRole('link', { name: 'Following', exact: true }).click();
    await newcomer.locator('.forum-row').first().waitFor();
    assert.equal(await newcomer.locator('.forum-row').count(), 3);
    await newcomer.getByRole('link', { name: 'Topics', exact: true }).click();
    await newcomer.getByRole('link', { name: 'Sound', exact: true }).click();
    await newcomer.getByRole('button', { name: 'Follow topic' }).click();
    await newcomer.getByRole('button', { name: 'Unfollow topic' }).waitFor();
    await newcomer.getByText('My topics').click();
    await newcomer.locator('.forum-topics a[aria-current="page"]').filter({ hasText: 'My topics' }).waitFor();
    await newcomer.locator('.forum-row').first().waitFor();
    assert.equal(await newcomer.locator('.forum-row').count(), 2);
    await newcomer.close();
    const issue = '/editions/' + f.specs[9].sourceId;
    const link = '/share/editions/' + (await f.call(9, issue.slice(1) + '/share')).slug;
    for (const width of [1440, 390]) {
      const visitor = await reader(width, null);
      const other = await reader(width, 10);
      const owner = await reader(width, 9);
      screens.push({ visitor, owner, other, returning: await checkReturn(width) });
      await keepPassage(await reader(width, width === 390 ? 10 : 11));
      await go(visitor, '/', '.garden__hero');
      await capture(visitor, 'landing');
      await visitor.locator('a[href="/forum"]').first().click();
      await visitor.locator('.forum-row').first().waitFor();
      assert.equal(await visitor.locator('.forum-row').count(), 10);
      await capture(visitor, 'today', true);
      await visitor.locator('.forum-notes').click();
      assert.equal(await visitor.locator('.forum-descriptor').count(), 10);
      await capture(visitor, 'notes', true);
      await visitor.locator('.forum-notes').click();
      await visitor.locator('.forum-row').first().click();
      await visitor.locator('#forum-open').waitFor();
      await capture(visitor, 'focus', true);
      await visitor.getByText('Open discussion →').click();
      await visitor.locator('.forum-discussion article').nth(1).waitFor();
      assert.equal(await visitor.locator('.forum-discussion article').count(), 2);
      await capture(visitor, 'discussion', true);
      await visitor.locator('.forum-meta a').first().click();
      await visitor.locator('.forum-shelf').waitFor();
      await assertStory(visitor, f.story);
      await capture(visitor, 'museum', true);
      await visitor.emulateMedia({ media: 'print' });
      assert.equal(await visitor.locator('.museum-spread:visible').count(), 5);
      assert.equal(await visitor.locator('.forum-shelf:visible').count(), 0);
      await visitor.emulateMedia({ media: 'screen' });
      await visitor.getByRole('button', { name: 'View lineage' }).click();
      await visitor.locator('.museum-tree path').first().waitFor();
      await capture(visitor, 'lineage');
      await visitor.getByRole('button', { name: 'Read the collection' }).click();
      await visitor.locator('.museum-plate__open').first().click();
      await visitor.locator('.museum-plate.is-open').waitFor();
      await capture(visitor, 'piece');
      await visitor.reload();
      await visitor.locator('.museum-plate.is-open').waitFor();
      assert.ok(visitor.url().endsWith('/museum/mara/' + f.story[0].accession));
      await visitor.getByRole('link', { name: '← Forum' }).click();
      await visitor.locator('.forum-row').first().waitFor();
      await go(other, '/', '.home__depths');
      await capture(other, 'home');
      if (width === 1440) {
        await other.getByRole('button', { name: 'More', exact: true }).click();
        await other.getByText('Forum', { exact: true }).first().click();
        await other.locator('.forum-row').first().waitFor();
        assert.equal(await other.locator('.forum-row').count(), 10);
        await capture(other, 'member-today', true);
      }
      if (width === 390) await go(other, '/forum', '.forum-row');
      for (const view of ['following', 'topics']) {
        await other.locator('nav a[href="/forum?view=' + view + '"]').click();
        await other.getByRole('heading', { level: 1, name: new RegExp(view, 'i') }).waitFor();
        await other.locator('.forum-row').first().waitFor();
        assert.equal(await other.locator('.forum-row').count(), 1);
        await capture(other, view, true);
      }
      await go(other, '/forum/' + f.posts[9], '.forum-discussion');
      await other.getByText('Save source privately').click();
      await other.getByText('Saved privately in Library').waitFor();
      await capture(other, 'original');
      // Start with a fresh issue. Complete the same share journey at both widths.
      const draft = await f.models.Edition.create({
        userId: f.actors[9], title: 'Where the river bends', profile: 'weekly', number: 9, windowStart: new Date(), windowEnd: new Date(),
        items: [{ itemId: 'ferry', title: 'Ferry register, folio 12', sourceLabel: 'Quay records', url: 'https://quay.example/river',
          finding: 'The last ferry went east at dusk.', boundary: 'The record covers weekdays only.' }]
      });
      await go(owner, '/editions/' + draft.id, '[data-testid=edition-share-open]');
      await owner.getByTestId('edition-share-open').click();
      await owner.getByTestId('edition-publish').click();
      await owner.getByText('Share published version to Forum').click();
      await owner.locator('input[maxlength="80"]').fill('Ada Grey');
      await owner.locator('input[maxlength="40"]').fill('Rivers');
      await owner.locator('textarea').first().fill('What does this register actually count?');
      await capture(owner, 'share');
      await owner.getByText('Preview public post').click();
      await owner.getByText('Post to public Forum').waitFor();
      await capture(owner, 'preview', true);
      await owner.getByText('Post to public Forum').click();
      await owner.locator('.forum-discussion').waitFor();
      assert.equal(await owner.locator('h1').innerText(), draft.title);
      await owner.getByText('Withdraw…').click();
      await capture(owner, 'withdrawal-options', true);
      const retained = await f.call(9, 'editions/' + draft.id + '/share');
      await owner.getByText('Remove from Forum and keep Edition link').click();
      await owner.waitForURL(f.url + '/forum');
      assert.equal((await f.call(null, 'public/editions/' + retained.slug)).title, draft.title);
      assert.equal((await f.request(null, 'public/forum?id=' + retained.discussion)).status, 404);
      await f.call(9, 'editions/' + draft.id + '/share', 'DELETE');
    }

    const topics = ['How does a city remember?', 'What can we hear on foot?'];
    for (const [i, piece] of f.story.entries()) {
      await f.call(0, 'museum/pieces/' + piece.accession, 'PATCH', { room: topics[Number(i >= 3)] });
    }
    for (const { visitor } of screens) {
      const width = visitor.viewportSize().width;
      const owner = await reader(width, 0);
      await go(owner, '/museum', '.museum-settings');
      await owner.locator('.museum-settings summary').press('Enter');
      const calls = [];
      owner.on('request', req => { if (new URL(req.url()).pathname === '/api/museum') calls.push(req.method()); });
      await owner.getByLabel('Show room headings').press('Space');
      const list = owner.getByRole('list', { name: 'Room preview' });
      assert.deepEqual(await list.locator('strong').allTextContents(), topics);
      await list.scrollIntoViewIfNeeded();
      await capture(owner, 'rooms-editor');
      assert.deepEqual(calls, []);
      await go(visitor, '/museum/mara', '.forum-shelf');
      assert.equal(await visitor.locator('.museum-room').count(), 0);
      await owner.locator('.museum-settings').getByRole('button', { name: 'Save', exact: true }).press('Enter');
      await owner.getByText('Wall settings saved.').waitFor();
      assert.deepEqual(calls, ['PUT', 'GET']);
      await visitor.reload();
      await visitor.locator('.forum-shelf').waitFor();
      await assertStory(visitor, f.story);
      assert.deepEqual(await visitor.locator('.museum-room').allTextContents(), topics);
      await capture(visitor, 'rooms', true);
      await visitor.emulateMedia({ media: 'print' });
      assert.equal(await visitor.locator('.museum-room:visible').count(), 0);
      assert.equal(await visitor.locator('.museum-spread:visible').count(), 5);
      await visitor.emulateMedia({ media: 'screen' });
      await visitor.getByRole('button', { name: 'View lineage' }).press('Enter');
      await visitor.locator('.museum-tree').waitFor();
      // A vertical branch has no bounding-box width, even when its stroke is visible.
      const branches = visitor.locator('.museum-tree path');
      await branches.first().waitFor({ state: 'attached' });
      assert.equal(await branches.count(), 4);
      assert.ok(await branches.evaluateAll(paths => paths.every(p => p.getTotalLength() > 0 && getComputedStyle(p).stroke !== 'none')));
      await visitor.getByRole('button', { name: 'Read the collection' }).press('Enter');
      await visitor.locator('.museum-plate__open').nth(3).press('Enter');
      await visitor.waitForURL('**/museum/mara/' + f.story[3].accession);
      await owner.close();
      await f.call(0, 'museum', 'PUT', { showRooms: false });
      console.log('Room preview, edit, order, print and keyboard passed', width, calls);
    }

    // A new Forum reading changes only the compact shelf.
    await f.publish(0, { ...f.specs[0], sourceId: f.story[1].id, why: 'A second way to read this map.' });
    for (const { visitor } of screens) {
      await go(visitor, '/museum/mara', '.forum-shelf');
      await assertStory(visitor, f.story);
      assert.equal(await visitor.locator('.forum-shelf strong').first().innerText(), f.story[1].title);
      await capture(visitor, 'after-post');
    }

    // Use the existing signed-in editor, then verify in another session.
    const curator = await reader(1440, 0);
    await go(curator, '/museum', '.museum-plate');
    await curator.locator('.museum-plate__open').nth(1).click();
    await curator.locator('.is-open').getByText('Edit the label').click();
    const revised = 'That bus route was the first river I ever followed.';
    await curator.getByLabel(/Why it is here/).fill(revised);
    const saved = curator.waitForResponse(r => r.request().method() === 'PATCH' && r.url().includes('/museum/pieces/'));
    await curator.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
    assert.equal((await saved).status(), 200);
    await curator.locator('.is-open').getByText(revised).waitFor();
    const moved = curator.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/museum/order'));
    await curator.locator('.is-open').getByText('Hang earlier').click();
    assert.equal((await moved).status(), 200);
    await curator.reload();
    await curator.locator('.museum-plate:first-child.is-open').getByText(revised).waitFor();
    const expected = [{ ...f.story[1], why: revised }, f.story[0], ...f.story.slice(2)];
    for (const { visitor } of screens) {
      await visitor.reload();
      await visitor.locator('.forum-shelf').waitFor();
      await assertStory(visitor, expected);
      await capture(visitor, 'after-editor', true);
      await go(visitor, '/museum/mara/' + f.story[0].accession, '.is-open');
      assert.equal(await visitor.locator('.is-open .museum-entry__title').innerText(), f.story[0].title);
    }
    await curator.close();
    console.log('Caption pairing, print, lineage, new post, saved edit, reorder and stable links passed');
    await f.models.Edition.updateOne({ _id: f.specs[9].sourceId, userId: f.actors[9] }, { $set: { 'items.0.finding': '100 ordered' } });
    const author = screens[0].owner;
    await screens[0].other.reload();
    await screens[0].other.getByText('100 units shipped', { exact: false }).waitFor();
    const archive = '?day=' + (await f.call(null, 'public/forum')).day;
    await go(author, issue, '[data-testid=edition-share-open]');
    await author.getByTestId('edition-share-open').click();
    await author.getByLabel(/Public correction/).fill('100 units shipped → 100 ordered');
    const changed = author.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/share'));
    await author.getByTestId('edition-update-share').click();
    assert.equal((await changed).status(), 200);
    for (const { visitor, other } of screens) {
      await other.reload();
      await other.locator('.forum-correction').waitFor();
      await capture(other, 'corrected', true);
      await go(visitor, '/museum/ada', '.forum-shelf');
      await visitor.locator('.forum-shelf').getByText('A ledger at the dock').waitFor();
      await go(visitor, link, '[data-testid=shared-edition]');
      await visitor.getByText(/100 units shipped → 100 ordered/).waitFor();
      await capture(visitor, 'edition');
    }
    await go(author, '/forum/' + f.posts[9], '.forum-discussion');
    await author.getByText('Withdraw…').click();
    await author.getByText('Remove from Forum and revoke Edition link').click();
    await author.waitForURL(f.url + '/forum');
    for (const { visitor, other, returning } of screens) {
      await returning.goBack();
      await returning.locator('.forum-row').first().waitFor();
      assert.doesNotMatch(await returning.locator('main').innerText(), /100 ordered|100 units shipped|A ledger at the dock/);
      await returning.close();
      for (const page of [visitor, other]) {
        await go(page, '/forum/' + f.posts[9], '.forum-empty');
        await capture(page, page === other ? 'withdrawn-reader' : 'withdrawn');
        await go(page, link, 'text=This paper is not published.');
        const shelf = page.waitForResponse(r => r.url().includes('view=museum&museum=ada'));
        await go(page, '/museum/ada', '.museum-plate');
        assert.deepEqual((await (await shelf).json()).posts, []);
        assert.equal(await page.locator('.forum-shelf').count(), 0);
        for (const params of ['', archive, '?view=search&q=ordered', '?view=topics&topic=Trade', ...(page === other ? ['?view=following'] : [])]) {
          await go(page, '/forum' + params, '.forum-title');
          assert.doesNotMatch(await page.locator('main').innerText(), /100 ordered|100 units shipped|A ledger at the dock/);
        }
      }
    }
    if (errors.length) console.log(JSON.stringify(errors));
    assert.deepEqual(errors, []);
    console.log('Browser checks passed');
  } catch (error) {
    console.error(error, errors);
    if (current && !current.isClosed()) {
      console.log(current.url(), (await current.locator('body').innerText()).slice(0, 900));
      await current.screenshot({ path: path.join(output, 'error.png') });
    }
    process.exitCode = 1;
  } finally {
    await browser.close();
    if (f) await f.close();
  }
}
check().catch(err => { console.error(err); process.exit(1); });
