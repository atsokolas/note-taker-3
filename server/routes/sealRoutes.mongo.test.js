const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { buildArticleReadingStateRouter } = require('./articleReadingStateRoutes');

const PIECE = '<p>Read not to contradict and confute; nor to believe and take for granted; but to weigh and consider.</p>'
  + '<p>Some books are to be tasted, others to be swallowed, and some few to be chewed and digested.</p>'
  + '<p>Reading maketh a full man; conference a ready man; and writing an exact man.</p>'
  + '<p>Histories make men wise; poets witty; the mathematics subtile.</p>'
  + '<p>Studies serve for delight, for ornament, &amp; for ability.</p>';

test('real Mongo: a piece is sealed on its first unmarked open, says nothing until broken, then counts hits and surprises', async () => {
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ launchTimeout: 60000 }] });
  let server;
  try {
    await mongoose.connect(mongo.getUri());
    const { Article } = require('../models');
    await Article.createCollection();
    const userId = new mongoose.Types.ObjectId();
    const stranger = new mongoose.Types.ObjectId();
    const marks = Array.from({ length: 12 }, (_, at) => ({ text: `A line marked before, number ${at}.`, createdAt: new Date(Date.now() - (at + 1) * 60000) }));
    await Article.create({ userId, url: 'https://example.com/old', title: 'Old', content: '<p>Old.</p>', highlights: marks });
    const piece = await Article.create({ userId, url: 'https://example.com/studies', title: 'Of Studies', content: PIECE });
    const marked = await Article.create({ userId, url: 'https://example.com/marked', title: 'Marked', content: PIECE, highlights: [{ text: 'Already marked.' }] });

    const asked = [];
    const complete = async ({ messages }) => {
      asked.push(JSON.parse(messages[1].content));
      return { text: JSON.stringify({ lines: [
        'Some books are to be tasted, others to be swallowed, and some few to be chewed and digested.',
        'Reading maketh a full man; conference a ready man; and writing an exact man.',
        'A sentence the piece never says.',
        'Studies serve for delight, for ornament, & for ability.',
        'Read not to contradict and confute; nor to believe and take for granted; but to weigh and consider.'
      ] }) };
    };
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.user = { id: String(req.get('x-user') || userId) }; next(); });
    app.use(buildArticleReadingStateRouter({ auth: [], humanOnly: [], Article, ArticleReadingState: null, complete }));
    server = app.listen(0);
    const base = `http://127.0.0.1:${server.address().port}`;
    const post = async (path, user = userId) => {
      const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'x-user': String(user) } });
      return { status: res.status, body: res.status === 200 ? await res.json() : null };
    };

    const sealed = (await post(`/api/articles/${piece._id}/seal`)).body.seal;
    assert.ok(sealed.sealedAt);
    assert.equal(sealed.openedAt, null);
    assert.equal(sealed.guesses, undefined, 'a sealed guess shows nothing of itself');
    assert.equal(asked.length, 1);
    assert.equal(asked[0].marked.length, 13, 'it reads every mark made elsewhere');
    assert.ok(asked[0].piece.startsWith('Read not to contradict'), 'and the piece as plain text');

    await post(`/api/articles/${piece._id}/seal`);
    assert.equal(asked.length, 1, 'a piece is sealed once');
    assert.equal((await post(`/api/articles/${marked._id}/seal`)).body.seal, null, 'a piece already marked has nothing left to guess');
    assert.equal((await post(`/api/articles/${piece._id}/seal`, stranger)).body.seal, null);
    assert.equal(asked.length, 1);

    const read = await Article.findOne({ _id: piece._id, userId }).lean();
    assert.equal(read.seal, undefined, 'no ordinary read carries the guess');

    await Article.updateOne({ _id: piece._id, userId }, { $push: { highlights: { $each: [
      { text: 'Some books are to be tasted, others to be swallowed', createdAt: new Date() },
      { text: 'Histories make men wise; poets witty; the mathematics subtile.', createdAt: new Date() }
    ] } } });
    assert.equal((await post(`/api/articles/${piece._id}/seal/open`, stranger)).status, 404);
    const opened = (await post(`/api/articles/${piece._id}/seal/open`)).body.seal;
    assert.ok(opened.openedAt);
    assert.deepEqual(opened.guesses.map(guess => guess.text.slice(0, 12)), ['Some books a', 'Reading make', 'Studies serv'], 'only words the piece says are kept, entities read as the reader sees them');
    assert.deepEqual(opened.guesses.map(guess => guess.hit), [true, false, false]);
    assert.deepEqual(opened.surprises, ['Histories make men wise; poets witty; the mathematics subtile.']);
    assert.equal(opened.surprisesThisYear, 1);

    await Article.updateOne({ _id: piece._id, userId }, { $push: { highlights: { text: 'Reading maketh a full man', createdAt: new Date(Date.now() + 1000) } } });
    const again = (await post(`/api/articles/${piece._id}/seal/open`)).body.seal;
    assert.equal(again.openedAt, opened.openedAt, 'a seal breaks once');
    assert.deepEqual(again.guesses.map(guess => guess.hit), [true, false, false], 'marks made after it broke do not count');
    await Article.updateOne({ _id: piece._id, userId }, { $pull: { highlights: { text: /^Histories/ } } });
    const later = (await post(`/api/articles/${piece._id}/seal`)).body.seal;
    assert.deepEqual(later.surprises, opened.surprises, 'the verdict stays as it was when the seal broke');
    assert.equal(later.surprisesThisYear, 1, 'and the year count comes back with it');
    assert.equal((await post(`/api/articles/${marked._id}/seal/open`)).status, 404, 'no seal, nothing to break');
  } finally {
    server?.close();
    await mongoose.disconnect();
    await mongo.stop();
  }
});
