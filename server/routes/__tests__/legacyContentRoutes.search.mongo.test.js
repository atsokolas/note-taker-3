const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { buildLegacyContentRouter } = require('../legacyContentRoutes');

test('article search filters, orders, pages, and matches authors', async () => {
  const mongo = await MongoMemoryServer.create();
  let server;
  try {
    await mongoose.connect(mongo.getUri());
    const { Article, User } = require('../../models');
    const userId = new mongoose.Types.ObjectId();
    const rows = await Article.create([
      { userId, title: 'First', url: 'https://example.com/1', author: 'Ada Lovelace', placement: 'later', placementAt: new Date('2026-01-01') },
      { userId, title: 'Second', url: 'https://example.com/2', placement: 'later', placementAt: new Date('2026-01-02') },
      { userId, title: 'Third', url: 'https://example.com/3', placement: 'later', placementAt: new Date('2026-01-03') },
      { userId, title: 'Aside', url: 'https://example.com/4', placement: 'setAside', placementAt: new Date('2026-01-04') }
    ]);
    await User.create({ _id: userId, username: 'search-owner', password: 'test', readingOrder: [rows[1]._id, rows[0]._id] });
    const app = express();
    app.use(buildLegacyContentRouter({ authenticateToken: (req, res, next) => { req.user = { id: String(userId) }; next(); }, mongoose, Article, Note: {}, Folder: {}, normalizeChecklist: x => x, normalizeItemType: x => x }));
    server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const get = async query => { const response = await fetch(`http://127.0.0.1:${server.address().port}/api/articles?${query}`); return { status: response.status, body: await response.json() }; };
    const later = await get('placement=later');
    assert.equal(later.status, 200);
    assert.deepEqual(later.body.map(row => row.title), ['Second', 'First', 'Third']);
    assert.ok(later.body.every(row => row.placement === 'later' && row.placementAt));
    assert.deepEqual((await get('placement=later&offset=1&limit=1')).body.map(row => row.title), ['First']);
    assert.deepEqual((await get('placement=setAside')).body.map(row => row.title), ['Aside']);
    assert.deepEqual((await get('query=lovelace')).body.map(row => row.title), ['First']);
    assert.equal((await get('placement=invalid')).status, 400);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
    await mongo.stop();
  }
});
