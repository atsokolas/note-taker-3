const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { buildEditionRouter } = require('./editionRoutes');

test('the stand batches each reader’s first receipts across papers, and a read fetches just one owned item', async () => {
  const memory = await MongoMemoryServer.create();
  let server;
  try {
    await mongoose.connect(memory.getUri(), { monitorCommands: true });
    const { Edition, EditionProfile, Article } = require('../models');
    const userId = new mongoose.Types.ObjectId();
    const other = new mongoose.Types.ObjectId();
    const papers = ['daily', 'monthly', 'weekly'];
    await EditionProfile.create(papers.map(key => ({
      userId, key, title: key.toUpperCase(), sections: [{ key: 'news', label: 'News' }, { key: 'reviews', label: 'Reviews' }]
    })));
    const item = itemId => ({
      itemId, section: 'news', title: itemId, url: `https://example.org/${itemId}`,
      finding: 'An observation.', boundary: 'One source.', note: 'Filed for you.'
    });
    const url = item('second').url;
    const [saved] = await Article.create([
      { userId, url, title: 'Second', content: '<p>My copy.</p>' },
      { userId: other, url, title: 'Foreign', content: '<p>Private.</p>' }
    ]);
    const issue = (profile, day, fields = {}) => ({
      userId, profile, title: profile, windowStart: new Date(Date.UTC(2024, 0, day)),
      windowEnd: new Date(Date.UTC(2024, 0, day + 1)), items: [item('first')], ...fields
    });
    const checks = [{ section: 'reviews', by: { label: 'Editor' } }];
    const [current, foreign] = await Edition.create([
      issue('daily', 15, { items: [item('first'), { ...item('second'), savedArticleId: saved._id, plain: 'In a few words.', figures: [{ label: 'Cost', value: '$30' }],
        filedAt: new Date('2024-01-16'), readerState: { status: 'dismissed' } }] }),
      issue('monthly', 5, { userId: other, checks }),
      issue('weekly', 14),
      issue('monthly', 13),
      issue('daily', 7, { checks, headline: 'Back issue' }),
      issue('daily', 4, { headline: 'Old story' }),
      issue('daily', 1, { checks }),
      issue('daily', 0)
    ]);
    const app = express();
    app.use(buildEditionRouter({
      auth: (req, _res, next) => { req.user = { id: String(userId) }; next(); },
      Edition, EditionProfile, Article,
      readArticle: async () => { throw new Error('No publisher should be contacted'); }
    }));
    server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const get = path => fetch(`http://127.0.0.1:${server.address().port}/api/editions${path}`);
    const reads = [];
    const client = mongoose.connection.getClient();
    const record = ({ commandName }) => {
      if (['find', 'aggregate', 'distinct', 'getMore'].includes(commandName)) reads.push(commandName);
    };
    client.on('commandStarted', record);
    const { editions } = await (await get('?open=newest&limit=3')).json();
    client.off('commandStarted', record);
    assert.deepEqual(editions.map(row => row.profileLabel), ['DAILY', 'WEEKLY', 'MONTHLY']);
    assert.deepEqual(editions.map(row => row.silences[0].state), ['unreported', 'unknown', 'unknown']);
    assert.equal(editions[0].items[1].note, 'Filed for you.');
    assert.equal(reads.length, 4, 'profiles, stand, one receipt batch and empty saved links');
    // A full stand already has all checks. No follow-up query, even for a
    // search that hides every checked issue and returns just one result.
    reads.length = 0;
    client.on('commandStarted', record);
    const complete = await (await get('?open=newest&limit=500')).json();
    client.off('commandStarted', record);
    assert.deepEqual(complete.editions.slice(0, 3), editions);
    assert.deepEqual(reads.sort(), ['distinct', 'find', 'find']);
    const list = async open => (await (await get('?limit=500&open=' + open)).json()).editions;
    const covers = await list('covers');
    const shelf = await list('covers&backIssues=1');
    assert.equal(shelf[3].headline, 'Back issue');
    assert.equal(shelf[4].headline, undefined);
    assert.equal(shelf[4]._id, covers[4]._id);
    const directory = await list('directory');
    const front = await list('front');
    const order = rows => rows.map(({ _id, profile, newCount, windowStart }) => ({ _id, profile, newCount, windowStart }));
    for (const rows of [covers, directory, front]) assert.deepEqual(order(rows), order(complete.editions));
    assert.equal(directory[0].newCount, 1);
    assert.ok(directory.every(row => !row.items && !row.filings && !row.cover && !row.headline));
    assert.ok(covers.every(row => !row.items && !row.filings));
    assert.equal(covers.filter(row => row.cover).length, 3);
    assert.equal(covers[0].cover[1].figures[0].value, '$30');
    assert.equal(covers[0].cover[1].filedAt, '2024-01-16T00:00:00.000Z');
    assert.ok(!JSON.stringify(covers).includes('In a few words.'));
    assert.deepEqual(front[0].items, editions[0].items);
    assert.equal(front.filter(row => row.items).length, 3);
    assert.ok(front.every(row => !row.filings));
    const hit = await (await get('?q=second&limit=1')).json();
    assert.equal(hit.editions.length, 1);
    assert.equal(hit.editions[0].silences[0].state, 'unreported');

    const filtered = await (await get('?profile=daily')).json();
    assert.deepEqual(filtered.editions.map(row => row.silences[0].state), [
      'unreported', 'checked', 'unreported', 'checked', 'unknown'
    ]);
    assert.ok(filtered.editions.every(row => !row.items));

    // A larger stand fits in one batch instead of pausing after 101 rows.
    await Edition.insertMany(Array.from({ length: 110 }, (_, index) => issue('weekly', 20 + index)));
    reads.length = 0;
    client.on('commandStarted', record);
    const history = await (await get('?limit=500')).json();
    client.off('commandStarted', record);
    assert.equal(history.editions.length, 117);
    assert.deepEqual(reads, ['find', 'find']);

    const results = [];
    const capture = ({ commandName, reply }) => {
      if (commandName === 'find') results.push(reply.cursor.firstBatch);
    };
    client.on('commandSucceeded', capture);
    const read = await get(`/${current._id}/items/second/read`);
    client.off('commandSucceeded', capture);
    assert.equal(read.status, 200);
    assert.match(read.headers.get('cache-control'), /no-store/);
    assert.deepEqual(await read.json(), { content: '<p>My copy.</p>', savedArticleId: String(saved._id), passageCheck: '' });
    assert.equal(results.length, 2);
    assert.deepEqual(results[0][0].items.map(row => row.itemId), ['second']);
    assert.equal((await get(`/${current._id}/items/missing/read`)).status, 404);
    assert.equal((await get(`/${foreign._id}/items/first/read`)).status, 404);
    assert.equal((await Article.findById(saved._id)).lastOpenedAt, null);
    assert.equal(await Article.countDocuments({ userId }), 1);
  } finally {
    server?.close();
    await mongoose.disconnect();
    await memory.stop();
  }
});
