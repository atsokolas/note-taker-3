const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { buildReadingRoomRouter } = require('../readingRoomRoutes');
const { loadWorthSaying } = require('../../services/readingRoomService');

const listen = (app) => new Promise((resolve) => {
  const server = app.listen(0, '127.0.0.1', () => resolve(server));
});

test('real Mongo: the reading room reads only the owner\'s visible shelf, with folders and reading places', async () => {
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ launchTimeout: 60000 }] });
  let server;
  try {
    await mongoose.connect(mongo.getUri());
    const { Article, ArticleReadingState, Folder, User, Writer, Question } = require('../../models');
    const userId = new mongoose.Types.ObjectId();
    const stranger = new mongoose.Types.ObjectId();
    const body = `<p>${'A readable paragraph about moats and margins. '.repeat(40)}</p>`;
    const feed = await Folder.create({ userId, name: 'Stratechery', asFeed: true });
    const oldest = await Article.create({ userId, url: 'https://e.com/1', title: 'The oldest unread', content: body });
    await Article.collection.updateOne({ _id: oldest._id }, { $set: { createdAt: new Date(Date.now() - 60 * 86400000) } });
    const partway = await Article.create({ userId, url: 'https://e.com/2', title: 'Halfway through', content: body });
    await ArticleReadingState.create({ userId, articleId: partway._id, anchor: { text: 'moats', startOffsetApprox: 10 }, ratio: 0.5, visitedAt: new Date() });
    const arrival = await Article.create({ userId, url: 'https://e.com/3', title: 'Fresh from the feed', content: body, folder: feed._id });
    await Article.create({ userId, url: 'https://e.com/4', title: 'Hidden import', content: body, hiddenFromHome: true });
    await Article.create({ userId: stranger, url: 'https://e.com/5', title: 'Someone else', content: body });

    const app = express();
    app.use(express.json());
    const auth = (req, _res, next) => { req.user = { id: String(userId) }; next(); };
    app.use(buildReadingRoomRouter({ auth, humanOnly: (_req, _res, next) => next(), mongoose, Article, ArticleReadingState, User, Writer, Folder, Question }));
    server = await listen(app);
    const base = `http://127.0.0.1:${server.address().port}`;

    await User.create({ _id: userId, username: 'owner', password: 'test' });
    const url = base + '/api/library/reading';
    const read = async () => (await fetch(url)).json();
    const put = (path, data) => fetch(url + path, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    });
    const queries = [];
    mongoose.set('debug', (collection, operation, query) => {
      if (collection === 'folders' && operation === 'find') queries.push(query);
      if (collection === 'articles' && operation === 'aggregate') queries.push(...query.filter(stage => stage.$lookup));
    });
    const initial = await read();
    mongoose.set('debug', false);
    assert.equal(queries.length, 1);
    assert.equal(String(queries[0].userId), String(userId));
    assert.deepEqual(queries[0]._id.$in.map(String), [String(feed._id)]);
    assert.deepEqual(initial.reading.map(item => item.title), ['Halfway through']);
    assert.deepEqual(initial.saw.map(item => item.via), ['New from Stratechery']);
    assert.deepEqual(initial.next, []);
    assert.equal(initial.hasOrder, false);
    assert.equal(initial.invitation, null);
    const room = await (await fetch(`${base}/api/library/reading-room?tz=0`)).json();
    assert.equal(room.pick.articleId, String(oldest._id));
    assert.deepEqual(room.stillReading.map((row) => row.title), ['Halfway through']);
    assert.deepEqual(room.newFromSources, [{ articleId: String(arrival._id), title: 'Fresh from the feed', sourceName: 'Stratechery' }]);
    assert.equal(room.weather, null);
    assert.deepEqual(room.worthSaying, []);

    // Newer rows must not win when the source has been put away, finished,
    // suppressed, deleted, or belongs to somebody else.
    const excluded = await Article.create([
      { userId, title: 'Set aside', placement: 'setAside' },
      { userId, title: 'Hidden', hiddenFromHome: true },
      { userId, title: 'Finished', finishedOn: '2026-11-19' },
      { userId, title: 'Filed as read', placement: 'stream', placementAt: new Date() },
      { userId: stranger, title: 'Stranger’s article' }
    ].map((row, index) => ({ ...row, content: body, url: `https://e.com/excluded/${index}` })));
    const newer = new Date();
    await ArticleReadingState.insertMany(excluded.concat({ _id: new mongoose.Types.ObjectId() }).map(article => ({
      userId, articleId: article._id, anchor: { text: 'private passage', startOffsetApprox: 12 }, ratio: 0.6, visitedAt: newer
    })));
    await Article.updateOne({ _id: excluded[3]._id }, { $set: { placementAt: new Date(newer.getTime() + 1000) } });
    const resumeUrl = `${base}/api/library/reading-room/resume`;
    const response = await fetch(resumeUrl);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const { resume } = await response.json();
    assert.deepEqual(resume, {
      articleId: String(partway._id), title: 'Halfway through', ratio: 0.5, visitedAt: resume.visitedAt
    });
    await ArticleReadingState.updateOne({ userId, articleId: partway._id }, { $set: { ratio: 0.98 } });
    assert.deepEqual(await (await fetch(resumeUrl)).json(), { resume: null });

    const said = await (await fetch(`${base}/api/library/reading-room/said`)).json();
    assert.deepEqual(said, { said: null });

    const availability = await (await fetch(`${base}/api/articles/${oldest._id}/explain-back`)).json();
    assert.equal(typeof availability.available, 'boolean');
    assert.equal((await fetch(`${base}/api/articles/${new mongoose.Types.ObjectId()}/explain-back`)).status, 404);
    const tooShort = await fetch(`${base}/api/articles/${oldest._id}/explain-back`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Short.' })
    });
    assert.equal(tooShort.status, 400);

    await Article.updateOne({ _id: oldest._id }, { $push: { highlights: { text: 'Margins are where the moat shows up first.' } } });
    assert.equal(await loadWorthSaying({ models: { Article }, userId }), null);

    const a = await Article.create({ userId, title: 'A', url: 'https://writer.test/a', placement: 'later', content: body });
    const b = await Article.create({ userId, title: 'B', url: 'https://writer.test/b', content: body, createdAt: new Date(Date.now()+1) });
    assert.equal((await read()).invitation.other, 'A');
    assert.equal((await put('/decline', { site: 'writer.test' })).status, 204);
    assert.equal((await read()).invitation, null);
    await Article.updateOne({ _id: b._id }, { $set: { placement: 'later' } });
    assert.equal((await put('/order', { ids: [a._id, a._id] })).status, 400);
    assert.equal((await put('/order', { ids: [excluded[4]._id] })).status, 409);
    assert.equal((await put('/order', { ids: [b._id, a._id] })).status, 204);
    const ordered = await read();
    assert.deepEqual(ordered.next.map(item => item.title), ['B','A']);
    assert.ok(!ordered.reading.some(item => item.title === 'Halfway through'));
    assert.equal(ordered.hasOrder, true);
    const [lead, other] = await Article.create(['My lead', 'More recent'].map((title, index) => ({
      title, url: 'https://order.test/' + index, userId, placement: 'reading', placementAt: new Date(), content: body
    })));
    const nowOrder = ids => put('/order', { lane: 'reading', ids });
    assert.equal((await put('/order', { lane: 'inbox', ids: [] })).status, 400);
    assert.equal((await nowOrder([lead._id, lead._id])).status, 400);
    assert.equal((await nowOrder([lead._id, excluded[4]._id])).status, 409);
    assert.equal((await nowOrder([lead._id, other._id])).status, 204);
    await ArticleReadingState.create({ userId, articleId: other._id, ratio: .55,
      anchor: { text: 'still here', startOffsetApprox: 9 }, visitedAt: new Date(Date.now() + 10000) });
    const reopened = await read();
    assert.deepEqual(reopened.reading.slice(0, 2).map(row => row.title), ['My lead', 'More recent']);
    assert.equal(reopened.reading[1].ratio, .55);
    assert.deepEqual(reopened.next.map(row => row.title), ['B', 'A']);
    assert.equal((await put('/order', { lane: 'next', ids: [a._id, b._id] })).status, 204);
    assert.equal((await read()).reading[0].title, 'My lead');
    await Article.updateOne({ _id: lead._id }, { $set: { readingClosedAt: new Date(), placement: 'stream' } });
    assert.equal((await read()).reading[0].title, 'More recent');
    const q = await Question.create({ userId, text: 'Why?', inquiry: { run: { passages: [
      { articleId: String(a._id) }, { articleId: String(excluded[4]._id) }
    ] } } });
    const linked = await (await fetch(url + '/questions?ids=' + q._id)).json();
    assert.deepEqual(linked[q._id].map(item => item.title), ['A']);
    // Moving an old, partly read article is independent of its source age or saved paragraph.
    const choose = async (article, placement) => {
      await Article.updateOne({ _id: article._id }, { $set: { placement, placementAt: new Date() } });
      return read();
    };
    assert.ok((await choose(oldest, 'reading')).reading.some(item => item.id === String(oldest._id)));
    await ArticleReadingState.create({ userId, articleId: oldest._id, ratio: 0.4, visitedAt: new Date(),
      anchor: { text: 'kept paragraph', startOffsetApprox: 42 } });
    const deferred = await choose(oldest, 'later');
    assert.ok(!deferred.reading.some(item => item.id === String(oldest._id)));
    assert.equal(deferred.next.find(item => item.id === String(oldest._id)).ratio, 0.4);
    const inbox = await choose(oldest, 'inbox');
    assert.ok(inbox.saw.some(item => item.id === String(oldest._id) && item.age < 0.01));
    assert.ok(!inbox.next.some(item => item.id === String(oldest._id)));
    await ArticleReadingState.updateOne({ articleId: oldest._id }, { $set: { visitedAt: new Date(Date.now() + 1000) } });
    assert.ok((await read()).reading.some(item => item.id === String(oldest._id)));
    assert.equal((await ArticleReadingState.findOne({ articleId: oldest._id })).anchor.text, 'kept paragraph');
    const writer = await Writer.create({ userId, name: 'Writer', site: 'writer.test', foundIn: 'index',
      pieces: [{ title: 'A', url: a.url }, { title: 'B', url: 'http://www.writer.test/b#mark' }] });
    await ArticleReadingState.create({ userId, articleId: b._id, ratio: 0.5, visitedAt: new Date(),
      anchor: { text: 'original place', startOffsetApprox: 10 } });
    await require('../../services/writerArchive').attachSaved({ writer, Article, ArticleReadingState });
    await writer.save();
    assert.equal(writer.ribbon, 1);
    assert.equal((await nowOrder([writer._id])).status, 409);
    assert.equal((await nowOrder([b._id, other._id])).status, 204);
    assert.equal((await read()).reading[0].title, 'B');
    assert.equal((await read()).reading.find(item => item.title === 'B').writer.name, 'Writer');
    const parked = await choose(b, 'later');
    assert.equal(parked.next.filter(item => item.title === 'B').length, 1);
    assert.equal(parked.next.find(item => item.title === 'B').id, String(writer._id));
    assert.ok(!parked.reading.some(item => item.title === 'B'));
    assert.equal((await choose(b, 'inbox')).saw.find(item => item.title === 'B').writer.name, 'Writer');
    await choose(b, 'reading');
    require('../../services/writerArchive').finish(writer, 1);
    await writer.save();
    const after = await read();
    assert.ok(!after.reading.some(item => item.title === 'B'));
    assert.deepEqual(after.next.map(item => item.title), ['A']);
    assert.equal((await ArticleReadingState.findOne({ articleId: b._id })).anchor.text, 'original place');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await mongo.stop();
  }
});
