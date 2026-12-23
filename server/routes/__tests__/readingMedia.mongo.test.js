const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { restoreArticleMedia } = require('../../services/restoreArticleMedia');

test('media recovery changes only the private overlay and refuses unsafe revisions', async t => {
  const mongo = await MongoMemoryServer.create();
  t.after(async () => { await mongoose.disconnect(); await mongo.stop(); });
  await mongoose.connect(mongo.getUri());
  const { Article, ArticleReadingState } = require('../../models');
  const userId = new mongoose.Types.ObjectId();
  const content = '<p>Before the figure</p><p>After the figure</p>';
  const html = '<p>Before the figure</p><img src="https://example.org/chart.jpg"><p>After the figure</p>';
  const highlights = [{ text: 'After the figure', note: 'Keep my note', color: 'yellow' }];
  const save = (url, fields) => Article.create({ userId, title: 'Reading', url, content, ...fields });
  const bookmark = articleId => ArticleReadingState.create({
    userId, articleId, anchor: { text: 'After the figure', startOffsetApprox: 17 }, ratio: .61, visitedAt: new Date()
  });
  const read = async () => ({ ok: true, html, title: 'Recovered post' });
  const restore = (articleId, options) => restoreArticleMedia({ Article, ArticleReadingState, userId, articleId, read, ...options });
  const { _id } = await save('https://example.org/reader', { highlights, placement: 'reading' });
  await bookmark(_id);
  const original = await Article.collection.findOne({ _id });
  const progress = await ArticleReadingState.collection.findOne({ articleId: _id });
  assert.equal((await restore(_id, { userId: new mongoose.Types.ObjectId() })).status, 404);
  const result = await restore(_id);
  assert.equal(result.readerMedia.items.length, 1);
  assert.deepEqual(await Article.collection.findOne({ _id }), { ...original, readerMedia: result.readerMedia });
  assert.deepEqual(await ArticleReadingState.collection.findOne({ articleId: _id }), progress);
  assert.equal((await Article.findById(_id).lean()).readerMedia, undefined);
  assert.deepEqual((await Article.findById(_id).select('content +readerMedia').lean()).readerMedia, result.readerMedia);
  assert.deepEqual(await restore(_id, { read: () => assert.fail('fetched twice') }), result);

  const revised = await save('https://example.org/changed');
  assert.equal((await restore(revised.id, { read: async () => {
    await Article.updateOne({ _id: revised._id }, { content: 'Replaced' });
    return read();
  } })).status, 409);
  assert.equal((await restore(revised.id)).status, 409);
  assert.equal((await Article.collection.findOne({ _id: revised._id })).readerMedia, undefined);

  for (const kind of ['marked', 'visited', 'unmarked']) {
    const shell = await save('https://x.com/reader/status/' + kind.length, {
      content: 'JavaScript is not available.', highlights: kind === 'marked' ? highlights : []
    });
    if (kind === 'visited') await bookmark(shell._id);
    const recovery = await restore(shell.id);
    if (kind === 'unmarked') assert.equal(recovery.readerMedia.article, html);
    else assert.equal(recovery.status, 409);
    assert.equal((await Article.findById(shell.id)).content, shell.content);
  }
});
