const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { buildLibraryRelevanceRouter } = require('../routes/libraryRelevanceRoutes');
const { buildFolderService } = require('./folderService');

test('Library navigation keeps the room’s folders, unfiled count and ranked feeds without loading piles', async () => {
  const memory = await MongoMemoryServer.create();
  let server;
  try {
    await mongoose.connect(memory.getUri(), { monitorCommands: true });
    const { Article, Folder, NotebookEntry } = require('../models');
    const userId = new mongoose.Types.ObjectId();
    const other = new mongoose.Types.ObjectId();
    const [news, work] = await Folder.create([
      { userId, name: 'Newsletters', asFeed: true },
      { userId, name: 'Costco' },
      { userId: other, name: 'Foreign', asFeed: true }
    ]);
    const day = n => new Date(Date.UTC(2026, 7, n));
    const insert = rows => Article.collection.insertMany(rows.map(row => ({
      userId, url: `https://example.org/${row.title}`, createdAt: day(1), placement: 'stream', ...row
    })));
    await insert([
      { title: 'Costco 10-K', folder: work._id },
      { title: 'Weekly letter', folder: news._id, updatedAt: day(20) },
      { title: 'A paused article', placement: 'setAside' },
      { title: 'Parked letter', folder: news._id, placement: 'later', updatedAt: day(31) }
    ]);

    const app = express();
    app.use(buildLibraryRelevanceRouter({
      authenticateToken: (req, _res, next) => { req.user = { id: String(userId) }; next(); },
      ...buildFolderService({ Article, Folder, mongoose }),
      Article, Folder, NotebookEntry
    }));
    server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const get = async path => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/library/${path}`);
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.room, 'library');
      assert.ok(body.generatedAt);
      return body.shelves;
    };
    const room = await get('room');
    assert.equal(room.counts.articles, 1, 'Imbox count excludes feed-home');
    assert.equal(room.counts.laterArticles, 1);
    assert.equal(room.counts.setAsideArticles, 1);
    assert.equal(room.counts.laterArticles, room.piles.later.length);
    assert.equal(room.counts.setAsideArticles, room.piles.setAside.length);
    assert.deepEqual(room.feedTopics, [{ id: String(news._id), name: 'Newsletters', arrivedAt: day(20).toISOString() }]);
    assert.deepEqual(await get('shelves'), room);

    const second = await Folder.create({ userId, name: 'Letters', asFeed: true, parentFolderId: work._id });
    await insert([
      { title: 'Newer', folder: second._id, createdAt: day(25) },
      { title: 'Hidden', folder: news._id, hiddenFromHome: true, updatedAt: day(29) },
      { title: 'Foreign letter', userId: other, folder: news._id, updatedAt: day(30) },
      { title: 'Unfiled', folder: null },
      { title: 'Missing folder' },
      { title: 'Waiting', placement: 'later' },
      { title: 'Archived', archived: true },
      { title: 'Debug', debugOnly: true },
      { title: 'Foreign unfiled', userId: other }
    ]);
    const readNavigation = async expectedReads => {
      let reads = 0;
      const record = ({ commandName }) => {
        if (['find', 'count', 'aggregate', 'getMore'].includes(commandName)) reads += 1;
      };
      const client = mongoose.connection.getClient();
      client.on('commandStarted', record);
      const navigation = await get('shelves?projection=navigation');
      client.off('commandStarted', record);
      assert.equal(reads, expectedReads, 'folders, folder totals, unfiled count and optional feed arrivals');
      return navigation;
    };
    const nav = await readNavigation(4);
    const full = await get('shelves');
    assert.deepEqual(nav, { folders: full.folders, counts: { unfiledArticles: 2 }, feedTopics: full.feedTopics });
    assert.deepEqual(nav.folders.map(f => [f.name, f.articleCount]), [['Costco', 1], ['Letters', 1], ['Newsletters', 3]]);
    assert.equal(nav.folders[1].parentFolderId, String(work._id));
    assert.deepEqual(nav.feedTopics.map(topic => topic.name), ['Letters', 'Newsletters']);
    const expanded = await get('shelves?projection=navigation&showSuppressed=1');
    assert.deepEqual(expanded.counts, { unfiledArticles: 4 });
    assert.deepEqual(expanded.feedTopics.map(topic => topic.name), ['Newsletters', 'Letters']);
    assert.equal(expanded.feedTopics[0].arrivedAt, day(29).toISOString());

    await Folder.updateMany({ userId }, { $set: { asFeed: false } });
    const withoutFeeds = await readNavigation(3);
    assert.deepEqual(withoutFeeds.feedTopics, []);
    assert.deepEqual(withoutFeeds.counts, nav.counts);
  } finally {
    server?.close();
    await mongoose.disconnect();
    await memory.stop();
  }
});
