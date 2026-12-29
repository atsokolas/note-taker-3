const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { buildReadingRoomRouter } = require('../readingRoomRoutes');
const { requireHumanReader } = require('../../services/agentTokenService');

test('real Mongo: preview Up next without advancing the reader or a writer', async t => {
  const mongo = await MongoMemoryServer.create();
  let server;
  try {
    await mongoose.connect(mongo.getUri(), { monitorCommands: true });
    const { Article, ArticleReadingState, User, Writer, Folder } = require('../../models');
    const userId = new mongoose.Types.ObjectId();
    const auth = (req, res, next) => {
      req.user = { id: String(userId) };
      if (req.headers.authorization) req.agentToken = { scopes: ['read'] };
      next();
    };
    const app = express();
    app.use(buildReadingRoomRouter({ auth, humanOnly: requireHumanReader, mongoose, Article, ArticleReadingState, User, Writer, Folder }));
    server = await new Promise(resolve => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    const url = `http://127.0.0.1:${server.address().port}/api/library/reading/next`;
    const preview = async () => {
      const response = await fetch(url);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      return response.json();
    };

    await t.test('agent tokens cannot read the web preview', async () => {
      assert.equal((await fetch(url, { headers: { Authorization: 'Bearer test' } })).status, 403);
    });

    await User.create({ _id: userId, username: 'owner', password: 'test' });
    await Article.create({ userId: new mongoose.Types.ObjectId(), title: 'Private', url: 'https://other.test', placement: 'later' });
    await t.test('an empty queue stays empty even when another reader has saved a piece', async () => {
      assert.deepEqual(await preview(), { next: [], upNext: { version: 0 } });
    });

    const visitedAt = new Date('2026-01-01');
    const [first, second, book, recent, older] = await Article.create([
      { userId, title: 'First', url: 'https://writer.test/1' },
      { userId, title: 'Second', url: 'https://writer.test/2', author: 'Author', content: 'Text '.repeat(1104),
        placement: 'later', placementAt: new Date('2026-01-04'), placementReason: 'Private directions' },
      { userId, title: 'Volume', url: 'import://kindle/123', placement: 'later' },
      { userId, title: 'Recent', url: 'https://example.test/new', placement: 'later', placementAt: new Date('2026-01-03') },
      { userId, title: 'Older', url: 'https://example.test/old', placement: 'setAside', placementAt: new Date('2026-01-02') },
      { userId, title: 'Hidden', url: 'https://example.test/hidden', placement: 'later', hiddenFromHome: true }
    ]);
    const writer = await Writer.create({ userId, name: 'Writer', site: 'writer.test', foundIn: 'index',
      pieces: [first, second].map(({ _id, title, url }) => ({ articleId: _id, title, url })) });
    await ArticleReadingState.create([first, second].map(({ _id }, index) => ({
      userId, articleId: _id, anchor: { text: 'Original place', startOffsetApprox: 10 }, ratio: index ? 0.5 : 0.95, visitedAt
    })));
    await User.updateOne({ _id: userId }, { $set: {
      readingOrder: [writer._id, book._id], upNext: { version: 8, pins: [book._id], previous: { agent: 'Private editor' } }
    } });

    await t.test('preserves saved order and routing fields, omitting private context', async () => {
      const data = await preview();
      assert.deepEqual(data.upNext, { version: 8 });
      assert.deepEqual(data.next.map(item => item.id), [writer, book, older, recent].map(row => String(row._id)));
      const [essay, volume, article] = data.next;
      assert.deepEqual(essay.writer, { _id: String(writer._id), name: 'Writer',
        current: { articleId: String(second._id) } });
      assert.equal(essay.title, 'Second');
      assert.equal(essay.by, 'Author');
      assert.equal(essay.minutes, 4);
      assert.equal(essay.ratio, 0.5);
      assert.equal(essay.left, 2);
      assert.equal(volume.book, true);
      assert.equal(article.by, 'example.test');
      assert.equal(article.minutes, null);
      assert.doesNotMatch(JSON.stringify(data), /Private|Original place|writer\.test|Text /);
    });

    await t.test('even a 95% reading place never triggers a write on preview', async () => {
      const writes = [];
      const observe = ({ commandName }) => {
        if (['update', 'insert', 'delete', 'bulkWrite', 'findAndModify'].includes(commandName)) writes.push(commandName);
      };
      const client = mongoose.connection.getClient();
      client.on('commandStarted', observe);
      try {
        await preview();
      } finally {
        client.off('commandStarted', observe);
      }
      assert.deepEqual(writes, []);
      const stored = await Writer.findOne({ userId }).lean();
      assert.equal(stored.ribbon, 0);
      assert.equal(stored.pieces[0].readAt, null);
      const account = await User.findById(userId).lean();
      assert.deepEqual(account.upNext.pins.map(String), [String(book._id)]);
      assert.deepEqual(account.readingOrder.map(String), [String(writer._id), String(book._id)]);
      const essay = await Article.findById(second._id).lean();
      assert.equal(essay.placementReason, 'Private directions');
      assert.equal(essay.placement, 'later');
      assert.equal(essay.placementAt.toISOString(), '2026-01-04T00:00:00.000Z');
    });
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
    await mongo.stop();
  }
});
