const assert = require('node:assert/strict');
const { test } = require('node:test');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { buildWikiRouter } = require('../wikiRoutes');
const { WikiPage, WikiRevision, WikiSourceEvent, WikiMaintenanceRun } = require('../../models/wiki');
const { packSnapshots } = require('../../services/wikiRevisionSnapshotPayload');

const id = () => new mongoose.Types.ObjectId();
const day = n => new Date(Date.UTC(2026, 9, n));
const heading = text => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text }] });
const para = text => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...content) => ({ type: 'doc', content });

test('Wiki changes keep per-page limits, compressed snapshots and owned attribution in a bounded set of reads', async () => {
  const memory = await MongoMemoryServer.create();
  let server;
  try {
    await mongoose.connect(memory.getUri(), { monitorCommands: true });
    const userId = id(), other = id(), event = id(), run = id(), privateEvent = id();
    const pages = Array.from({ length: 13 }, (_, i) => ({
      _id: id(), userId, title: 'Page ' + i, slug: 'page-' + i, updatedAt: day(31 - i)
    }));
    Object.assign(pages[0], {
      title: 'Costco', body: doc(para('Members.'), heading('Renewal rates'), para('Above 90%.')),
      sourceRefs: [{ title: 'Ben Carlson', objectId: 'a2' }]
    });
    await WikiPage.collection.insertMany([
      ...pages.slice(0, 12), { ...pages[12], _id: id(), slug: 'archived', status: 'archived', updatedAt: day(32) },
      { ...pages[12], _id: id(), userId: other, updatedAt: day(32) }
    ]);
    await WikiSourceEvent.collection.insertMany([
      { _id: event, userId, title: 'Ben Carlson', createdAt: day(10) },
      { _id: privateEvent, userId: other, title: 'Private' }
    ]);
    await WikiMaintenanceRun.collection.insertOne({ _id: run, userId, sourceEventId: event });
    const revision = (index, n, fields = {}) => ({
      _id: id(), userId, pageId: pages[index]._id, createdAt: day(n), reason: 'user_edit', actorType: 'user', ...fields
    });
    const oldest = packSnapshots(revision(0, 2, {
      promotionStatus: 'preserved', before: { body: doc(para('Members.')), sourceRefs: [], notes: 'x'.repeat(150000) }
    })).packed;
    const newest = revision(0, 10, { reason: 'source_event', actorType: 'agent', sourceEventId: event });
    await WikiRevision.collection.insertMany([
      oldest, revision(0, 5), newest,
      revision(0, 11, { promotionStatus: 'candidate' }), revision(0, 12, { userId: other }),
      revision(1, 11, { snapshotUnchanged: true }), revision(2, 1)
    ]);

    const app = express().use(buildWikiRouter({
      authenticateToken: (req, _res, next) => { req.user = { id: String(userId) }; next(); },
      WikiPage, WikiRevision, WikiSourceEvent, WikiMaintenanceRun
    }));
    server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const read = async () => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/wiki/changes?since=${day(1).toISOString()}`);
      assert.equal(response.status, 200);
      return response.json();
    };
    const first = await read();
    assert.equal(first.pageCount, 12);
    assert.deepEqual(first.changes, [{
      pageId: String(pages[0]._id), title: 'Costco', by: 'partner', at: day(10).toISOString(),
      sentence: 'Added a section on Renewal rates, citing Ben Carlson.',
      changeSource: { title: 'Ben Carlson', at: day(10).toISOString() }
    }]);

    // The 13th page and a change below 20 newer passes stay out of the window.
    await WikiPage.collection.insertOne(pages[12]);
    await WikiRevision.collection.insertMany([
      revision(1, 2),
      ...Array.from({ length: 20 }, (_, i) => revision(1, i + 3, { snapshotUnchanged: true })),
      ...pages.slice(2).map((_, i) => revision(i + 2, 6, i ? { maintenanceRunId: run } : { sourceEventId: privateEvent }))
    ]);
    const reads = [];
    mongoose.connection.getClient().on('commandStarted', ({ commandName, command }) => {
      if (['aggregate', 'find', 'getMore'].includes(commandName)) reads.push(command);
    });
    const second = await read();
    assert.equal(second.pageCount, 13);
    assert.deepEqual(second.changes.map(row => row.pageId), [pages[0], ...pages.slice(2, 12)].map(page => String(page._id)));
    assert.deepEqual(second.changes[0], first.changes[0]);
    assert.equal(second.changes[1].changeSource, null);
    assert.equal(second.changes[1].by, 'you');
    assert.equal(second.changes[1].sentence, 'You edited the page.');
    assert.ok(second.changes.slice(2).every(row => row.changeSource.title === 'Ben Carlson'));
    assert.equal(reads.length, 5, 'count, pages with revision metadata, snapshots, runs and events');
    const snapshots = reads.find(command => command.find === WikiRevision.collection.name);
    assert.equal(new Set(snapshots.filter._id.$in.map(String)).size, 12, 'only the first and last qualifying revisions');
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
    await memory.stop();
  }
});
