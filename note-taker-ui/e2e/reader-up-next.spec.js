const { test, expect } = require('@playwright/test');
const { installDevAuth } = require('./helpers/session');

const id = '100000000000000000000001';
const writerId = '100000000000000000000002';
const reason = 'For the walk home after closing time.';
const essay = {
  _id: id, title: 'The Library After Six', author: 'Nora Bell', url: 'https://ledger.invalid/library',
  placement: 'later', placementReason: reason, placementAt: '2026-12-17T17:20:00Z', highlights: [],
  content: Array.from({ length: 80 }, (_, i) => `<p>Visit ${i + 1}. A few people came every evening. One was a woman who mended the hems of her children’s clothes at the long tables.</p>`).join('')
};
const queue = {
  upNext: { version: 4 },
  next: [
    { id, title: essay.title },
    { id: writerId, title: 'An Atlas of Quiet Water', minutes: 8,
      writer: { _id: writerId, name: 'Elin Marlow', current: { articleId: '100000000000000000000003' } } }
  ]
};

for (const [width, height] of [[1440, 930], [834, 1194], [390, 844]]) {
  test.describe('Reader at ' + width, () => {
    test.use({ viewport: { width, height }, hasTouch: width < 900, reducedMotion: 'reduce' });

    test('End and reopening save only the place until the reader explicitly files the essay', async ({ page, baseURL }) => {
      await installDevAuth(page);
      const writes = [];
      const places = [];
      const reads = [];
      await page.route('**/*', route => {
        const request = route.request();
        const { pathname, origin } = new URL(request.url());
        if (!['fetch', 'xhr'].includes(request.resourceType())) {
          return origin === new URL(baseURL).origin ? route.continue() : route.abort();
        }
        const reply = json => route.fulfill({ json });
        if (pathname === '/api/articles/' + id + '/reading-state') {
          if (request.method() === 'PUT') places.push(request.postDataJSON());
          return reply({ readingState: places.at(-1) || null });
        }
        if (request.method() !== 'GET' && pathname !== '/api/semantic/margins') {
          writes.push([pathname, request.postDataJSON()]);
        }
        if (pathname === '/articles/' + id) return reply(essay);
        if (pathname === '/articles/' + id + '/placement') {
          const { placement, reason: note } = request.postDataJSON();
          return reply({ placement, previousReason: reason, placementReason: note || '' });
        }
        if (pathname.startsWith('/api/library/reading')) reads.push(pathname);
        if (pathname === '/api/library/reading/next') return reply(queue);
        if (pathname === '/api/ui-settings') return reply({ theme: width === 834 ? 'tokyo-midnight' : 'light' });
        if (pathname.endsWith('/explorations')) return reply({ explorations: [] });
        return reply([]);
      });

      const path = '/library?articleId=' + id;
      await page.goto(path);
      await expect(page.getByText(reason)).toBeVisible();
      await page.keyboard.press('End');
      await expect.poll(() => places.length).toBe(1);
      expect(writes).toEqual([]);
      expect(reads).toEqual(['/api/library/reading/next']);
      const next = page.getByRole('region', { name: 'Up next' });
      const read = next.getByRole('link', { name: 'Read next, An Atlas of Quiet Water' });
      await expect(read).toBeInViewport();
      await expect(read).toHaveAttribute('href', '/library/writers/' + writerId + '?open=next');
      await expect(next).toContainText('Elin Marlow');
      await expect(next).toContainText('8 min');
      await expect(page).toHaveURL(new URL(path, baseURL).href);

      await page.reload();
      await page.locator('.article-done').waitFor();
      await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
      await expect(read).toBeInViewport();
      await expect(page.getByText(reason)).toBeAttached();
      expect(places).toHaveLength(1);
      expect(writes).toEqual([]);
      await page.getByRole('button', { name: 'Mark as read' }).click();
      await page.getByRole('button', { name: 'Put it back' }).click();
      await expect(page.getByText(reason)).toBeAttached();
      expect(writes).toEqual([
        ['/articles/' + id + '/placement', { placement: 'stream' }],
        ['/articles/' + id + '/placement', { placement: 'later', reason }]
      ]);
    });
  });
}
