// From note-taker-ui after building, run npx playwright test -c e2e/instinct.config.js
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { installDevAuth } = require('./helpers/session');

const build = path.resolve(__dirname, '../build');
const id = n => String(n).padStart(24, '0');
const stamp = '2026-12-11T12:00:00.000Z';
const capture = (page, name) => {
  const { outputDir, name: project } = test.info().project;
  return page.screenshot({ path: path.join(outputDir, project, name + '.png'), animations: 'disabled' });
};
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function openWorkspace(page, url, now = Date.now()) {
  const payload = { id: id(999), sub: 'playwright', exp: Math.floor(now / 1000) + 3600 };
  const token = 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.signature';
  await installDevAuth(page, { token, workspacePanels: [] });
  await page.goto(url);
}

// Intercept all traffic. Only read the local build and per-test in-memory data.
test.beforeEach(async ({ context, baseURL }) => {
  await context.routeWebSocket('**/*', socket => socket.close());
  await context.route('**/*', route => {
    const request = route.request();
    const { origin, pathname } = new URL(request.url());
    if (['fetch', 'xhr'].includes(request.resourceType())) {
      if (pathname === '/api/onboarding/state') return route.fulfill({ json: { complete: true } });
      if (pathname === '/api/ui-settings') return route.fulfill({ json: {} });
      if (pathname === '/api/authored-explorations') return route.fulfill({ json: { explorations: [] } });
      return route.fulfill({ json: request.method() === 'GET' ? [] : { ok: true } });
    }
    if (origin !== baseURL) return route.abort();
    const asset = request.resourceType() === 'document' ? 'index.html' : '.' + pathname;
    const file = path.resolve(build, asset);
    if (file.startsWith(build + path.sep) && fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
      return route.fulfill({ path: file });
    }
    return route.abort();
  });
});

test.afterEach(async ({ page }) => {
  expect((await page.pageErrors()).map(error => error.stack)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});

test('Home opens one waiting decision, a book and a private weekly review', async ({ page }) => {
  const sunday = new Date('2026-12-13T15:00:00Z');
  await page.clock.setFixedTime(sunday);
  await page.route(/\/api\/home\?today=/, route => route.fulfill({ json: {
    kept: [], asks: [], forNow: [], underneath: { marks: 0 },
    review: {
      proposal: { id: id(6), title: 'The future of night trains', days: 3 },
      book: { id: id(7), title: 'The living city' },
      finished: 2, sunday: true
    }
  } }));
  await openWorkspace(page, '/', sunday.getTime());
  const review = page.getByRole('region', { name: 'Sunday review' });
  await expect(review.getByRole('link', { name: /Review the proposed change/ })).toHaveAttribute('href', '/wiki/read/' + id(6) + '?review=1');
  await expect(review.getByRole('link', { name: 'The living city' })).toHaveAttribute('href', '/books/' + id(7));
  await expect(review.getByRole('link', { name: /2 handoffs finished/ })).toHaveAttribute('href', '/away');
  await capture(page, 'home-review');
});

test('Work confirms one addition and recovers deletions from the row and card', async ({ page }) => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  let task;
  let creations = 0;
  await page.route('**/api/work-notes', async route => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ json: { entries: [], items: task ? [task] : [], folders: [] } });
    }
    const body = route.request().postDataJSON();
    creations += 1;
    await pending;
    task = { ...body, _id: id(1), revision: 0, trashedAt: null, workItem: { ...body.workItem, history: [] } };
    return route.fulfill({ json: task });
  });
  await page.route('**/api/work-notes/' + id(1), route => {
    const { expectedRevision, ...body } = route.request().postDataJSON();
    if (expectedRevision !== task.revision) return route.fulfill({ status: 409, json: { current: task } });
    task = { ...task, ...body, revision: task.revision + 1 };
    return route.fulfill({ json: task });
  });

  await openWorkspace(page, '/work?view=actions');
  const title = 'Draft the memo';
  const line = page.getByRole('textbox', { name: 'Add a line' });
  const checkbox = page.getByRole('checkbox', { name: title });
  await button(page, 'Add action').click();
  await line.fill(title);
  await line.press('Enter');
  try {
    await expect(line).toBeDisabled();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Added “Draft the memo” to Next.')).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.getByText('Added “Draft the memo” to Next.')).toBeVisible();
  await expect(checkbox).toBeVisible();
  await capture(page, 'work-added');

  async function confirmDelete() {
    const dialog = page.getByRole('dialog', { name: 'Delete task?' });
    await button(dialog, 'Delete task').click();
    await expect(page.getByText('“Draft the memo” moved to Deleted.')).toBeVisible();
    await expect(checkbox).toHaveCount(0);
    expect(task.trashedAt).toBeTruthy();
  }

  await page.getByLabel('Actions for ' + title).click();
  await button(page.locator('.work-task-menu'), 'Delete task').click();
  await confirmDelete();
  await capture(page, 'work-deleted');
  await button(page, 'Undo').click();
  await expect(checkbox).toBeVisible();
  await button(page, title).click();
  await button(page, 'Delete task').click();
  await confirmDelete();
  await page.goto('/work?view=trash');
  const restore = button(page, 'Restore ' + title);
  await expect(restore).toBeVisible();
  await capture(page, 'work-trash');
  await restore.click();
  await expect(restore).toHaveCount(0);
  await page.goto('/work?view=actions');
  await expect(checkbox).toBeVisible();
  expect(task.trashedAt).toBeNull();
  expect(creations).toBe(1);
});

