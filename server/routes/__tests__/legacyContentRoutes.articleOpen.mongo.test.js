const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { buildLegacyContentRouter } = require('../legacyContentRoutes');

test('the canonical open reads one owned projection, returns the current folder, and stamps only real visits', { timeout: 30000 }, async () => {
  const mongo = await MongoMemoryServer.create();
  let server;
  try {
    await mongoose.connect(mongo.getUri(), { monitorCommands: true });
    const { Article, Folder } = require('../../models');
    const owner = new mongoose.Types.ObjectId();
    const stranger = new mongoose.Types.ObjectId();
    const folder = await Folder.create({ userId: owner, name: 'Reader shelf', asFeed: true });
    const otherFolder = await Folder.create({ userId: stranger, name: 'Private foreign shelf', asFeed: true });
    const previous = new Date(Date.now() - 86400000);
    const media = { images: [] };
    const handoff = new mongoose.Types.ObjectId();
    const article = await Article.create({
      userId: owner, folder: folder._id, url: 'https://fixture.invalid/article', title: 'Essay',
      content: '### Essay\n\nIt **matters**.', readerMedia: media, readingHandoff: handoff,
      highlights: [{ text: 'It matters.', note: 'Private annotation from another endpoint.' }],
      lastOpenedAt: previous, visitStartedAt: previous
    });

    const app = express();
    app.use(buildLegacyContentRouter({
      authenticateToken: (req, _res, next) => { req.user = { id: req.get('x-user') }; next(); },
      mongoose, Article, Folder, Note: {}, normalizeChecklist: value => value,
      enqueueArticleEmbedding: () => {}, getFoldersWithCounts: async () => [], normalizeItemType: value => value
    }));
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const open = async (userId, id = article._id) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/articles/${id}`, {
        headers: { 'x-user': String(userId) }
      });
      return { status: response.status, body: await response.json() };
    };

    const reads = [];
    const client = mongoose.connection.getClient();
    const count = event => {
      if (['find', 'aggregate'].includes(event.commandName)) reads.push(event.commandName);
    };
    client.on('commandStarted', count);
    const stamped = new Promise(resolve => {
      const onStamp = event => {
        if (event.commandName === 'update') { client.off('commandSucceeded', onStamp); resolve(); }
      };
      client.on('commandSucceeded', onStamp);
    });
    const result = await open(owner);
    await stamped;
    client.off('commandStarted', count);
    assert.equal(result.status, 200);
    assert.deepEqual(reads, ['aggregate'], 'no serial populate query');
    assert.deepEqual(result.body.folder, { _id: String(folder._id), name: 'Reader shelf', asFeed: true });
    assert.equal(result.body.content, '<p>It <strong>matters</strong>.</p>\n');
    assert.equal(result.body.lastVisitAt, previous.toISOString());
    assert.equal(result.body.updatedAt, article.updatedAt.toISOString());
    assert.deepEqual(result.body.readerMedia, media);
    assert.equal(result.body.readingHandoff, String(handoff));
    for (const hidden of ['userId', 'highlights', 'lastOpenedAt', 'visitStartedAt', 'previousVisitAt']) {
      assert.ok(!Object.hasOwn(result.body, hidden), 'reader response must not expose ' + hidden);
    }
    const stored = await Article.findOne({ _id: article._id, userId: owner }).lean();
    assert.equal(stored.updatedAt.toISOString(), article.updatedAt.toISOString());
    assert.equal(stored.previousVisitAt.toISOString(), previous.toISOString());
    assert.ok(stored.lastOpenedAt > previous);

    // The source is fetched live, so renames, new media/metadata and removal
    // do not depend on a client preview's version or retention.
    await Folder.updateOne({ _id: folder._id, userId: owner }, { name: 'Renamed shelf' });
    const reloaded = await open(owner);
    assert.equal(reloaded.body.folder.name, 'Renamed shelf');
    assert.equal(reloaded.body.lastVisitAt, previous.toISOString());

    await Folder.deleteOne({ _id: folder._id, userId: owner });
    assert.equal((await open(owner)).body.folder, null);
    await Article.updateOne({ _id: article._id, userId: owner }, { folder: otherFolder._id });
    assert.equal((await open(owner)).body.folder, null, 'foreign folder metadata must not be exposed');
    await Article.updateOne({ _id: article._id, userId: owner }, { folder: null });
    assert.equal((await open(owner)).body.folder, null);
    await Article.updateOne({ _id: article._id, userId: owner }, { $unset: { folder: 1 } });
    assert.ok(!Object.hasOwn((await open(owner)).body, 'folder'), 'legacy absent folder should stay absent');

    assert.equal((await open(stranger)).status, 404);
    assert.equal((await open(owner, 'not-an-id')).status, 400);
    await Article.deleteOne({ _id: article._id, userId: owner });
    assert.equal((await open(owner)).status, 404, 'a removed source is never resurrected by prewarm');
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
    await mongo.stop();
  }
});
