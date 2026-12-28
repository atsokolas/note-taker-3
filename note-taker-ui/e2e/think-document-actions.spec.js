const { test, expect } = require('@playwright/test');
const { appendDevToken, installDevAuth } = require('./helpers/session');

const id = '64f200000000000000000101';
const note = {
  _id: id, title: 'The lake keeps two clocks', type: 'note', tags: [],
  blocks: [{ id: 'opening', type: 'paragraph', text: 'At first light the water looks still.' }],
  workingState: {
    revision: 1,
    outline: [0, 1, 2, 3, 4, 5, 5].map((depth, i) => ({ id: 'p' + i, depth, text: 'Point ' + i }))
  }
};

for (const width of [1440, 1194, 390]) {
  test.describe('Document actions at ' + width, () => {
    test.use({ viewport: { width, height: 844 }, hasTouch: width < 1200, reducedMotion: 'no-preference' });

    test('keeps the page still and returns focus from actions and Outline', async ({ page, baseURL }) => {
      const token = await installDevAuth(page);
      const calls = [];
      await page.route('**/*', route => {
        const { pathname: path, origin } = new URL(route.request().url());
        if (!path.startsWith('/api/')) {
          if (['fetch', 'xhr'].includes(route.request().resourceType())) return route.fulfill({ json: [] });
          return origin === new URL(baseURL).origin ? route.continue() : route.abort();
        }
        calls.push(path);
        const fixtures = {
          '/api/notebook': [note],
          ['/api/notebook/' + id]: note,
          ['/api/cite/' + id]: { usedIn: [] },
          '/api/ui-settings': { theme: 'dark' },
          '/api/onboarding/state': { complete: true },
          '/api/authored-explorations': { explorations: [] }
        };
        return route.fulfill({ json: fixtures[path] || [] });
      });
      await page.goto(appendDevToken('/think?tab=notebook&entryId=' + id, token));
      const more = page.locator('.think-notebook-utility__more > summary');
      const actions = page.locator('.think-notebook-utility__more > div');
      const outline = page.locator('[data-context-trigger="outline"]');
      await expect(page.locator('.ProseMirror')).toContainText(note.blocks[0].text);
      await page.evaluate(() => document.fonts.ready);
      await more.focus();
      await more.evaluate(el => Promise.all(el.closest('main').getAnimations({ subtree: true })
        .filter(animation => animation.animationName === 'wfp-enter').map(animation => animation.finished)));
      const writing = () => page.locator('.think-notebook-title-input, .ProseMirror p').evaluateAll(elements =>
        elements.map(el => { const { x, y } = el.getBoundingClientRect(); return [x, y]; }));
      const before = await writing();
      expect(calls).not.toContain('/api/museum');
      calls.length = 0;
      await more.press('Enter');
      await expect(actions.getByText('Try wording')).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await expect(actions.getByText('Make a Wiki page')).toBeFocused();
      await page.keyboard.press('End');
      await expect(actions.getByText('Move to Trash')).toBeFocused();
      await expect(actions).toBeInViewport({ ratio: 1 });
      expect(await writing()).toEqual(before);
      await page.keyboard.press('Escape');
      await expect(more).toBeFocused();
      await expect(actions).toBeHidden();
      await more.click();
      await page.mouse.click(4, 100);
      await expect(actions).toBeHidden();
      expect(await writing()).toEqual(before);
      await expect.poll(() => calls.filter(path => path === '/api/museum').length).toBe(1);
      expect(calls.filter(path => path.startsWith('/api/notebook'))).toEqual([]);

      const activate = control => width < 1200 ? control.tap() : control.click();
      await activate(more);
      await activate(actions.getByText('Scratchpad'));
      await expect(page.getByRole('tab', { name: 'Scratchpad' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(more).toBeFocused();
      if (width > 760) await more.press('Enter');
      await outline.press('Enter');
      await expect(page.getByRole('tab', { name: 'Outline' })).toBeFocused();
      const points = page.locator('.notebook-outline textarea');
      for (const field of [points.first(), points.last()]) {
        await field.press('Tab');
        await expect(field).not.toBeFocused();
      }
      await page.keyboard.press('Escape');
      await expect(width > 760 ? more : outline).toBeFocused();
      await expect(page.locator('.notebook-outline')).toBeHidden();
    });
  });
}