test('Think paginates 537 ideas and reopens the deleted idea on Undo', async ({ page }) => {
  const ideas = Array.from({ length: 537 }, (_, i) => ({
    _id: id(i + 1), type: 'note', board: { stage: 'idea' }, tags: [], createdAt: stamp,
    updatedAt: new Date(Date.parse(stamp) - i * 60000).toISOString(),
    title: i ? 'Notebook entry ' + (i + 1) : 'Field notebook'
  }));
  const idea = ideas[0];
  const endpoint = '**/api/notebook/' + idea._id;
  await page.route(/\/api\/notebook(\?.*)?$/, route =>
    route.fulfill({ json: ideas.filter(entry => !entry.trashedAt) }));
  const detail = {
    content: '<p>A memorable sentence.</p>',
    blocks: [{ id: 'intro', type: 'paragraph', text: 'A memorable sentence.' }]
  };
  await page.route('**/api/cite/' + idea._id, route => route.fulfill({ json: { usedIn: [] } }));
  await page.route(endpoint, route => {
    if (route.request().method() === 'PUT') Object.assign(detail, route.request().postDataJSON());
    return route.fulfill({ json: { ...idea, ...detail } });
  });
  await page.route(endpoint + '/workbench', route => {
    const { workingState, expectedRevision } = route.request().postDataJSON();
    detail.workingState = { ...workingState, revision: expectedRevision + 1 };
    return route.fulfill({ json: { workingState: detail.workingState } });
  });
  await page.route(endpoint + '/trash', route => {
    const { trashed, expectedTrashedAt } = route.request().postDataJSON();
    if (!trashed && expectedTrashedAt !== idea.trashedAt) return route.fulfill({ status: 409, json: {} });
    idea.trashedAt = trashed ? stamp : null;
    return route.fulfill({ json: idea });
  });

  await openWorkspace(page, '/think?view=ideas');
  const shelf = page.getByRole('region', { name: 'Ideas 537' });
  await expect(shelf.getByRole('listitem')).toHaveCount(50);
  await capture(page, 'think-537');
  await button(shelf, 'Show 50 more').click();
  await expect(shelf.getByRole('listitem')).toHaveCount(100);
  await shelf.getByRole('button', { name: /Field notebook/ }).click();
  const title = page.getByRole('textbox', { name: 'Note title' });
  await expect(title).toHaveValue(idea.title);
  await expect(page.locator('.think-notebook-editor-body').getByText('A memorable sentence.')).toBeVisible();
  await page.locator('.think-notebook-utility summary').click();
  await button(page, 'Delete idea').click();
  await expect(page.getByRole('region', { name: 'Ideas 536' })).toBeVisible();
  await expect(button(page, 'Undo')).toBeVisible();
  expect(idea.trashedAt).toBe(stamp);
  await capture(page, 'think-deleted');
  await button(page, 'Undo').click();
  await expect(title).toHaveValue(idea.title);
  await expect(page.locator('.think-notebook-editor-body').getByText('A memorable sentence.')).toBeVisible();
  await expect(page).toHaveURL(new RegExp('entryId=' + idea._id));
  expect(idea.trashedAt).toBeNull();
  await capture(page, 'think-restored');
  await page.goto('/think?view=ideas');
  await expect(shelf.getByRole('listitem')).toHaveCount(50);
});

test('Passages retries a failed request and displays the returned passage', async ({ page }) => {
  const text = 'The overlooked passage is still here.';
  let offline = true;
  await page.route(/\/api\/highlights(\?.*)?$/, route => offline
    ? route.fulfill({ status: 500, json: { error: 'Simulated failure' } })
    : route.fulfill({ json: [{ _id: id(1), articleId: id(2), articleTitle: 'Field notes', text, tags: [], createdAt: stamp }] }));
  await openWorkspace(page, '/library?scope=passages');
  const error = page.getByRole('alert').filter({ hasText: 'Passages couldn’t load.' });
  await expect(error).toBeVisible();
  await capture(page, 'passages-error');
  offline = false;
  await button(error, 'Retry').click();
  await expect(page.locator('.library-highlight-row').filter({ hasText: text })).toBeVisible();
  await expect(error).toHaveCount(0);
  await capture(page, 'passages-loaded');
});

