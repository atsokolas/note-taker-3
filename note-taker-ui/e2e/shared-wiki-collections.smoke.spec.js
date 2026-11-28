const { test, expect } = require('@playwright/test');

const collections = ['how-to-think-about-ai', 'mental-models', 'behavioral-economics', 'value-investing'];

for (const slug of collections) {
  test(`${slug}: signed-out full reading and every entry round trip`, async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    const collectionPath = `/share/wiki/collection/${slug}`;
    const publicResponse = page.waitForResponse(response => response.url().includes(`/api/public/wiki/collections/${slug}`));
    await page.goto(collectionPath);
    const publicPages = (await (await publicResponse).json()).collection.pages;
    const cards = page.locator('.shared-wiki-collection__page');
    await expect(cards.first()).toBeVisible();
    const sharing = page.locator('.shared-wiki-collection__sharing');
    await expect(sharing).not.toHaveAttribute('open', '');
    await sharing.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(sharing).toHaveAttribute('open', '');
    await expect(sharing).toContainText('Backlinks, highlights, source notes, and agent work stay private.');
    await page.keyboard.press('Enter');
    await expect(sharing).not.toHaveAttribute('open', '');
    const adopt = page.getByRole('button', { name: 'Add to my library', exact: true });
    const buttonBox = await adopt.boundingBox();
    const headerBox = await page.locator('.shared-wiki-page__hero').boundingBox();
    expect(buttonBox.height).toBeGreaterThanOrEqual(44);
    expect(buttonBox.width).toBeLessThan(headerBox.width);

    const title = await page.locator('.shared-wiki-page__hero > h1').innerText();
    const entries = await cards.locator('.shared-wiki-collection__page-header h2 a').evaluateAll(links =>
      links.map(link => ({ title: link.textContent, href: link.getAttribute('href') }))
    );
    expect(entries.length).toBe(await cards.count());
    expect(entries.length).toBe(publicPages.length);
    expect(entries.length).toBeGreaterThan(0);
    for (const body of await page.locator('.shared-wiki-collection__page-preview').all()) {
      expect(await body.evaluate(element => ({
        clipped: element.scrollHeight > element.clientHeight + 1,
        mask: getComputedStyle(element).maskImage
      }))).toEqual({ clipped: false, mask: 'none' });
    }
    await cards.last().scrollIntoViewIfNeeded();
    await expect(cards.last()).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('collection.png'), fullPage: true });

    for (const [index, entry] of entries.entries()) {
      await page.locator('.shared-wiki-collection__page-header a').nth(index).click();
      await expect(page).toHaveURL(new RegExp(`${entry.href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
      await expect(page.locator('.shared-wiki-page__hero > h1')).toHaveText(entry.title);
      const expectedPage = publicPages[index];
      const textOf = node => [node.text || '', ...(node.content || []).map(textOf)].join('');
      const normalize = text => text.replace(/\s+/g, ' ').trim();
      const rendered = normalize(await page.locator('.shared-wiki-page__body').innerText()).replace(/\[\d+(?:,\s*\d+)*\]/g, '');
      for (const [position, block] of expectedPage.body.content.entries()) {
        const blockText = normalize(textOf(block));
        if (position === 0 && block.type === 'heading' && blockText.toLowerCase() === entry.title.toLowerCase()) continue;
        if (blockText) expect(normalize(rendered)).toContain(blockText);
      }
      expect(await page.locator('.shared-wiki-page__sources li').count()).toBe(expectedPage.sourceRefs.length);
      expect(await page.locator('.shared-wiki-page__sources a').evaluateAll(links => links.map(link => link.getAttribute('href'))))
        .toEqual(expectedPage.sourceRefs.filter(source => source.url).map(source => source.url));
      await expect(page.getByRole('region', { name: 'References' })).toBeVisible();
      await page.goBack();
      await expect(page.locator('.shared-wiki-page__hero > h1')).toHaveText(title);
      await page.goForward();
      await expect(page.locator('.shared-wiki-page__hero > h1')).toHaveText(entry.title);
      await page.goto(entry.href); // direct URL, no router state from the collection
      await expect(page.locator('.shared-wiki-page__hero > h1')).toHaveText(entry.title);
      const references = page.getByRole('region', { name: 'References' });
      const citation = page.locator('.wiki-claim-citation').first();
      if (await citation.count()) {
        const target = await citation.getAttribute('data-footnote-target');
        const claimText = await citation.evaluate(button => button.parentElement.previousElementSibling.textContent);
        await citation.press('Enter');
        const evidence = page.getByRole('region', { name: 'Cited evidence' });
        await expect(evidence.locator(`[data-reference="${target}"]`)).toBeInViewport();
        await expect(evidence).toBeFocused();
        await evidence.getByRole('button', { name: 'Back to claim' }).click();
        await expect(page.locator('.wiki-claim:focus')).toHaveText(claimText);
      }
      await references.scrollIntoViewIfNeeded();
      await expect(references).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`entry-${index}.png`), fullPage: true });
      await page.getByRole('link', { name: `Back to ${title}`, exact: true }).click();
      await expect(page.locator('.shared-wiki-page__hero > h1')).toHaveText(title);
    }
    expect(await page.evaluate(() => localStorage.getItem('token') || localStorage.getItem('authToken'))).toBeNull();
    await page.getByRole('button', { name: 'Add to my library', exact: true }).click();
    await expect(page).toHaveURL(/\/register$/);
    expect(await page.evaluate(() => sessionStorage.getItem('auth_return_to'))).toBe(`${collectionPath}?adopt=1`);
    expect(errors).toEqual([]);
  });
}

test('same public source returns to the specific claim and unavailable shares can browse', async ({ page }, testInfo) => {
  const entry = '/share/wiki/collection/mental-models/starter%3Amental-models%3Afirst-principles-thinking';
  await page.goto(entry);
  const firstParagraph = page.locator('.shared-wiki-page__body > p').first();
  const citations = firstParagraph.locator('button[data-footnote-target="wiki-ref-1"]');
  await expect(citations).toHaveCount(2);
  await expect(page.getByRole('heading', { name: 'First Principles Thinking', exact: true })).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('reading.png') });
  const claims = await citations.evaluateAll(buttons =>
    buttons.map(button => button.parentElement.previousElementSibling.textContent)
  );
  const evidence = page.getByRole('region', { name: 'Cited evidence' });
  await citations.first().press('Enter');
  await expect(evidence.locator('mark')).toHaveText(
    'For we do not think that we know a thing until we are acquainted with its primary conditions or first principles'
  );
  await page.reload();
  await expect(evidence).toBeFocused();
  const article = page.locator('.public-wiki-reading__main');
  if (page.viewportSize().width <= 760) await expect(article).toBeHidden();
  else await expect(article).toBeVisible();
  await evidence.getByRole('button', { name: 'Back to claim' }).click();
  await expect(page.locator('.wiki-claim:focus')).toHaveText(claims[0]);

  await citations.nth(1).press('Enter');
  await expect(evidence).toBeFocused();
  await expect(evidence).toContainText(claims[1]);
  await page.screenshot({ path: testInfo.outputPath('exact-citation.png') });
  const citationUrl = page.url();
  await page.goBack();
  await expect(page.locator('.wiki-claim:focus')).toHaveText(claims[1]);
  await expect(page.locator('.wiki-claim:focus')).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('returned-claim.png') });

  const direct = await page.context().newPage();
  await direct.goto(citationUrl);
  await expect(direct.getByRole('region', { name: 'Cited evidence' })).toContainText(claims[1]);
  await direct.getByRole('button', { name: 'Back to claim' }).click();
  await expect(direct.locator('.wiki-claim:focus')).toHaveText(claims[1]);
  await direct.close();

  await page.goto('/share/wiki/collection/mental-models/no-such-entry');
  await expect(page.getByRole('heading', { name: 'This share is unavailable.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy page link' })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('unavailable.png') });
  await page.getByRole('link', { name: 'Browse public Wikis' }).click();
  await expect(page).toHaveURL(/\/examples$/);
  await expect(page.getByRole('link', { name: /Mental Models/ })).toBeVisible();

  await page.goto('/share/wiki/no-such-page');
  await expect(page.getByRole('heading', { name: 'This share is unavailable.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse public Wikis' })).toHaveAttribute('href', '/examples');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
