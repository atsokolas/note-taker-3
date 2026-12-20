const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

// One local, ephemeral replica set for the file (transactions need one). Never the application database.
let mongo;
before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ launchTimeout: 60000 }] });
  await mongoose.connect(mongo.getUri());
});
after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

// Lines are served once settled, so the tests read from a minute ahead.
const read = args => require('./journal').changesAfter({ now: Date.now() + 60_000, ...args });
// Lines are written after the change, so a test waits for them to land.
const linesFor = async (userId, count) => {
  for (let tries = 0; tries < 50; tries += 1) {
    const lines = await read({ userId, work: true });
    if (lines.length >= count) return lines;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  return read({ userId, work: true });
};

test('real Mongo: the journal keeps a line per change, in order, with whose hand', async () => {
  const { Article, NotebookEntry } = require('../models');
  const { journalRequests } = require('./journal');
  const userId = new mongoose.Types.ObjectId();
  const asReader = work => new Promise(resolve => journalRequests({ user: { id: String(userId) } }, {}, () => resolve(work())));
  const asAgent = work => new Promise(resolve => journalRequests({ user: { id: String(userId) }, agentToken: { id: new mongoose.Types.ObjectId(), label: 'Claude Code', scopes: ['agent-write'] } }, {}, () => resolve(work())));

  const article = await asReader(() => Article.create({ userId, url: 'https://example.com/a', title: 'A' }));
  // Queries run inside the request, as a route's await runs them.
  await asAgent(() => Article.updateOne({ _id: article._id, userId }, { $set: { title: 'A, retitled' } }).exec());
  const note = await asReader(() => NotebookEntry.create({ userId, title: 'Mine', content: 'words' }));
  await asReader(() => NotebookEntry.create({ userId, title: 'Work', content: 'private', knowledgeContext: 'work' }));
  // A projection that leaves out userId still names the record through the filter.
  await asReader(() => NotebookEntry.findOneAndUpdate({ _id: note._id, userId }, { $set: { title: 'Mine, again' } }, { projection: { title: 1 } }).exec());
  await asReader(() => NotebookEntry.findOneAndDelete({ _id: note._id, userId }).exec());
  await Article.updateMany({ userId }, { $set: { archived: false } });

  const lines = await linesFor(userId, 6);
  assert.deepEqual(lines.map(line => [line.ref.split(':')[0], line.op, line.hand.kind]), [
    ['article', 'create', 'reader'],
    ['article', 'update', 'agent'],
    ['note', 'create', 'reader'],
    ['work_note', 'create', 'reader'],
    ['note', 'update', 'reader'],
    ['note', 'delete', 'reader']
  ]);
  assert.equal(lines[0].ref, `article:${article._id}`);
  assert.equal(lines[1].hand.agent, 'Claude Code');

  // A hand without Work never sees a Work note's line; `after` reads on from a line.
  const outside = await read({ userId, work: false });
  assert.equal(outside.some(line => line.ref.startsWith('work_note:')), false);
  const rest = await read({ userId, after: lines[2].id, work: true });
  assert.deepEqual(rest.map(line => line.op), ['create', 'update', 'delete']);

  // A line still settling is held back.
  const { changesAfter } = require('./journal');
  assert.deepEqual(await changesAfter({ userId, work: true }), []);
});

test('real Mongo: inside a transaction the line commits or rolls back with the change', async () => {
  const { Article, Journal } = require('../models');
  const userId = new mongoose.Types.ObjectId();
  // Collections exist before a transaction writes to them, as they do once the API has booted.
  await Promise.all([Article.init(), Journal.init()]);
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    await Article.create([{ userId, url: 'https://example.com/kept', title: 'Kept' }], { session });
    await session.commitTransaction();
    session.startTransaction();
    await Article.create([{ userId, url: 'https://example.com/undone', title: 'Undone' }], { session });
    await session.abortTransaction();
  } finally {
    await session.endSession();
  }
  const lines = await read({ userId, work: true });
  assert.equal(lines.length, 1);
  assert.equal(lines[0].op, 'create');
});
