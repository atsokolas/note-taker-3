// Run against a production UI build and a disposable local database.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('../note-taker-ui/node_modules/@playwright/test');
const { fixture } = require('./forum_fixture');

async function check() {
  const output = process.env.FORUM_OUTPUT || path.resolve('forum-captures');
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.FORUM_BROWSER });
  const f = await fixture(path.resolve('note-taker-ui/build'));
  const errors = [];
  let current;
  const member = async (width, i, theme = 'light') => {
    const page = await browser.newPage({ viewport: { width, height: width >= 1000 ? 1000 : 844 }, serviceWorkers: 'block' });
    page.setDefaultTimeout(6500);
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === f.url ? route.continue() : route.abort());
    await page.addInitScript(({ token, theme }) => {
      localStorage.setItem('ui-settings.v1', JSON.stringify({ theme }));
      if (token) localStorage.setItem('token', token);
    }, { token: i == null ? '' : f.token(i), theme });
    return page;
  };
  const go = async (page, route = '/forum', selector = '.forum-feed') => {
    current = page;
    await page.goto(f.url + route);
    await page.locator(selector).first().waitFor();
  };
  const shot = async (page, name, audit = false) => {
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(0, 0);
    const width = page.viewportSize().width;
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('dialog[open]')].every(node => node.scrollWidth <= node.clientWidth + 1)), name + ' overflow');
    await page.screenshot({ path: path.join(output, name + '-' + width + '.png') });
    if (audit && process.env.FORUM_AXE) {
      await page.addScriptTag({ path: process.env.FORUM_AXE });
      const problems = await page.evaluate(async () => (await window.axe.run(document.querySelector('main'), {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
      })).violations.map(v => [v.id, v.nodes.slice(0, 4).map(n => n.target)]));
      if (problems.length) errors.push([name, width, problems]);
    }
  };
  const button = (root, name) => root.getByRole('button', { name, exact: true });
  const rooms = page => page.getByRole('navigation', { name: 'Primary navigation' });
  const openRooms = async (page, currentRoom) => {
    const nav = rooms(page);
    if (page.viewportSize().width <= 1040) await button(nav, currentRoom).click();
    await nav.getByRole('link', { name: 'Editions', exact: true }).waitFor();
    return nav;
  };
  const checkForumHeader = async (page, signedIn) => {
    assert.equal(await page.locator('main').count(), 1);
    if (signedIn) {
      await rooms(page).locator('a[href="/forum"][aria-current="page"]').waitFor({ state: 'attached' });
      assert.equal(await page.locator('.forum-logo').count(), 0);
    } else {
      assert.equal(await rooms(page).count(), 0);
      await page.locator('.forum-logo').waitFor();
      await page.getByRole('link', { name: 'Sign in', exact: true }).waitFor();
    }
  };
  const publish = async (page, name, message, topic, capture) => {
    const panel = page.getByRole('dialog');
    await panel.getByLabel('Public name').fill(name);
    await panel.getByLabel('Topic').fill(topic);
    await panel.locator('textarea').fill(message);
    if (capture) await shot(page, 'compose-finding', true);
    await button(panel, 'Preview post').click();
    await button(panel, 'Post to Forum').waitFor();
    assert.doesNotMatch(await panel.innerText(), /PRIVATE_|private-id/);
    if (capture) await shot(page, 'public-preview', true);
    await button(panel, 'Edit').click();
    assert.equal(await panel.locator('textarea').inputValue(), message);
    await button(panel, 'Preview post').click();
    await button(panel, 'Post to Forum').click();
    await page.locator('.forum-discussion').waitFor();
    await page.locator('.forum-row').getByText(message, { exact: true }).waitFor();
    return new URL(page.url()).pathname.split('/').pop();
  };
  try {
    const owner = await member(1440, 6);
    const reader = await member(390, 10);
    const editor = await member(768, 11);
    const visitor = await member(320, null);
    const userId = f.actors[6];
    const issue = await f.models.Edition.create({
      userId, title: 'PRIVATE_WEEKLY', profile: 'weekly', number: 17, windowStart: new Date(), windowEnd: new Date(),
      items: [
        { itemId: 'walking', title: 'A map for the longer way home', sourceLabel: 'Wayfinding Lab',
          url: 'https://wayfinding.example/paths', finding: 'People chose a longer route when the map marked trees, benches and places to stop.',
          boundary: 'The trial covered one university campus.', why: 'Because of PRIVATE_YOUR_MAP' },
        { itemId: 'other', title: 'PRIVATE_OTHER', url: 'https://wayfinding.example/other', finding: 'PRIVATE_SECOND', boundary: 'PRIVATE_LIMIT' }
      ]
    });
    const article = await f.models.Article.create({
      userId: f.actors[10], title: 'A Pattern Language for the Sidewalk', author: 'Fieldwork Review',
      url: 'https://fieldwork.example/sidewalk?utm_source=PRIVATE_UTM', content: 'PRIVATE_BODY', highlights: [{ text: 'PRIVATE_HIGHLIGHT' }]
    });
    await go(owner, '/editions/' + issue.id, '[data-testid=edition-share-open]');
    await owner.getByRole('link', { name: 'Discuss in Forum' }).first().click();
    await owner.locator('.fc-credit').getByText(/People chose a longer/).waitFor();
    const finding = await publish(owner, 'Mira Sen', 'I’d love a “quietest walk” button. What would you want your map to optimize for?', 'Design', true);
    assert.equal(await f.models.SharedEdition.countDocuments({ userId, editionId: issue.id }), 0);
    assert.doesNotMatch(JSON.stringify(await f.call(null, 'public/forum?id=' + finding)), /PRIVATE_|private-id/);

    await go(reader);
    await button(reader, 'Library').click();
    await reader.locator('#fc-source').selectOption({ label: article.title });
    const linked = await publish(reader, 'Leo Moss', 'I walked my street looking for places to sit without spending money. There’s exactly one. This piece gave me a way to see what was missing.', 'Cities');
    assert.doesNotMatch(JSON.stringify(await f.call(null, 'public/forum?id=' + linked)), /PRIVATE_/);
    await go(editor);
    await button(editor, 'Write').click();
    await editor.getByLabel('Title (optional)').fill('What do you remember a month after reading?');
    const writing = await publish(editor, 'Ada Chen', 'I stopped highlighting for a month. Instead, I wrote down one thing I could explain to a friend the next morning. What works for you?', 'Learning');
    await go(reader, '/forum/' + writing, '.forum-discussion');
    await checkForumHeader(reader, true);
    await reader.locator('button.forum-vote').click();
    await reader.locator('.forum-vote[aria-pressed=true]').waitFor();
    await button(reader, 'Bookmark').click();
    await button(reader, 'Bookmarked').waitFor();
    await button(reader, 'Add to Library').click();
    await reader.getByRole('link', { name: 'In Library' }).click();
    await reader.getByRole('link', { name: 'Open discussion' }).waitFor();
    await shot(reader, 'library-discussion');
    await reader.getByRole('link', { name: 'Open discussion' }).click();
    await reader.locator('.forum-discussion').waitFor();
    await button(reader, 'Bookmarked').waitFor();
    await reader.getByRole('link', { name: 'In Library' }).waitFor();
    await button(reader, 'Follow').click();
    await button(reader, 'Following').waitFor();
    const reply = async (page, root, name, body) => {
      await button(root, 'Reply').first().click();
      await page.getByLabel('Public name').fill(name);
      await page.locator('.forum-discussion textarea').fill(body);
      await button(page, 'Preview reply').click();
      await button(page, 'Post public reply').click();
      await page.locator('.forum-discussion article').getByText(body).waitFor();
    };
    await reply(reader, reader.locator('.forum-discussion'), 'Leo Moss', 'I try to predict a situation where the idea will be useful.');
    await go(owner, '/forum/' + writing, '.forum-discussion article');
    await reply(owner, owner.locator('.forum-discussion article'), 'Mira Sen', 'Do you check the prediction later?');
    await owner.locator('.forum-nested').waitFor();
    await shot(owner, 'conversation', true);
    await reader.reload();
    await reader.locator('.forum-nested').waitFor();
    await shot(reader, 'conversation', true);
    await button(reader, 'Quote').click();
    const quoted = await publish(reader, 'Leo Moss', 'I’m going to test this with my students.', 'Learning');
    assert.equal((await f.call(null, 'public/forum?id=' + quoted)).posts[0].quote.id, writing);
    await reader.getByLabel('Saved posts').click();
    await reader.locator('[data-post="' + writing + '"]').waitFor();
    assert.equal(await reader.locator('.forum-row').count(), 1);
    await reader.getByRole('link', { name: 'Following', exact: true }).click();
    await reader.locator('.forum-tabs [aria-current]').filter({ hasText: 'Following' }).waitFor();
    await reader.locator('[data-post="' + writing + '"]').waitFor();
    await reader.getByRole('link', { name: 'New', exact: true }).click();
    await reader.locator('.forum-tabs [aria-current]').filter({ hasText: 'New' }).waitFor();
    assert.equal(await reader.locator('.forum-row').first().getAttribute('data-post'), quoted);
    console.log('Three starts, private previews, publication, threaded replies, quotes, saves, votes, following and chronological order passed.');

    for (const [width, i, theme] of [[1440, 2], [390, 2], [320, 2], [320, null], [768, 2, 'dark']]) {
      const page = await member(width, i, theme);
      if (i != null) {
        await go(page, '/', '.home');
        const nav = await openRooms(page, 'Home');
        const forumLink = nav.locator('a[href="/editions"] + a[href="/forum"]');
        await forumLink.waitFor();
        await shot(page, 'primary-nav');
        await forumLink.click();
        await page.locator('.forum-feed').waitFor();
      } else await go(page);
      await checkForumHeader(page, i != null);
      await shot(page, 'community', true);
      if (i != null) {
        const actions = page.locator('.forum-row .forum-actions').first();
        assert.ok(await actions.evaluate(row => row.offsetHeight <= 44), 'keep reader actions in one row');
      }
      assert.doesNotMatch(await page.locator('.forum-feed').innerText(), /PRIVATE_/);
      const search = page.getByLabel('Search Forum');
      await search.fill('Sidewalk');
      await search.press('Enter');
      await page.locator('.forum-filter').waitFor();
      assert.equal(await page.locator('.forum-row').count(), 1);
      if (i == null) {
        assert.equal(await page.locator('.forum-library').count(), 0);
      } else {
        const row = page.locator('[data-post="' + linked + '"]');
        if (width === 1440) await button(row, 'Add to Library').click();
        const link = row.getByRole('link', { name: 'In Library' });
        await link.waitFor();
        const copy = await f.models.Article.findOne({ userId: f.actors[i], url: 'https://fieldwork.example/sidewalk' });
        assert.equal(await link.getAttribute('href'), '/library?articleId=' + copy.id);
        await link.click();
        const source = page.getByRole('link', { name: 'Open source' });
        await source.waitFor();
        assert.equal(await source.getAttribute('href'), copy.url);
        await shot(page, 'library-reading');
        assert.doesNotMatch(await page.locator('body').innerText(), /could not be loaded|couldn’t load where/i);
        await page.getByRole('link', { name: 'Back to Forum', exact: true }).click();
        await link.waitFor();
        const nav = await openRooms(page, 'Forum');
        await shot(page, 'forum-return');
        await nav.getByRole('link', { name: 'Home', exact: true }).click();
        await page.waitForURL(f.url + '/');
        await page.locator('.home').waitFor();
      }
      await page.close();
    }
    console.log('Home → Forum → Home passed on desktop, tablet and phone. Guest Forum kept its sign-in link.');
    await go(reader, '/forum/' + finding, '.forum-discussion');
    await button(reader, 'Post options').click();
    await button(reader, 'Mute').click();
    await reader.locator('.forum-feed').waitFor();
    assert.equal(await reader.locator('[data-post="' + finding + '"]').count(), 0);
    await reader.getByLabel('Forum menu').click();
    await reader.getByRole('link', { name: 'Hidden people' }).click();
    await button(reader, 'Unmute').click();
    await reader.getByText('Nobody muted or blocked.').waitFor();
    await go(reader, '/forum/' + finding, '.forum-discussion');
    await button(reader, 'Post options').click();
    await reader.locator('dialog textarea').fill('Synthetic test report');
    await button(reader, 'Send report').click();
    await reader.getByText('Report sent to the moderators.').waitFor();
    await go(editor, '/forum?view=reports', '.forum-manage');
    await editor.getByText(/Synthetic test report/).waitFor();
    await button(editor, 'Dismiss report').click();
    await editor.getByText('No open reports.').waitFor();
    await f.models.Edition.updateOne({ userId, _id: issue.id }, { $set: { 'items.0.boundary': 'The trial covered two campuses.' } });
    await go(owner, '/forum/' + finding, '.forum-discussion');
    await button(owner, 'Correct').click();
    await owner.locator('dialog').getByText(/two campuses/).waitFor();
    await owner.locator('dialog textarea').fill('I checked the number of campuses.');
    await button(owner, 'Publish correction').click();
    await owner.locator('.forum-correction').waitFor();
    await go(editor, '/forum/' + writing, '.forum-discussion');
    await button(editor, 'Withdraw…').click();
    await button(editor, 'Confirm withdrawal').click();
    await editor.waitForURL(f.url + '/forum');
    await go(visitor, '/forum/' + quoted, '.forum-discussion');
    await checkForumHeader(visitor, false);
    assert.doesNotMatch(await visitor.locator('main').innerText(), /remember a month after reading/);
    await visitor.getByText('The quoted post is unavailable.').waitFor();
    console.log('Signed-in menu, search, mute, report review, finding correction and quote withdrawal passed.');
    assert.deepEqual(errors, []);
  } catch (e) {
    if (current && !current.isClosed()) {
      console.error(current.url(), (await current.locator('body').innerText()).slice(0, 650));
      await current.screenshot({ path: path.join(output, 'social-error.png') });
    }
    throw e;
  } finally { await browser.close(); await f.close(); }
}
check().catch(e => { console.error(e); process.exitCode = 1; });
