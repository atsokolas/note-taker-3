const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { readingMinutes, waitingTonight } = require('../nightstand');
const { buildLibraryCollectionRouter } = require('../../routes/libraryCollectionRoutes');

const words = (count) => 'words '.repeat(count);

const serveCollection = async (userId) => {
  const { Article, ArticleReadingState } = require('../../models');
  const app = express();
  app.use(buildLibraryCollectionRouter({
    auth: (req, _res, next) => { req.user = { id: String(userId) }; next(); },
    humanOnly: (_req, _res, next) => next(),
    mongoose,
    Article,
    ArticleReadingState
  }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const get = async (query) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/library/collection?${query}`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.json();
  };
  return { get, close: () => server.close() };
};

test('real Mongo: the nightstand is sized in minutes, and tonight is the longest-waiting short piece', async () => {
  const memory = await MongoMemoryServer.create();
  let server;
  try {
    await mongoose.connect(memory.getUri());
    const { Article } = require('../../models');
    const userId = new mongoose.Types.ObjectId();
    const day = (n) => new Date(Date.UTC(2026, 9, n));

    // Nothing waiting is silence.
    assert.equal(await waitingTonight({ Article, userId }), null);

    await Article.create([
      { userId, title: 'The Long Read on Chips', url: 'https://x.example/long', content: words(45 * 230), placement: 'later', placementAt: day(1) },
      { userId, title: 'The Shape of Attention', url: 'https://x.example/short', content: words(9 * 230), placement: 'later', placementAt: day(3), placementReason: 'Sam sent this' },
      { userId, title: 'A Newer Short One', url: 'https://x.example/newer', content: words(4 * 230), placement: 'later', placementAt: day(9) },
      { userId, title: 'Already Read', url: 'https://x.example/read', content: words(2 * 230), placement: 'stream' },
      { userId, title: 'Docs Claude Read', url: 'https://x.example/docs', content: words(230), placement: 'stream', pencil: { agent: 'Claude Code' } }
    ]);

    assert.equal(readingMinutes(0), 1, 'a piece is never zero minutes');
    assert.deepEqual(
      await waitingTonight({ Article, userId: String(userId) }),
      { articleId: String((await Article.findOne({ url: 'https://x.example/short' }))._id), title: 'The Shape of Attention', reason: 'Sam sent this', minutes: 9 }
    );

    server = await serveCollection(userId);
    const { get } = server;

    // Rows carry minutes and why, without the text being sent.
    const { items } = await get('scope=later&sort=oldest');
    assert.deepEqual(items.map(row => [row.title, row.minutes]), [
      ['The Long Read on Chips', 45],
      ['The Shape of Attention', 9],
      ['A Newer Short One', 4]
    ]);
    assert.equal(items[1].readingPlacement, 'later');
    assert.equal(items[1].book, false);
    assert.equal(items[1].placementReason, 'Sam sent this');
    assert.equal(new Date(items[0].placementAt).toISOString(), day(1).toISOString());
    assert.equal(items[0].content, undefined);
    // Agent reading appears in the library as well as its attribution shelf.
    assert.deepEqual((await get('scope=all')).items.map(row => row.title).sort(), ['A Newer Short One', 'Already Read', 'Docs Claude Read', 'The Long Read on Chips', 'The Shape of Attention']);
    assert.deepEqual((await get('scope=pencil')).items.map(row => [row.title, row.pencil.agent]), [['Docs Claude Read', 'Claude Code']]);
    // Search loads the text to match it and still sizes the row.
    const found = await get('scope=later&query=word');
    assert.equal(found.items.length, 3);
    assert.ok(found.items.every(row => row.minutes >= 4));

    const privateBody = '<script>secret</script><p>First &amp; visible <em>passage</em> here.</p>' + words(2000) + '<p>Some deep <strong>needle</strong> here.</p>';
    const source = await Article.create({ userId, title: 'Visible', url: 'https://x.example/visible', content: privateBody });
    await Article.create([
      { userId, title: 'Hidden', url: 'https://x.example/hidden', content: privateBody, archived: true },
      { userId: new mongoose.Types.ObjectId(), title: 'Other', url: 'https://x.example/other', content: privateBody }
    ]);
    const all = (await get('scope=all')).items;
    assert.equal(all.find(row => row.title === 'Visible').opening, 'First & visible passage here.');
    assert.ok(all.every(row => row.opening.length <= 280 && !row.content));
    const matches = (await get('query=deep%20needle')).items;
    assert.deepEqual(matches.map(row => row.title), ['Visible']);
    assert.match(matches[0].match.text, /deep needle/);
    assert.equal(matches[0].match.query, 'deep needle');
    assert.deepEqual((await get('query=deep%20needle&showSuppressed=1')).items.map(row => row.title).sort(), ['Hidden', 'Visible']);
    assert.equal((await Article.findById(source._id)).lastOpenedAt, null);
  } finally {
    server?.close();
    await mongoose.disconnect();
    await memory.stop();
  }
});

test('real Mongo: For now is the fortnight you saved, read or marked in, and Underneath is everything else', async () => {
  const memory = await MongoMemoryServer.create();
  let server;
  try {
    await mongoose.connect(memory.getUri());
    const { Article, ArticleReadingState } = require('../../models');
    const userId = new mongoose.Types.ObjectId();
    const ago = days => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const [saved, read, marked, sank] = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
    await Article.collection.insertMany([
      { _id: saved, userId, title: 'Saved this week', url: 'https://x.example/saved', placement: 'stream', pencil: null, createdAt: ago(2), highlights: [] },
      { _id: read, userId, title: 'Read again Monday', url: 'https://x.example/read', placement: 'stream', pencil: null, createdAt: ago(90), highlights: [] },
      { _id: marked, userId, title: 'Marked yesterday', url: 'https://x.example/marked', placement: 'stream', pencil: null, createdAt: ago(200), highlights: [{ _id: new mongoose.Types.ObjectId(), text: 'A line.', createdAt: ago(1) }] },
      { _id: sank, userId, title: 'Sank long ago', url: 'https://x.example/sank', placement: 'stream', pencil: null, createdAt: ago(300), highlights: [{ _id: new mongoose.Types.ObjectId(), text: 'Old line.', createdAt: ago(299) }] }
    ]);
    await ArticleReadingState.create({ userId, articleId: read, anchor: { text: 'Where you stopped.', startOffsetApprox: 0 }, ratio: 0.4, visitedAt: ago(3) });

    server = await serveCollection(userId);
    const titles = async scope => (await server.get(`scope=${scope}`)).items.map(row => row.title).sort();
    assert.deepEqual(await titles('for-now'), ['Marked yesterday', 'Read again Monday', 'Saved this week']);
    assert.deepEqual(await titles('underneath'), ['Sank long ago']);
  } finally {
    server?.close();
    await mongoose.disconnect();
    await memory.stop();
  }
});

test('real Mongo: browsing reads one page in one trip and joins only the reader’s own folder and place', async () => {
  const memory = await MongoMemoryServer.create();
  let server;
  try {
    await mongoose.connect(memory.getUri(), { monitorCommands: true });
    const { Article, ArticleReadingState, Folder } = require('../../models');
    const userId = new mongoose.Types.ObjectId();
    const other = new mongoose.Types.ObjectId();
    const [mine, theirs] = await Folder.create([
      { userId, name: 'Essays', asFeed: true },
      { userId: other, name: 'Private' }
    ]);
    const createdAt = new Date('2026-10-01T00:00:00Z');
    const rows = [
      { title: 'A', folder: theirs._id, highlights: [{ text: 'A line.' }] },
      { title: 'B', folder: mine._id },
      { title: 'Archived', archived: true },
      { title: 'Hidden', hiddenFromHome: true },
      { title: 'Debug', debugOnly: true },
      { title: 'Agent', content: 'Agent unique passage', pencil: { agent: 'Reader' }, folder: mine._id, evergreen: true, createdAt: new Date('2026-09-01T00:00:00Z') },
      { title: 'Foreign', userId: other }
    ].map((row, i) => ({
      _id: new mongoose.Types.ObjectId(), userId, createdAt, url: `https://x.example/${i}`,
      content: '<p>A shared <em>phrase</em> across tags.</p>', ...row
    }));
    await Article.collection.insertMany(rows);
    const place = { anchor: { text: 'A shared phrase', startOffsetApprox: 0 }, ratio: 0.25, visitedAt: createdAt };
    await ArticleReadingState.create([
      { userId: other, articleId: rows[0]._id, ...place },
      { userId: other, articleId: rows[1]._id, ...place, ratio: 0.75 },
      { userId, articleId: rows[1]._id, ...place }
    ]);
    server = await serveCollection(userId);
    const { get } = server;
    const commands = [];
    const record = ({ commandName }) => commands.push(commandName);
    const client = mongoose.connection.getClient();
    client.on('commandStarted', record);
    const first = await get('limit=1&includeTotal=0');
    client.off('commandStarted', record);
    assert.deepEqual(commands.filter(name => ['find', 'count', 'aggregate', 'getMore'].includes(name)), ['aggregate']);
    assert.equal(first.total, null);
    assert.equal(first.nextOffset, 1);
    assert.deepEqual(first.items.map(row => row.title), ['B']);
    const [item] = first.items;
    assert.deepEqual(item.folder, { _id: String(mine._id), name: 'Essays', asFeed: true });
    assert.deepEqual(item.readingState, {
      anchor: { ...place.anchor, prefix: '', suffix: '' }, ratio: place.ratio, visitedAt: createdAt.toISOString()
    });
    assert.deepEqual(item.trace, { kind: 'continue', text: place.anchor.text });
    assert.equal(item.opening, 'A shared phrase across tags.');
    assert.equal(item.content, undefined);

    const last = await get(`limit=1&includeTotal=0&offset=${first.nextOffset}`);
    assert.equal(last.nextOffset, 2);
    assert.deepEqual(last.items.map(row => row.title), ['A']);
    assert.equal(last.items[0].folder, null);
    assert.equal(last.items[0].readingState, null);
    const browse = await get('includeTotal=0&includeMinutes=0');
    assert.deepEqual(browse.items.map(row => [row.title, row.hasHighlights]), [['B', false], ['A', true], ['Agent', false]]);
    assert.ok(browse.items.every(row => !('minutes' in row) && !('highlights' in row)));
    assert.equal(item.minutes, 1);
    const { minutes, ...withoutMinutes } = item;
    assert.deepEqual(browse.items[0], withoutMinutes);
    const exact = await get('limit=1');
    assert.equal(exact.total, 3);
    assert.equal(exact.nextOffset, 1);
    assert.deepEqual(exact.items, first.items);
    assert.equal((await get('showSuppressed=1&includeTotal=0')).items.length, 6);
    const search = await get('query=shared%20phrase&includeTotal=0&limit=1&sort=oldest');
    assert.equal(search.total, 2);
    assert.equal(search.nextOffset, 1);
    assert.equal(search.items[0].match.kind, 'body');
    assert.equal(search.items[0].folder, null);
    assert.equal(search.items[0].readingState, null);
    const next = await get('query=shared%20phrase&includeTotal=0&limit=1&sort=oldest&offset=1');
    assert.equal(next.nextOffset, null);
    assert.deepEqual(next.items[0].readingState, item.readingState);
    assert.deepEqual(next.items[0].folder, item.folder);
    for (const scope of ['all', 'kept', `folder&folderId=${mine._id}`, 'pencil']) {
      const agent = (await get(`scope=${scope}`)).items.find(row => row.title === 'Agent');
      assert.equal(agent.pencil.agent, 'Reader', `attribution preserved in ${scope}`);
    }
    assert.equal((await get('scope=kept&query=unique%20passage')).items[0].title, 'Agent');
  } finally {
    server?.close();
    await mongoose.disconnect();
    await memory.stop();
  }
});
