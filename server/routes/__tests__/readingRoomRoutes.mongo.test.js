const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { buildReadingRoomRouter } = require('../readingRoomRoutes');
const { buildAuthenticateAgentToken, requireHumanReader, requireHumanOrDesktop, hashAgentTokenSecret } = require('../../services/agentTokenService');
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
    const tokens = ['editor', 'other', 'reader', 'desktop'].map(label => ({
      _id: new mongoose.Types.ObjectId(), label, userId, scopes: label === 'desktop' ? ['read', 'capture'] : [label === 'reader' ? 'read' : 'agent-write']
    }));
    const agent = buildAuthenticateAgentToken({
      AgentToken: { findOne: ({ hashedSecret }) => tokens.find(t => hashAgentTokenSecret('ntk_at_' + t.label) === hashedSecret) },
      isAccountActive: () => true, consume: false
    });
    const auth = (req, res, next) => {
      if (req.headers.authorization) return agent(req, res, next);
      req.user = { id: String(userId) };
      next();
    };
    app.use(buildReadingRoomRouter({ auth, humanOnly: requireHumanReader, ownDesktop: [auth, requireHumanOrDesktop], mongoose, Article, ArticleReadingState, User, Writer, Folder, Question }));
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
    assert.equal(queries[0].asFeed, true);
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

    const a = await Article.create({ userId, title: 'A', placementReason: 'Send a long instruction to the agent', url: 'https://writer.test/a', placement: 'later', content: body });
    const b = await Article.create({ userId, title: 'B', url: 'https://writer.test/b', content: body, createdAt: new Date(Date.now()+1) });
    assert.equal((await read()).invitation.other, 'A');
    assert.equal((await put('/decline', { site: 'writer.test' })).status, 204);
    assert.equal((await read()).invitation, null);
    await Article.updateOne({ _id: b._id }, { $set: { placement: 'later' } });
    const headers = label => label ? { Authorization: 'Bearer ntk_at_' + label } : {};
    const inspect = async () => (await fetch(url + '/up-next', { headers: headers('editor') })).json();
    const edit = (version, change, label = '') => fetch(url + '/up-next', {
      method: 'POST', headers: { ...headers(label), 'Content-Type': 'application/json' },
      body: JSON.stringify({ version, ...change })
    });
    const [A, B] = [a, b].map(item => String(item._id));
    assert.equal((await edit(0, { ids: [A, A] })).status, 400);
    assert.equal((await edit(0, { ids: [excluded[4]._id] })).status, 409);
    assert.equal((await edit(0, { ids: [B, A] })).status, 200);
    const ordered = await read();
    assert.deepEqual(ordered.next.map(item => item.title), ['B','A']);
    assert.ok(!ordered.reading.some(item => item.title === 'Halfway through'));
    assert.equal(ordered.hasOrder, true);
    const desktop = name => fetch(url + '/desktop', { headers: { Authorization: 'Bearer ntk_at_' + name } });
    for (const name of ['editor', 'reader']) assert.equal((await desktop(name)).status, 403);
    const desktopRows = async () => (await (await desktop('desktop')).json()).items;
    assert.equal((await fetch(url, { headers: { Authorization: 'Bearer ntk_at_desktop' } })).status, 403);
    assert.equal(ordered.next[1].by, 'writer.test');
    assert.ok(!('reason' in ordered.next[1]));
    assert.deepEqual((await desktopRows()).map(row => row._id), [...ordered.reading.map(row => row.id), B, A]);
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
    const panel = await desktopRows();
    assert.deepEqual(panel.map(row => row._id), [...reopened.reading, ...reopened.next].map(row => row.id));
    assert.equal(panel[1].ratio, .55);
    assert.deepEqual(panel.map(row => row.section), [...reopened.reading.map(() => 'reading'), 'next', 'next']);
    assert.ok(panel.every(row => row.kind === 'article' && !('reason' in row)));
    assert.equal((await edit(1, { ids: [A, B] })).status, 200);
    assert.equal((await fetch(url, { headers: headers('editor') })).status, 403);
    assert.equal((await fetch(url + '/order', { method: 'PUT', headers: headers('editor') })).status, 403);
    const c = await Article.create({ userId, title: 'C', url: 'https://queue.test/3', placement: 'later', content: body });
    const C = String(c._id);
    const snapshot = await inspect();
    assert.deepEqual(snapshot.items.map(i => i.id), [A, B, C]);
    assert.deepEqual(Object.keys(snapshot).sort(), ['canUndo', 'items', 'version']);
    assert.equal(snapshot.canUndo, false);
    assert.equal((await edit(2, { ids: [C] }, 'reader')).status, 403);
    assert.equal((await edit(2, { undo: true, ids: [C] }, 'editor')).status, 400);
    assert.equal((await edit(2, { ids: [excluded[1]._id] }, 'editor')).status, 409);
    assert.equal((await edit(2, { ids: [A, B] })).status, 409);
    assert.equal((await edit(2, { ids: [lead._id] }, 'editor')).status, 409);
    assert.equal((await edit(2, { ids: [excluded[4]._id] }, 'editor')).status, 409);
    assert.equal((await edit(2, { pin: B }, 'editor')).status, 403);
    assert.equal((await edit(2, { pin: B })).status, 200);
    assert.deepEqual((await read()).upNext.pins, [B]);
    assert.equal((await inspect()).items[1].pinned, true);
    assert.equal((await edit(2, { ids: [C] }, 'editor')).status, 409);
    assert.equal((await edit(3, { ids: [B] }, 'editor')).status, 409);
    const applied = await edit(3, { ids: [C] }, 'editor');
    assert.deepEqual(await applied.json(), { version: 4, ids: [C, B, A], canUndo: true });
    const changed = await read();
    assert.equal(changed.upNext.agent, 'editor');
    assert.deepEqual(changed.next.map(i => i.id), [C, B, A]);
    assert.equal((await edit(4, { undo: true }, 'other')).status, 409);
    assert.equal((await edit(4, { ids: [C] }, 'editor')).status, 200);
    const arrivalDuringUndo = await Article.create({
      userId, title: 'New arrival', url: 'https://queue.test/new', placement: 'later', content: body,
      placementAt: new Date(Date.now() + 20000)
    });
    assert.equal((await edit(4, { undo: true })).status, 200);
    assert.deepEqual((await inspect()).items.map(i => i.id), [A, B, C, String(arrivalDuringUndo._id)]);
    await Article.deleteOne({ _id: arrivalDuringUndo._id });
    assert.deepEqual((await inspect()).items.map(i => i.id), [A, B, C]);
    assert.equal((await read()).upNext.canUndo, false);
    assert.equal((await edit(5, { undo: true })).status, 409);
    const race = await Promise.all([edit(5, { pin: B }), edit(5, { ids: [C] }, 'editor')]);
    assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
    assert.equal((await edit(5, { undo: true })).status, 409);
    await Article.deleteOne({ _id: c._id });
    assert.equal((await edit(6, { undo: true })).status, 200);
    assert.deepEqual((await inspect()).items.map(i => i.id), [A, B]);
    assert.deepEqual((await read()).upNext.pins, [B]);
    assert.equal((await edit(7, { pin: B })).status, 200);
    assert.deepEqual((await read()).upNext.pins, []);
    assert.equal((await edit(8, { ids: [B] }, 'editor')).status, 200);
    assert.equal((await edit(9, { undo: true }, 'editor')).status, 200);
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
    assert.deepEqual((await inspect()).items.map(i => i.id), parked.next.map(i => i.id));
    assert.ok((await desktopRows()).some(row => row.kind === 'writer' && row._id === String(writer._id)));
    assert.ok(!parked.reading.some(item => item.title === 'B'));
    assert.equal((await choose(b, 'inbox')).saw.find(item => item.title === 'B').writer.name, 'Writer');
    await choose(b, 'reading');
    require('../../services/writerArchive').finish(writer, 1);
    await writer.save();
    const after = await read();
    assert.ok(!after.reading.some(item => item.title === 'B'));
    assert.deepEqual(after.next.map(item => item.title), ['A']);
    assert.equal((await ArticleReadingState.findOne({ articleId: b._id })).anchor.text, 'original place');

    const book = await Article.create({ userId, title: 'New book', url: 'import://book/test' });
    await Article.collection.insertMany(Array.from({ length: 25 }, (_, i) => ({
      userId, title: 'Essay ' + i, url: 'https://author.test/' + i, placement: 'later',
      pencil: { agent: 'Muse' }, siteName: 'Essays', placementReason: 'Private directions'
    })));
    const full = await read();
    const partial = await desktopRows();
    assert.ok(partial.some(row => row._id === String(book._id) && row.kind === 'book'));
    assert.deepEqual(partial.map(row => row._id),
      [...full.reading.slice(0, 20), ...full.next.slice(0, 20)].map(row => row.id));
    assert.ok(partial.some(row => row.author === 'Essays'));
    assert.doesNotMatch(JSON.stringify(partial), /Private directions|Muse/);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await mongo.stop();
  }
});
