const test = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('../../scripts/forum_fixture');

test('Forum publication, discovery and withdrawal', async t => {
  const f = await fixture();
  t.after(f.close);
  const { request, call, specs, actors, posts, publish, models } = f;
  const { Article, Museum, Edition, WikiPage, ForumPost } = models;
  const feed = async (who, params = '') => (await call(who, (who === null ? 'public/' : '') + 'forum?' + params)).posts;
  const ids = rows => rows.map(p => p.id);
  const discussion = 'forum?id=' + posts[9];
  const route = 'editions/' + specs[9].sourceId + '/share';
  const { slug } = await call(9, route);
  const issue = 'public/editions/' + slug;
  const assertStatus = async (expected, ...args) => assert.equal((await request(...args)).status, expected, args[1]);

  await t.test('one shared day, distinct private lenses, honest reasons and no internal identifiers', async () => {
    for (const who of [null, 10, 11]) {
      const all = await feed(who);
      assert.deepEqual(ids(all), posts);
      assert.match(all[9].reason, /quiet port/);
      assert.equal(all[0].byline, 'Mara Vale');
      assert.equal(all[0].author, 'Eli Moss');
      assert.doesNotMatch(JSON.stringify(all), /PRIVATE_|readerState|opens|userId|sourceId|utm_source/);
    }
    assert.deepEqual(ids(await feed(10, 'view=following')), [posts[9]]);
    assert.deepEqual(ids(await feed(11, 'view=following')), [posts[0], f.writingId, f.trailId]);
    assert.deepEqual(ids(await feed(10, 'view=topics')), [posts[9]]);
    assert.deepEqual(ids(await feed(11, 'view=topics')), [posts[1], posts[0]]);
    assert.deepEqual(await feed(8, 'view=topics'), []);
    assert.deepEqual(await feed(8, 'view=following'), []);
    assert.match((await request(10, 'forum')).cache, /no-store/);
    await assertStatus(401, null, 'public/forum?view=following');
    await assertStatus(401, null, 'forum');
    await assertStatus(403, 0, 'forum/' + posts[0] + '/pick', 'POST', { priority: 1, reason: 'My pick' });
  });

  await t.test('only a human owner confirms the exact preview and can withdraw it', async () => {
    await assertStatus(404, 1, 'forum/preview', 'POST', specs[0]);
    await assertStatus(404, 1, 'forum/options/article/' + specs[0].sourceId);
    await assertStatus(403, 0, 'forum/preview', 'POST', specs[0], true);
    await assertStatus(404, 10, 'forum/' + posts[9], 'DELETE');
    // Legacy revocation is idempotent, including when the caller owns no share.
    await assertStatus(200, 10, route, 'DELETE');
    assert.equal((await call(null, issue)).items[0].finding, '100 units shipped');
    const preview = await call(0, 'forum/preview', 'POST', specs[0]);
    assert.deepEqual(Object.keys(preview.preview).sort(), ['author', 'byline', 'kind', 'museum', 'passage', 'title', 'topic', 'url', 'why']);
    assert.doesNotMatch(JSON.stringify(preview), /PRIVATE_|opens|tags/);
    await assertStatus(409, 0, 'forum/publish', 'POST', { ...specs[0], why: 'Changed', previewHash: preview.previewHash });
    await assertStatus(409, 0, 'forum/publish', 'POST', specs[0]);
    const legacy = await call(null, 'public/museums/mara');
    assert.equal(legacy.museum.pieces.length, 5);
    assert.deepEqual(legacy.museum.pieces.map(p => p.title), f.story.map(p => p.title));
    assert.doesNotMatch(JSON.stringify(legacy), /PRIVATE_|targetId/);
    const order = f.story.map(p => p.accession);
    assert.ok((await call(0, 'museum')).museum.pieces.every(p => p.kind === 'article'));
    await assertStatus(400, 0, 'museum/order', 'PUT', { order: order.map(() => order[0]) });
    await assertStatus(403, 0, 'museum/order', 'PUT', { order: [...order].reverse() }, true);
    await assertStatus(404, 10, 'museum/pieces/' + order[0], 'PATCH', { why: 'Not mine' });
    await assertStatus(403, 0, 'museum/pieces/' + order[0], 'PATCH', { why: 'Agent' }, true);
    assert.deepEqual(ids(await feed(null, 'view=museum&museum=mara')), [posts[0], f.writingId, f.trailId]);
    await Museum.updateOne({ userId: actors[0] }, { $set: { open: false } });
    assert.deepEqual(await feed(null, 'view=museum&museum=mara'), []);
    assert.equal((await feed(null))[0].museum, '');
    await assertStatus(404, null, 'public/museums/mara');
  });

  await t.test('re-sharing a Wiki requires a fresh Forum preview and never restores the old discussion', async () => {
    const spec = specs[3];
    const page = 'wiki/pages/' + spec.sourceId;
    const legacy = await ForumPost.create({ userId: actors[3], ...spec, published: true, title: 'OLD_DISCLOSURE' });
    await assertStatus(404, null, 'public/forum?id=' + legacy.id);
    const { previewHash } = await call(3, 'forum/preview', 'POST', spec);
    await assertStatus(404, 1, page, 'PATCH', { visibility: 'private' });
    await call(3, page, 'PATCH', { visibility: 'private' });
    await assertStatus(404, 3, 'forum/preview', 'POST', spec);
    await assertStatus(403, 3, page, 'PATCH', { visibility: 'shared' }, true);
    await call(3, page, 'PATCH', { visibility: 'shared' });
    await assertStatus(409, 3, 'forum/publish', 'POST', { ...spec, previewHash });
    await assertStatus(404, 10, 'forum?id=' + posts[3]);
    await assertStatus(404, 10, 'forum/' + posts[3] + '/reply', 'POST', {});
    assert.deepEqual(await feed(null, 'view=search&q=title%20deeds'), []);
    await assertStatus(404, null, 'public/forum?id=' + legacy.id);
    const replacement = await publish(3, spec);
    assert.notEqual(replacement, posts[3]);
    const publicView = await call(null, 'public/forum?id=' + replacement);
    assert.doesNotMatch(JSON.stringify(publicView), /forumGrant|wikiGrant|PRIVATE_/);
    assert.deepEqual(publicView.posts[0].replies, []);
    await WikiPage.updateOne({ userId: actors[3] }, { $set: { visibility: 'private' } });
    await WikiPage.updateOne({ userId: actors[3] }, { $set: { visibility: 'shared' } });
    await assertStatus(404, 10, 'forum?id=' + replacement);
    await assertStatus(404, null, 'public/forum?id=' + posts[3]);
    assert.ok(!ids(await feed(null)).includes(posts[3]));
  });

  await t.test('work, pencil, suppressed readings and changed highlights cannot be published', async () => {
    const userId = actors[0];
    for (const fields of [{ pencil: { agent: 'ink' } }, { blocks: [{ id: 'draft', pencil: true }] }, { knowledgeContext: 'work' }]) {
      const note = await models.NotebookEntry.create({ userId, title: 'Draft', content: 'PRIVATE_DRAFT.', ...fields });
      await assertStatus(404, 0, 'forum/options/note/' + note.id);
    }
    const a = await Article.create({ userId, title: 'Reading', url: 'https://read.example/', highlights: [
      { text: 'Shown.' }, { text: 'PRIVATE_DRAFT', pencil: { agent: 'ink' } }
    ] });
    const spec = { ...specs[0], sourceId: a.id, linkMuseum: false };
    const options = await call(0, 'forum/options/article/' + a.id);
    assert.deepEqual(options.choices.map(c => c.passage), ['', 'Shown.']);
    const { previewHash } = await call(0, 'forum/preview', 'POST', spec);
    await Article.updateOne({ userId, _id: a.id }, { $set: { 'highlights.0.text': 'Revised.' } });
    await assertStatus(409, 0, 'forum/publish', 'POST', { ...spec, previewHash });
    await Article.updateOne({ userId, _id: a.id }, { $set: { archived: true } });
    await assertStatus(404, 0, 'forum/options/article/' + a.id);
    await assertStatus(400, 1, 'forum/' + posts[0] + '/reply', 'POST', { byline: 'Ari', body: 'Response', url: 'javascript:alert(1)' });
  });

  await t.test('tracking aliases collapse, a curator can keep an independent counterclaim', async () => {
    const duplicate = await Article.create({ userId: actors[1], title: 'Another title', url: 'https://www.field0.example/walk/?utm_campaign=another' });
    const alias = await publish(1, { ...specs[1], kind: 'article', sourceId: duplicate.id }, 10);
    assert.ok(!ids(await feed(null)).includes(alias));
    await call(11, 'forum/' + alias + '/pick', 'POST', { priority: 10, reason: 'A competing measurement', counterclaim: true });
    assert.ok(ids(await feed(null)).includes(alias));
    assert.equal((await feed(null)).filter(p => p.counterclaim).length, 1);
  });

  await t.test('an older discussion keeps the public introduction without the reader’s private context', async () => {
    const { hashPublicEdition } = require('../services/editionShape');
    const privateId = '1234567890abcdef12345678';
    const fields = {
      itemId: privateId,
      why: 'PRIVATE_Reading notes',
      boundary: 'Codex saved this for you. You have not read it yourself yet.'
    };
    const { snapshot } = await models.SharedEdition.findOne({ slug }).lean();
    Object.assign(snapshot.items[0], fields);
    await models.SharedEdition.updateOne({ slug }, { $set: { snapshot, contentHash: hashPublicEdition(snapshot) } });
    await ForumPost.updateOne({ _id: posts[9] }, { $set: { itemId: privateId } });
    await Edition.updateOne({ userId: actors[9] }, { $set: {
      'items.0.itemId': privateId, 'items.0.boundary': fields.boundary, 'items.0.why': 'PRIVATE_Updated reason'
    } });

    const state = await call(9, route);
    const [post] = (await call(null, 'public/' + discussion)).posts;
    assert.equal(post.why, specs[9].why);
    assert.equal(state.stale, false);
    const paper = await call(null, issue);
    assert.deepEqual(paper.items, state.preview.items);
    assert.equal(post.boundary, paper.items[0].boundary);
    assert.doesNotMatch(JSON.stringify([state, paper, post]), /PRIVATE_|1234567890abcdef12345678|saved this for you|not read it/);
  });

  await t.test('one live discussion, independent source save and dated correction', async () => {
    await call(10, 'forum/' + posts[9] + '/reply', 'POST', { byline: 'Ari Moss', body: 'Check the order column.', url: 'https://quay.example/key' });
    await call(10, 'forum/' + posts[9] + '/save', 'POST', { url: 'https://ignored.example' });
    const initial = await call(9, route);
    assert.equal(initial.discussion, posts[9]);
    assert.deepEqual(ids(await feed(null, 'view=museum&museum=ada')), [posts[9]]);
    await Edition.updateOne({ userId: actors[9] }, { $set: { 'items.0.finding': '100 ordered' } });
    assert.equal((await call(null, issue)).items[0].finding, '100 units shipped');
    assert.equal((await call(10, discussion)).posts[0].passage, '100 units shipped');
    await assertStatus(409, 9, route, 'PUT', { previewHash: initial.currentHash });
    const changed = await call(9, route);
    await assertStatus(400, 9, route, 'PUT', { previewHash: changed.currentHash });
    await call(9, route, 'PUT', { previewHash: changed.currentHash, correction: '100 units shipped → 100 ordered' });
    const [corrected] = (await call(null, 'public/' + discussion)).posts;
    assert.equal(corrected.passage, '100 ordered');
    assert.equal(corrected.replies[0].body, 'Check the order column.');
    assert.match(corrected.correction.text, /100 ordered/);
    assert.ok(Date.parse(corrected.correction.at));
    assert.deepEqual((await call(null, issue)).correction, corrected.correction);
    assert.doesNotMatch(JSON.stringify(corrected), /userId|readerState|PRIVATE_/);
  });

  await t.test('withdrawal removes all projections, keeping only the reader’s independently public source', async () => {
    const day = (await call(null, 'public/forum')).day;
    await assertStatus(400, 9, 'forum/' + posts[9], 'DELETE');
    await assertStatus(400, 9, 'forum/' + posts[9] + '?scope=other', 'DELETE');
    await assertStatus(404, 10, 'forum/' + posts[9] + '?scope=issue', 'DELETE');
    assert.equal((await call(null, issue)).items[0].finding, '100 ordered');
    await call(9, 'forum/' + posts[9] + '?scope=issue', 'DELETE');
    await assertStatus(404, null, issue);
    for (const who of [null, 10]) {
      await assertStatus(404, who, (who === null ? 'public/' : '') + discussion);
      for (const query of ['day=' + day, 'view=search&q=ordered', 'view=topics&topic=Trade', 'view=museum&museum=ada', ...(who ? ['view=following'] : [])]) {
        const rows = await feed(who, query);
        assert.ok(!ids(rows).includes(posts[9]));
        assert.doesNotMatch(JSON.stringify(rows), /100 ordered|100 units shipped|A ledger at the dock/);
      }
    }
    await assertStatus(404, 10, 'forum/' + posts[9] + '/save', 'POST', {});
    const saved = await Article.findOne({ userId: actors[10] }).lean();
    assert.equal(saved.importMeta.provider, 'forum');
    assert.equal(saved.importMeta.sourceUrl, 'https://quay.example/orders');
    assert.equal(saved.title, 'Port register, folio 6');
    assert.equal(saved.url, 'https://quay.example/orders');
    assert.doesNotMatch(JSON.stringify(saved), /100 ordered|100 units shipped|PRIVATE_|A ledger at the dock/);
    assert.equal(await ForumPost.countDocuments({ userId: actors[9] }), 0);
    assert.equal(await Edition.countDocuments({ userId: actors[9] }), 1);
    const reshared = await call(9, route, 'POST', { previewHash: (await call(9, route)).currentHash });
    assert.notEqual(reshared.slug, slug);
    await assertStatus(404, null, issue);
    await assertStatus(404, 10, discussion);
    const again = await publish(9, specs[9]);
    assert.notEqual(again, posts[9]);
    await call(9, 'forum/' + again + '?scope=forum', 'DELETE');
    await assertStatus(404, 10, 'forum?id=' + again);
    assert.equal((await call(null, 'public/editions/' + reshared.slug)).items[0].finding, '100 ordered');
    const last = await publish(9, specs[9]);
    assert.notEqual(last, again);
    await assertStatus(404, null, 'public/forum?id=' + again);
    assert.deepEqual((await call(10, 'forum?id=' + last)).posts[0].replies, []);
    await call(9, route, 'DELETE');
    await assertStatus(404, 10, 'forum?id=' + last);
    assert.deepEqual(await feed(10, 'view=following'), []);
  });

  await t.test('saving a suppressed URL restores only the reader’s Library copy and keeps their notes', async () => {
    const url = 'https://field0.example/walk';
    const own = await Article.create({ userId: actors[11], title: 'My copy', url, archived: true, hiddenFromHome: true,
      highlights: [{ text: 'My passage', note: 'PRIVATE_MARGIN' }] });
    const other = await Article.create({ userId: actors[8], title: 'Another copy', url, archived: true });
    const read = async () => (await feed(11, 'id=' + posts[0]))[0].libraryArticleId;
    assert.equal(await read(), undefined);
    assert.deepEqual(await call(11, 'forum/' + posts[0] + '/save', 'POST'), { articleId: own.id });
    assert.equal(await read(), own.id);
    const restored = await Article.findOne({ userId: actors[11], url }).lean();
    assert.equal(restored.archived, false);
    assert.equal(restored.hiddenFromHome, false);
    assert.equal(String(restored._id), own.id);
    assert.equal(restored.highlights[0].note, 'PRIVATE_MARGIN');
    assert.equal(await Article.countDocuments({ userId: actors[11], url }), 1);
    assert.equal((await Article.findOne({ userId: actors[8], _id: other.id })).archived, true);
    assert.doesNotMatch(JSON.stringify(await feed(null)), /PRIVATE_MARGIN/);
    await Article.updateOne({ userId: actors[8], _id: other.id }, { $set: { debugOnly: true } });
    await assertStatus(400, 8, 'forum/' + posts[0] + '/save', 'POST');
    assert.equal((await Article.findOne({ userId: actors[8], _id: other.id })).archived, true);
  });

  await t.test('closing an account withdraws its contributions, portrait and replies, leaving other readers intact', async () => {
    const { takeSharesDown } = require('../services/accountShares');
    const path = 'forum/' + posts[1] + '/reply';
    await call(0, path, 'POST', { byline: 'Mara', body: 'My recording', url: 'https://audio.example/walk' });
    await call(8, path, 'POST', { byline: 'Bo', body: 'Another recording', url: 'https://audio.example/street' });
    await Museum.updateOne({ userId: actors[0] }, { $set: { open: true } });
    await call(null, 'public/museums/mara');
    await takeSharesDown({ models, userId: actors[0] });
    await assertStatus(404, null, 'public/museums/mara');
    for (const id of [posts[0], f.writingId, f.trailId]) {
      await assertStatus(404, null, 'public/forum?id=' + id);
      await assertStatus(404, 11, 'forum?id=' + id);
    }
    assert.deepEqual(await feed(11, 'view=following'), []);
    assert.deepEqual(await feed(null, 'view=search&q=quiet%20side'), []);
    assert.ok(!ids(await feed(null)).includes(posts[0]));
    const [remaining] = await feed(null, 'id=' + posts[1]);
    assert.deepEqual(remaining.replies.map(reply => reply.byline), ['Bo']);
    await call(null, 'public/museums/ada');
  });
});