test('Reading map separates collocated labels and lists all subjects on phones', async ({ page }) => {
  const subjects = ['Water rights', 'Urban history', 'Public finance', 'Deep learning', 'Supply chains',
    'City planning', 'Political economy', 'Labor markets'];
  const gapNames = ['Networks', 'Habit formation', 'Collective memory'];
  const clusters = subjects.map((name, i) => ({ id: 'c' + i, name, x: 0, y: 0, radius: 0.04, size: 1 }));
  const gaps = gapNames.map(name => ({ name, writing: 4, reading: 0, x: 0, y: 0 }));
  const sources = clusters.map((cluster, i) => ({
    id: id(i + 1), title: 'An introduction to ' + cluster.name, cluster: cluster.id, marks: 3,
    x: Math.cos(i * Math.PI / 4) * 0.08, y: Math.sin(i * Math.PI / 4) * 0.08
  }));
  await page.route('**/api/library/map', route => route.fulfill({ json: {
    status: 'ready', basis: 'words', sourceCount: sources.length, sources, clusters, gaps
  } }));
  await openWorkspace(page, '/library/map');
  const labels = page.locator('text[data-label]');
  if (page.viewportSize().width <= 640) {
    const list = page.locator('.reading-map__list');
    await expect(list).toBeVisible();
    await expect(labels).toHaveCount(0);
    await expect(list.getByRole('link')).toHaveCount(subjects.length);
    await expect(list.locator('.reading-map__subject--gaps li')).toHaveCount(gaps.length);
    for (const name of subjects) await expect(list.getByRole('heading', { name, exact: true })).toBeVisible();
    for (const name of gapNames) await expect(list.getByText(name + '.', { exact: true })).toBeVisible();
    await capture(page, 'map-list');
    return;
  }
  await expect(labels).toHaveCount(subjects.length + gaps.length);
  await page.evaluate(async () => { await document.fonts.ready; });
  await capture(page, 'map-dense');
  const { visible, overlaps } = await labels.evaluateAll(nodes => {
    const rects = nodes.filter(node => node.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      .map(node => ({ name: node.textContent, box: node.getBoundingClientRect() }))
      .filter(({ box }) => box.width && box.height);
    const pairs = [];
    rects.forEach(({ name, box }, i) => {
      for (const other of rects.slice(0, i)) {
        const b = other.box;
        if (box.left < b.right && box.right > b.left && box.top < b.bottom && box.bottom > b.top) {
          pairs.push([name, other.name]);
        }
      }
    });
    return { visible: rects.map(rect => rect.name), overlaps: pairs };
  });
  expect(visible.sort()).toEqual([...subjects, ...gapNames].sort());
  expect(overlaps).toEqual([]);
});

test('A public judgment ledger drops unavailable entries and makes only public requests', async ({ page }) => {
  const published = '/api/public/wiki/pages/' + id(1) + '?ledger=1';
  const revoked = '/api/public/wiki/pages/' + id(2) + '?ledger=1';
  const requests = [];
  const claim = { text: 'Bus use will increase this year.', bornAt: '2026-01-01' };
  const criterion = 'A year of falling ridership.';
  const verdicts = [{ recordedAt: stamp, label: 'Held up' }];
  await page.route('**/*', route => {
    const request = route.request();
    if (!['xhr', 'fetch'].includes(request.resourceType())) return route.fallback();
    const url = new URL(request.url());
    const resource = url.pathname + url.search;
    requests.push(request.method() + ' ' + resource);
    if (resource === published) return route.fulfill({ json: { casebook: { claim, criterion, verdicts } } });
    return route.fulfill({ status: 404, json: { error: 'Unavailable' } });
  });
  await page.goto('/share/judgments#' + id(1) + ',' + id(2));
  await expect(page.getByRole('heading', { name: 'Judgment ledger' })).toBeVisible();
  await expect(page.getByRole('link', { name: claim.text })).toHaveAttribute('href', '/share/wiki/' + id(1));
  await expect(page.getByText(criterion)).toBeVisible();
  await expect(page.getByText('Held up')).toBeVisible();
  await expect(page.locator('article section')).toHaveCount(1);
  await capture(page, 'judgments-public');
  expect(requests.sort()).toEqual(['GET ' + published, 'GET ' + revoked]);
});
