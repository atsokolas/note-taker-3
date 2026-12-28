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
    await page.screenshot({ path: path.join(output, name + '-' + width + '.png'), fullPage: true });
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
    await newcomer.getByRole('button', { name: 'Following', exact: true }).waitFor();
    await newcomer.locator('.forum-discussion .forum-primary').click();
    await newcomer.getByLabel('Public name').fill('Rin Lake');
    await newcomer.getByLabel('Your reply').fill('The recorder log places the second microphone under the bridge.');
    await newcomer.getByLabel('Source URL (optional)').fill('https://walk.example/log');
    await newcomer.getByText('Preview reply').click();
    await newcomer.getByText('Post public reply').click();
    await newcomer.locator('.forum-discussion article').getByText(/recorder log/).waitFor();
    await newcomer.locator('.forum-back').click();
    await newcomer.getByRole('link', { name: 'Following', exact: true }).click();
    await newcomer.locator('.forum-tabs a[aria-current]').filter({ hasText: 'Following' }).waitFor();
    assert.equal(await newcomer.locator('.forum-row').count(), 3);
    await newcomer.locator('.forum-feed footer').getByText('My topics').click();
    await newcomer.locator('aside').getByRole('link', { name: 'Sound', exact: true }).click();
    await newcomer.getByRole('button', { name: 'Follow topic' }).click();
    await newcomer.getByRole('button', { name: 'Unfollow topic' }).waitFor();
    await newcomer.locator('.forum-feed footer').getByText('My topics').click();
    await newcomer.locator('.forum-filter').getByText('My topics', {exact:true}).waitFor();
    assert.equal(await newcomer.locator('.forum-row').count(), 2);
    await newcomer.close();
    const issue = '/editions/' + f.specs[9].sourceId;
    const link = '/share/editions/' + (await f.call(9, issue.slice(1) + '/share')).slug;
    for (const width of [1440, 390]) {
      const visitor = await reader(width, null);
      const other = await reader(width, 10);
      const owner = await reader(width, 9);
      screens.push({ visitor, owner, other });
      await go(visitor, '/', '.garden__hero');
      await capture(visitor, 'landing');
      await visitor.locator('a[href="/forum"]').first().click();
      await visitor.locator('.forum-row').first().waitFor();
      assert.equal(await visitor.locator('.forum-row').count(), 12);
      await capture(visitor, 'top', true);
      await visitor.locator('.forum-feed footer').getByText('Editor’s picks').click();
      await visitor.locator('.forum-filter').getByText('Editor’s picks').waitFor();
      assert.equal(await visitor.locator('.forum-row').count(), 10);
      await capture(visitor, 'today', true);
      await visitor.locator('.forum-row h2 a').first().click();

      await visitor.locator('.forum-discussion article').nth(1).waitFor();
      assert.equal(await visitor.locator('.forum-discussion article').count(), 2);
      await capture(visitor, 'discussion', true);
      await visitor.locator('.forum-byline a').first().click();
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
      const rooms = other.getByRole('navigation', { name: 'Primary navigation' });
      const switcher = rooms.locator('.topbar__switch');
      if (await switcher.isVisible()) await switcher.click();
      const forumLink = rooms.locator('a[href="/editions"] + a[href="/forum"]');
      await forumLink.waitFor();
      await capture(other, 'primary-nav');
      await forumLink.click();
      await other.locator('.forum-row').first().waitFor();
      assert.equal(await other.locator('.forum-row').count(), 12);
      await capture(other, 'member-top', true);
      for (const view of ['following', 'topics']) {
        await other.locator('.forum-feed a[href="/forum?view=' + view + '"]').click();
        await other.getByRole('heading', { level: 1, name: new RegExp(view === 'topics' ? 'topics' : view, 'i') }).waitFor();
        await other.locator('.forum-row').first().waitFor();
        assert.equal(await other.locator('.forum-row').count(), 1);
        await capture(other, view, true);
      }
      await go(other, '/forum/' + f.posts[9], '.forum-discussion');
      if (width === 1440) {
        await other.getByRole('button', { name: 'Add to Library' }).click();
        await other.getByText('Added to your private Library.').waitFor();
      }
      const saved = await f.models.Article.findOne({ userId: f.actors[10], url: 'https://quay.example/orders' });
      const link = other.getByRole('link', { name: 'In Library', exact: true });
      await link.waitFor();
      assert.equal(await link.getAttribute('href'), '/library?articleId=' + saved.id);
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
    for (const { visitor, other } of screens) {
      for (const page of [visitor, other]) {
        await go(page, '/forum/' + f.posts[9], '.forum-empty');
        await capture(page, page === other ? 'withdrawn-reader' : 'withdrawn');
        await go(page, link, 'text=This paper is not published.');
        const shelf = page.waitForResponse(r => r.url().includes('view=museum&museum=ada'));
        await go(page, '/museum/ada', '.museum-plate');
        assert.deepEqual((await (await shelf).json()).posts, []);
        assert.equal(await page.locator('.forum-shelf').count(), 0);
        for (const params of ['', archive, '?view=search&q=ordered', '?view=topics&topic=Trade', ...(page === other ? ['?view=following'] : [])]) {
          await go(page, '/forum' + params, '.forum-feed');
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
