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
      auth: (req, _res, next) => {
        req.user = { id: String(userId) };
        if (req.query.agent) req.authInfo = { tokenSource: 'agent-token' };
        next();
      },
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

    const [book] = await Article.create([
      { userId, title: 'A City Remembered', url: 'https://example.org/book', content: 'Private' },
      { userId, title: 'Duplicate', url: 'https://example.org/one' },
      { userId, title: 'Duplicate', url: 'https://example.org/two' }
    ]);
    await Edition.updateOne({ _id: current._id }, { $set: {
      'items.0.why': 'You saved A City Remembered and asked about “Foreign”.',
      'items.1.why': 'Compare “Duplicate” with “Second”.',
      watchNext: ['What happens next?']
    } });
    reads.length = 0;
    client.on('commandStarted', record);
    const own = await (await get(`/${current._id}`)).json();
    client.off('commandStarted', record);
    assert.deepEqual(own.items[0].references, [{ title: book.title, articleId: String(book._id) }]);
    assert.deepEqual(own.items[1].references, [{ title: saved.title, articleId: String(saved._id) }]);
    assert.equal(reads.filter(command => command === 'aggregate').length, 1);
    const agent = await (await get(`/${current._id}?agent=1`)).json();
    assert.ok(agent.items.every(item => !item.references));
    const daily = rows => rows.find(row => row._id === String(current._id));
    assert.deepEqual(daily(await list('front')).items[0].references, own.items[0].references);
    for (const mode of ['covers', 'directory']) {
      const index = await list(mode);
      assert.deepEqual(daily(index).watchNext, ['What happens next?']);
      assert.ok(!JSON.stringify(index).includes('A City Remembered'));
    }

    // Equal starts, overlapping windows, tied dates across papers and a
    // narrower limit must all agree with the full run. Use raw inserts to
    // include older records that could not pass today's filing rules.
    const at = day => new Date(Date.UTC(2026, 0, day));
    const raw = (profile, day, end, fields) => ({
      ...issue(profile, day), windowStart: at(day), windowEnd: at(end), createdAt: at(end), ...fields
    });
    const legacy = [
      item('complete'),
      { ...item('numeric'), title: 42 },
      { ...item('unsupported'), url: 'javascript:void(0)' },
      { ...item('bad'), url: 'https://[not-a-domain/' },
      { ...item('no-title'), title: '\ufeff' },
      { ...item('no-text'), finding: '\t\n\u2003' },
      { ...item('no-boundary'), boundary: '' },
      { ...item('old'), readerState: { status: 'opened' } },
      { ...item('kept'), readerState: { status: 'later' } },
      { ...item('legacy'), readerState: { status: 'unknown' }, url: ' HTTP://example.org/path ' }
    ];
    await Edition.collection.insertMany([
      raw('daily', 6, 13, { headline: 'Overlapping', items: [item('back')] }),
      raw('daily', 8, 12, { headline: 'Other window' }),
      raw('daily', 8, 10, { standfirst: 'Latest', items: legacy }),
      raw('weekly', 6, 13, { _id: new mongoose.Types.ObjectId('000000000000000000000001'), headline: 'Tied back issue' }),
      raw('weekly', 9, 10, { items: [] }),
      raw('noeis_acceptance_20261212', 11, 14, { headline: 'Test data' }),
      raw('daily', 12, 15, { userId: other, headline: 'Someone else' })
    ]);
    const full = await list('newest');
    const ranked = await list('covers&backIssues=2');
    // Insertion order is the reverse of id order at the first limit.
    assert.equal(full[0].profile, 'weekly');
    for (const open of ['newest', 'directory', 'covers']) {
      const first = await (await get('?open=' + open + '&limit=1')).json();
      assert.deepEqual(order(first.editions), order(full.slice(0, 1)));
    }
    assert.deepEqual(order(ranked), order(full));
    assert.deepEqual(order(await list('directory')), order(full));
    assert.equal(ranked.length, 122);
    assert.deepEqual(ranked.filter(row => row.cover).map(row => row._id), full.filter(row => row.items).map(row => row._id));
    const tip = ranked.find(row => row.headline === 'Latest');
    assert.equal(tip.newCount, 3);
    assert.equal(tip.cover.length, legacy.length);
    assert.deepEqual(ranked.find(row => row.profile === 'weekly' && row.cover).cover, []);
    assert.ok(ranked.some(row => row.headline === 'Tied back issue'));
    assert.ok(ranked.some(row => row.headline === 'Overlapping'));
    const limited = (await (await get('?open=covers&profile=daily&limit=1')).json()).editions;
    assert.equal(limited[0].headline, 'Overlapping');
    assert.equal(limited[0].cover.length, 1);
    await Edition.updateOne({ _id: tip._id, userId }, { $set: { 'items.0.readerState.status': 'opened' } });
    assert.equal((await list('covers')).find(row => row._id === tip._id).newCount, 2);

    // Inspect the actual database reply, not just what Express serializes.
    await Edition.collection.insertMany(Array.from({ length: 378 }, (_, i) => issue('monthly', -i - 2)));
    const batches = [];
    const captureIndex = ({ commandName, reply }) => {
      if (commandName === 'aggregate' || commandName === 'getMore') {
        batches.push(reply.cursor.firstBatch || reply.cursor.nextBatch);
      }
    };
    client.on('commandSucceeded', captureIndex);
    const large = await list('covers&backIssues=30');
    client.off('commandSucceeded', captureIndex);
    assert.equal(large.length, 500);
    assert.equal(batches.length, 1);
    const [batch] = batches;
    assert.equal(batch.length, 500);
    assert.equal(batch.filter(row => row.cover).length, papers.length);
    assert.ok(batch.filter(row => row.headline !== undefined).length <= papers.length + 30);
    assert.ok(!JSON.stringify(batch).includes('Old story'));
    assert.ok(batch.every(row => !row.items));
    assert.ok(!JSON.stringify(batch).includes('An observation.'));
    assert.ok(!JSON.stringify(batch).includes('In a few words.'));
  } finally {
    server?.close();
    await mongoose.disconnect();
    await memory.stop();
  }
});
