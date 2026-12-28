const test = require('node:test');
const assert = require('node:assert/strict');
const { Types } = require('mongoose');
const { fixture } = require('../../scripts/forum_fixture');

test('Forum community on disposable MongoDB', async t => {
  const { models, actors, posts, specs, call, request, publish, close } = await fixture();
  t.after(close);
  const { ForumPost, ForumReader, Article, Edition, SharedEdition } = models;
  const status = async (expected, ...args) => {
    const { status, data } = await request(...args);
    assert.equal(status, expected, args[1] + ' ' + JSON.stringify(data).slice(0, 150));
  };
  const read = (who, query) => call(who, (who == null ? 'public/' : '') + 'forum?' + query);
  const detail = async (who, id) => (await read(who, 'id=' + id)).posts[0];
  const action = (who, id, name, data) => call(who, 'forum/' + id + '/' + name, 'POST', data);
  const list = async (who, view) => (await read(who, 'view=' + view)).posts;
  const ids = rows => rows.map(p => p.id);
  const noPrivate = value => assert.doesNotMatch(JSON.stringify(value),
    /userId|sourceId|editionId|itemId|voters|reports|muted|blocked|bookmarks|PRIVATE_|utm_source|saved this for you|not read it/);
  const writing = { kind: 'writing', byline: 'Quinn', topic: 'Clocks', why: 'How did the tower keep time?' };
  const quote = id => ({ ...writing, kind: 'quote', sourceId: id, selection: 0, byline: 'Ellis', why: 'Another view' });
  let original, citation;

  await t.test('writing requires an exact, human-confirmed preview, appears in New and is searchable', async () => {
    await status(403, 10, 'forum/preview', 'POST', writing, true);
    await status(400, 10, 'forum/preview', 'POST', { ...writing, why: 'x'.repeat(651) });
    const { preview, previewHash } = await call(10, 'forum/preview', 'POST', { ...writing, passage: 'PRIVATE_FORGED' });
    noPrivate(preview);
    assert.equal(preview.title, '');
    await status(409, 10, 'forum/publish', 'POST', { ...writing, title: 'A different title', previewHash });
    await status(409, 8, 'forum/publish', 'POST', { ...writing, previewHash });
    original = await publish(10, writing);
    await status(409, 10, 'forum/publish', 'POST', { ...writing, previewHash });
    assert.equal((await list(null, 'new'))[0].id, original);
    assert.deepEqual(ids(await list(10, 'mine&q=Tower&topic=Clocks')), [original]);
    const { topics } = await read(null, 'view=new&topic=Clocks');
    assert.ok(topics.includes('Clocks') && topics.includes('Sound'));
    assert.equal((await list(10, 'mine&topic=Weather')).length, 0);
    assert.equal((await detail(10, original)).mine, true);
    assert.ok(!(await list(null, 'today')).some(p => p.id === original));
    assert.ok((await read(8, 'view=new')).people.some(p => p.byline === writing.byline && p.postId === original));
    await action(8, original, 'follow', { follow: true });
    assert.deepEqual(ids(await list(8, 'following')), [original]);
    await action(8, original, 'follow', { follow: false });
    assert.deepEqual(await list(8, 'following'), []);
    citation = await publish(5, quote(original));
    assert.equal((await detail(null, citation)).quote.why, writing.why);
    const row = await ForumPost.findById(citation).lean();
    assert.doesNotMatch(JSON.stringify(row), /tower|Quinn/);
  });

  await t.test('Add to Library privately links writing and quotes, independently of bookmarks', async () => {
    await status(401, null, 'forum/' + original + '/save', 'POST');
    await status(403, 8, 'forum/' + original + '/save', 'POST', {}, true);
    for (const id of [original, citation]) {
      const result = await action(8, id, 'save', { url: 'https://ignored.example', title: 'PRIVATE_FORGED' });
      assert.deepEqual(await action(8, id, 'save', {}), result);
      const copy = await Article.findOne({ _id: result.articleId, userId: actors[8] }).lean();
      assert.equal(new URL(copy.url).pathname, '/forum/' + id);
      assert.equal(copy.importMeta.sourceType, 'discussion');
      assert.equal(copy.importMeta.sourcePath, '/forum/' + id);
      assert.equal(copy.title, 'Forum · Clocks');
      assert.doesNotMatch(JSON.stringify(copy), /tower|Quinn|Another view|PRIVATE_|ignored/);
      assert.equal(await Article.countDocuments({ userId: actors[8], url: copy.url }), 1);
      const item = (await list(8, 'new')).find(p => p.id === id);
      assert.equal(item.libraryArticleId, result.articleId);
      assert.equal(item.saved, false);
      assert.equal((await detail(8, id)).libraryArticleId, result.articleId);
      assert.equal((await detail(10, id)).libraryArticleId, undefined);
      assert.equal((await detail(null, id)).libraryArticleId, undefined);
    }
    assert.deepEqual(await list(8, 'saved'), []);
  });

  await t.test('standalone writing citations save only a valid, cleaned source', async () => {
    const post = await publish(3, { ...writing, title: 'Pendulums', why: 'A diagram.\nhttps://clock.example/diagram?utm_source=mail' });
    const { articleId } = await action(8, post, 'save', {});
    const copy = await Article.findOne({ _id: articleId, userId: actors[8] }).lean();
    assert.equal(copy.url, 'https://clock.example/diagram');
    assert.equal(copy.title, 'Pendulums');
    assert.doesNotMatch(JSON.stringify(copy), /A diagram|utm_source/);
    await call(3, 'forum/' + post, 'DELETE');
    await status(404, 8, 'forum/' + post + '/save', 'POST');
    const unsafe = await publish(3, { ...writing, why: 'A diagram.\nhttps://clock.example/diagram?token=PRIVATE_KEY' });
    const fallback = await action(8, unsafe, 'save', {});
    const link = await Article.findOne({ _id: fallback.articleId, userId: actors[8] }).lean();
    assert.equal(link.importMeta.sourcePath, '/forum/' + unsafe);
    assert.doesNotMatch(JSON.stringify(link), /PRIVATE_KEY/);
    await call(3, 'forum/' + unsafe, 'DELETE');
  });

  await t.test('one recommendation per other reader, no self votes, private bookmarks and optional reply sources', async () => {
    await status(400, 10, 'forum/' + original + '/vote', 'POST', { vote: true });
    await status(400, 9, 'forum/' + original + '/vote', 'POST', { vote: 'yes' });
    await Promise.all([8, 8, 9].map(who => action(who, original, 'vote', { vote: true })));
    assert.equal((await detail(8, original)).votes, 2);
    assert.equal((await detail(8, original)).voted, true);
    assert.equal((await detail(1, original)).voted, false);
    await action(9, original, 'vote', { vote: false });
    assert.equal((await detail(9, original)).votes, 1);
    assert.equal((await list(null, 'top'))[0].id, original);
    const before = await Article.countDocuments({ userId: actors[8] });
    await action(8, original, 'bookmark', { save: true });
    await action(8, original, 'bookmark', { save: true });
    assert.equal(await Article.countDocuments({ userId: actors[8] }), before);
    assert.deepEqual(ids(await list(8, 'saved')), [original]);
    assert.equal((await detail(8, original)).saved, true);
    assert.equal((await detail(10, original)).saved, false);
    assert.equal((await detail(null, original)).saved, undefined);
    await status(401, null, 'public/forum?view=saved');
    await action(8, original, 'bookmark', { save: false });
    assert.deepEqual(await list(8, 'saved'), []);
    const first = { byline: 'Luz', body: 'Did it stop at noon?' };
    await action(9, original, 'reply', first);
    const { replies: [parent] } = await detail(9, original);
    assert.ok(parent.mine && parent.id);
    assert.ok(!parent.url);
    await status(404, 8, 'forum/' + citation + '/reply', 'POST', { ...first, parentId: parent.id });
    for (const url of ['https://localhost/secret', 'http://127.0.0.1/', 'https://user:pass@example.com/', 'https://news.example/?token=SECRET']) {
      await status(400, 8, 'forum/' + original + '/reply', 'POST', { ...first, url });
    }
    await action(8, original, 'reply', { byline: 'Mia', body: 'The log has a gap.', parentId: parent.id,
      url: 'https://clock.example/log?utm_source=reader#fragment' });
    const thread = await detail(null, original);
    assert.equal(thread.replyCount, 2);
    assert.equal(thread.replies[1].parentId, parent.id);
    assert.equal(thread.replies[1].url, 'https://clock.example/log');
    const page = await read(null, 'view=top');
    assert.equal(page.examples[0].body, 'The log has a gap.');
    assert.equal(page.posts[0].replies, undefined);
    noPrivate([thread, page]);
  });

  await t.test('unshared findings publish independently without private context, corrections follow stable items', async () => {
    const userId = actors[2];
    const base = { title: 'Mariner records', url: 'https://port.example/dock?utm_source=x', finding: 'Three berths.',
      boundary: 'An agent saved this for you. You have not read it yourself yet.', itemId: '1234567890abcdef12345678',
      why: 'PRIVATE_REASON', passage: 'PRIVATE_EXCERPT', plain: 'PRIVATE_PLAIN', sourceLabel: 'PRIVATE_LABEL', note: 'PRIVATE_NOTE' };
    const other = { ...base, itemId: 'second', title: 'Another source', url: 'https://port.example/other', finding: 'PRIVATE_OTHER' };
    const issue = await Edition.create({ userId, title: 'PRIVATE_ISSUE', profile: 'weekly', windowStart: new Date(),
      windowEnd: new Date(), items: [{ ...other, itemId: 'invalid', url: 'https://port.example/?token=secret' }, base, other] });
    const path = 'forum/sources?kind=finding&sourceId=' + issue.id;
    await status(403, 2, path, 'GET', undefined, true);
    assert.deepEqual((await call(4, path)).sources, []);
    const { sources } = await call(2, path + '&q=mariner');
    assert.equal(sources.length, 1);
    assert.equal(sources[0].selection, 1);
    assert.equal(sources[0].itemId, base.itemId);
    assert.doesNotMatch(JSON.stringify(sources), /PRIVATE_|utm_source|saved this for you/);
    const spec = { ...writing, kind: 'finding', sourceId: issue.id, selection: 1 };
    await status(404, 2, 'forum/preview', 'POST', { ...spec, selection: 0 });
    await status(404, 3, 'forum/preview', 'POST', spec);
    const { preview, previewHash } = await call(2, 'forum/preview', 'POST', spec);
    noPrivate(preview);
    assert.equal(preview.title, base.title);
    assert.equal(preview.passage, base.finding);
    assert.equal(preview.why, writing.why);
    await status(409, 2, 'forum/publish', 'POST', { ...spec, selection: 2, previewHash });
    const finding = await publish(2, spec);
    const second = await publish(2, { ...spec, selection: 2 });
    assert.notEqual(second, finding);
    await call(2, 'forum/' + second, 'DELETE');
    assert.equal(await SharedEdition.countDocuments({ userId }), 0);
    const quoteId = await publish(3, quote(finding));
    await action(8, finding, 'reply', { byline: 'Mia', body: 'Any changes?' });
    const route = 'forum/' + finding + '/correction';
    await status(404, 3, route);
    const previous = await call(2, route);
    const beforeChange = await call(4, 'forum/preview', 'POST', quote(finding));
    await Edition.updateOne({ userId, _id: issue.id }, { $set: { items: [{ ...base, finding: 'Four berths.' }, other] } });
    assert.equal((await detail(null, finding)).passage, base.finding);
    const correction = 'One missing berth added.';
    await status(409, 2, 'forum/' + finding + '/correct', 'POST', { previewHash: previous.previewHash, correction });
    const current = await call(2, route);
    noPrivate(current);
    await status(400, 2, 'forum/' + finding + '/correct', 'POST', { previewHash: current.previewHash });
    await action(2, finding, 'correct', { previewHash: current.previewHash, correction });
    await status(409, 4, 'forum/publish', 'POST', { ...quote(finding), previewHash: beforeChange.previewHash });
    const corrected = await detail(null, finding);
    assert.equal(corrected.passage, 'Four berths.');
    assert.equal(corrected.correction.text, correction);
    assert.equal(corrected.replies.length, 1);
    assert.equal((await detail(null, quoteId)).quote.passage, corrected.passage);
    noPrivate([corrected, await detail(null, quoteId)]);
    assert.doesNotMatch(JSON.stringify(corrected), /1234567890abcdef12345678/);
    await action(8, finding, 'save', {});
    await action(8, finding, 'bookmark', { save: true });
    await call(2, 'forum/' + finding, 'DELETE');
    assert.deepEqual(await list(8, 'saved'), []);
    assert.equal((await detail(8, quoteId)).quote, null);
    assert.equal((await detail(null, quoteId)).quote, null);
    assert.equal(await Edition.countDocuments({ userId }), 1);
    assert.ok(await Article.exists({ userId: actors[8], url: 'https://port.example/dock' }));
    await status(404, 8, 'forum/preview', 'POST', quote(finding));
  });

  await t.test('Library chooser excludes private marks, other readers, hidden sources and secret URLs', async () => {
    const userId = actors[7];
    const base = { userId, title: 'Rain map', url: 'https://tide.example/map?utm_source=letter', content: 'PRIVATE_BODY',
      highlights: [{ text: 'PRIVATE_QUOTE', note: 'PRIVATE_NOTE' }] };
    const article = await Article.create(base);
    await Article.create({ ...base, hiddenFromHome: true, url: 'https://tide.example/hidden' });
    await Article.create({ ...base, url: 'https://tide.example/?api_key=PRIVATE_KEY' });
    await Article.create({ ...base, url: 'https://tide.example/archived', archived: true });
    await Article.create({ ...base, url: 'https://tide.example/pencil', pencil: { agent: 'Pencil' } });
    const path = 'forum/sources?kind=article&q=rain%20map';
    const { sources } = await call(7, path);
    assert.deepEqual(sources.map(row => row.sourceId), [article.id]);
    assert.equal(sources[0].url, 'https://tide.example/map');
    assert.doesNotMatch(JSON.stringify(sources), /PRIVATE_/);
    assert.deepEqual((await call(4, path + '&sourceId=' + article.id)).sources, []);
    const id = await publish(7, { ...writing, kind: 'article', sourceId: article.id, selection: 0, passage: 'PRIVATE_FAKE' });
    const published = await detail(null, id);
    noPrivate(published);
    assert.equal(published.passage, '');
    assert.equal((await detail(7, id)).libraryArticleId, article.id);
    assert.deepEqual(await action(7, id, 'save', {}), { articleId: article.id });
    assert.equal((await Article.findOne({ _id: article.id, userId: actors[7] })).content, 'PRIVATE_BODY');
    const other = await action(4, id, 'save', {});
    assert.notEqual(other.articleId, article.id);
    assert.doesNotMatch(JSON.stringify(await Article.findOne({ _id: other.articleId, userId: actors[4] })), /PRIVATE_/);
    assert.doesNotMatch(JSON.stringify(await list(null, 'new')), /libraryArticleId/);
  });

  await t.test('muting is private, blocking is mutual, both affect quotes and can be undone', async () => {
    const replyId = (await detail(7, original)).replies[0].id;
    await action(7, original, 'mute', { mute: true, replyId });
    const muted = await detail(7, original);
    assert.equal(muted.replies.length, 1);
    assert.equal(muted.replyCount, 1);
    assert.equal(muted.replies[0].parentId, undefined);
    assert.equal((await detail(null, original)).replyCount, 2);
    assert.deepEqual((await call(7, 'forum/hidden')).people, [
      { byline: 'Luz', postId: original, replyId, muted: true, blocked: false }
    ]);
    await action(7, original, 'mute', { mute: false, replyId });
    assert.equal((await detail(7, original)).replyCount, 2);
    await action(7, original, 'mute', { mute: true });
    await status(404, 7, 'forum?id=' + original);
    assert.equal((await detail(7, citation)).quote, null);
    const own = await publish(7, { ...writing, why: 'Are bells reliable?' });
    assert.equal((await detail(10, own)).why, 'Are bells reliable?');
    await action(7, original, 'mute', { mute: false });
    await action(7, original, 'block', { block: true });
    await status(404, 7, 'forum?id=' + original);
    await status(404, 10, 'forum?id=' + own);
    await status(404, 10, 'forum/preview', 'POST', quote(own));
    await status(404, 10, 'forum/' + own + '/reply', 'POST', { byline: 'Q', body: 'Try again.' });
    assert.equal((await detail(null, citation)).quote.why, writing.why);
    assert.equal((await call(7, 'forum/hidden')).people[0].blocked, true);
    await action(7, original, 'block', { block: false });
    assert.equal((await detail(7, citation)).quote.why, writing.why);
    assert.deepEqual((await call(7, 'forum/hidden')).people, []);
    noPrivate(await read(null, 'view=new'));
  });

  await t.test('reports are private, unique and actionable by configured editors only', async () => {
    const replyId = (await detail(7, original)).replies[0].id;
    const reason = 'PRIVATE_REPORT';
    await action(7, original, 'report', { reason, replyId });
    await action(7, original, 'report', { reason, replyId });
    await status(403, 7, 'forum/reports');
    await status(403, 7, 'forum/' + original + '/moderate', 'POST', { decision: 'remove', replyId });
    noPrivate(await detail(10, original));
    noPrivate(await read(null, 'view=new'));
    const { reports } = await call(11, 'forum/reports');
    assert.equal(reports.length, 1);
    assert.equal(reports[0].byline, 'Luz');
    assert.equal(reports[0].replyId, replyId);
    assert.equal(reports[0].reason, reason);
    assert.doesNotMatch(JSON.stringify(reports), /userId|sourceId/);
    await action(11, original, 'moderate', { decision: 'remove', replyId });
    assert.equal((await detail(null, original)).replyCount, 1);
    assert.equal((await detail(null, original)).replies[0].parentId, undefined);
    await action(7, original, 'report', { reason });
    await action(11, original, 'moderate', { decision: 'dismiss' });
    assert.deepEqual((await call(11, 'forum/reports')).reports, []);
    assert.equal((await detail(null, original)).why, writing.why);
    await status(404, 11, 'forum/' + original + '/moderate', 'POST', { decision: 'remove' });
    await action(7, original, 'report', { reason });
    await action(11, original, 'moderate', { decision: 'remove' });
    await status(404, null, 'public/forum?id=' + original);
    assert.equal((await detail(null, citation)).quote, null);
    assert.deepEqual((await call(11, 'forum/reports')).reports, []);
  });

  await t.test('legacy replies stay addressable, revocation removes referenced text from quotes', async () => {
    const legacy = posts[9];
    await ForumPost.collection.updateOne({ _id: new Types.ObjectId(legacy) }, {
      $unset: { voters: 1 }, $set: { replies: [{ userId: new Types.ObjectId(actors[4]), byline: 'Aya', body: 'Lost reply key', at: new Date() }] }
    });
    const thread = await detail(10, legacy);
    assert.equal(thread.votes, 0);
    assert.match(thread.replies[0].id, /^[a-f\d]{24}$/);
    const parentId = thread.replies[0].id;
    await action(7, legacy, 'reply', { parentId, byline: 'Neo', body: 'A reply to an older post' });
    assert.equal((await detail(null, legacy)).replies[1].parentId, parentId);
    const id = await publish(7, quote(legacy));
    assert.equal((await detail(null, id)).quote.passage, '100 units shipped');
    await action(6, legacy, 'mute', { mute: true });
    await call(9, 'editions/' + specs[9].sourceId + '/share', 'DELETE');
    assert.equal((await detail(null, id)).quote, null);
    assert.ok(!(await read(null, 'view=new&topic=Sound')).topics.includes('Trade'));
    const { people } = await call(6, 'forum/hidden');
    assert.equal(people[0].byline, 'Unavailable contributor');
    await action(6, legacy, 'mute', { mute: false });
    assert.deepEqual((await call(6, 'forum/hidden')).people, []);
  });

  await t.test('Top credits distinct participants, ignores repeated and self replies, and decays with age', async () => {
    const topic = 'Journeys';
    const first = await publish(4, { ...writing, topic, why: 'Rail or bus?' });
    const next = await publish(3, { ...writing, topic, why: 'Boat or plane?' });
    const ranked = async () => ids(await list(null, 'top&topic=' + topic));
    assert.deepEqual(await ranked(), [next, first]);
    const reply = (who, id) => action(who, id, 'reply', { byline: 'Guest', body: 'Something to consider.' });
    await reply(4, first);
    assert.deepEqual(await ranked(), [next, first]);
    await reply(8, first);
    await reply(8, first);
    await reply(8, first);
    assert.deepEqual(await ranked(), [first, next]);
    await reply(2, next);
    assert.deepEqual(await ranked(), [next, first]);
    await reply(9, first);
    assert.deepEqual(await ranked(), [first, next]);
    await ForumPost.collection.updateOne({ _id: new Types.ObjectId(first) }, { $set: { createdAt: new Date(0) } });
    assert.deepEqual(await ranked(), [next, first]);
  });

  await t.test('chronological paging does not skip posts tied on timestamp or repeat an entry', async () => {
    const createdAt = new Date();
    await ForumPost.insertMany(Array.from({ length: 44 }, (_, i) => ({
      ...writing, userId: actors[10], sourceId: new Types.ObjectId(), published: true,
      topic: 'Ties', why: 'Entry ' + i, createdAt
    })));
    await action(1, (await list(null, 'new&topic=Ties'))[0].id, 'follow', { follow: true });
    for (const [who, view] of [[null, 'new'], [10, 'mine'], [1, 'following']]) {
      const query = 'view=' + view + '&topic=Ties';
      const first = await read(who, query);
      const second = await read(who, query + '&cursor=' + first.nextCursor);
      assert.equal(first.posts.length, 40);
      assert.equal(second.posts.length, 4);
      assert.equal(new Set(ids(first.posts.concat(second.posts))).size, 44);
      assert.equal(second.nextCursor, null);
    }
    await status(400, 1, 'forum?view=new&cursor=bad');
  });

  await t.test('account closure removes votes, public replies, reports and private subscriptions', async () => {
    const { takeSharesDown } = require('../services/accountShares');
    const post = posts[0];
    const before = await detail(null, post);
    await action(8, post, 'vote', { vote: true });
    await action(8, post, 'report', { reason: 'PRIVATE_REPORT' });
    await action(8, post, 'reply', { byline: 'Mine', body: 'Closing account' });
    await action(8, post, 'bookmark', { save: true });
    await takeSharesDown({ models, userId: actors[8] });
    const thread = await detail(null, post);
    assert.equal(thread.votes, 0);
    assert.deepEqual(thread.replies, before.replies);
    assert.deepEqual((await call(11, 'forum/reports')).reports, []);
    assert.equal(await ForumReader.countDocuments({ userId: actors[8] }), 0);
  });
});
