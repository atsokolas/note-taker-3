const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

test('real Mongo: the ribbon stays on a piece until you finish it or choose another', async () => {
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ launchTimeout: 60000 }] });
  try {
    await mongoose.connect(mongo.getUri());
    const { Article, ArticleReadingState, Writer } = require('../../models');
    await Promise.all([Article.createCollection(), ArticleReadingState.createCollection(), Writer.createCollection()]);
    const userId = new mongoose.Types.ObjectId();
    const saved = [];
    const saveLink = async ({ userId: owner, url, title }) => {
      saved.push(url);
      return { article: await Article.create({ userId: owner, url, title, content: 'word '.repeat(2000) }) };
    };
    const router = express.Router();
    require('./writerRoutes')(router, {
      Article, ArticleReadingState, Writer, saveLink,
      authenticateToken: (req, _res, next) => { req.user = { id: String(userId) }; next(); },
      toTrimmedString: value => String(value || '').trim()
    });
    const app = express().use(express.json()).use(router);
    const server = app.listen(0);
    const base = `http://127.0.0.1:${server.address().port}`;
    const call = async (method, path, body) => {
      const response = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
      return { status: response.status, body: response.status === 204 ? null : await response.json() };
    };
    try {
      const writer = await Writer.create({
        userId, site: 'paulgraham.com', name: 'Paul Graham', foundIn: 'index',
        pieces: ['avg', 'popular', 'nerds', 'spam'].map(slug => ({ url: `https://paulgraham.com/${slug}.html`, title: slug }))
      });
      const at = `/api/writers/${writer._id}`;

      // Days pass: nothing moves.
      let { body } = await call('GET', '/api/writers');
      assert.equal(body.writers[0].current.title, 'avg');

      // Opening saves the piece to the Library once, and you stop halfway.
      ({ body } = await call('POST', `${at}/pieces/0/open`));
      const first = body.articleId;
      await ArticleReadingState.create({ userId, articleId: first, anchor: { text: 'x', startOffsetApprox: 1 }, ratio: 0.5, visitedAt: new Date() });
      ({ body } = await call('GET', at));
      assert.equal(body.writer.current.index, 0);
      assert.equal(body.writer.current.stopped, 'halfway through');
      assert.ok(body.writer.current.minutes > 0);

      // Read to the end: the ribbon moves on, by itself, once.
      await ArticleReadingState.updateOne({ articleId: first }, { ratio: 0.93 });
      ({ body } = await call('GET', at));
      assert.equal(body.writer.read, 1);
      assert.equal(body.writer.current.title, 'popular');

      // Choosing a later piece puts the ribbon there; rereading an old one does not.
      ({ body } = await call('POST', `${at}/pieces/2/open`));
      ({ body } = await call('POST', `${at}/pieces/0/open`));
      assert.equal(body.articleId, first);
      assert.equal(saved.length, 2, 'a piece already in the Library is not fetched again');
      ({ body } = await call('GET', at));
      assert.equal(body.writer.current.title, 'nerds');

      // Read by say-so moves on to the next unread, back to the one skipped.
      ({ body } = await call('PUT', `${at}/pieces/2/read`, {}));
      assert.equal(body.writer.current.title, 'spam');
      ({ body } = await call('PUT', `${at}/pieces/3/read`, {}));
      assert.equal(body.writer.current.title, 'popular');

      ({ body } = await call('PUT', at, { newestFirst: true }));
      assert.equal(body.writer.newestFirst, true);

      const other = await call('GET', `/api/writers/${new mongoose.Types.ObjectId()}`);
      assert.equal(other.status, 404);
      assert.equal((await call('DELETE', at)).status, 204);
      assert.equal(await Article.countDocuments({ userId }), 2, 'what you read stays in the Library');
    } finally {
      server.close();
    }
  } finally {
    await mongoose.disconnect();
    await mongo.stop();
  }
});
