const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

// One local, ephemeral MongoDB for the file. Never the application database.
let mongo;
before(async () => {
  mongo = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  await mongoose.connect(mongo.getUri());
});
after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

// Lines are written after the change, so a test waits for them to land.
const linesFor = async (userId, count, work = true) => {
  const { changesAfter } = require('./journal');
  for (let tries = 0; tries < 50; tries += 1) {
    const lines = await changesAfter({ userId, work });
    if (lines.length >= count) return lines;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  return changesAfter({ userId, work });
};

test('real Mongo: the journal keeps a line per change, in order, with whose hand', async () => {
  const { Article, NotebookEntry } = require('../models');
  const { journalRequests } = require('./journal');
  const userId = new mongoose.Types.ObjectId();
  const asReader = work => new Promise(resolve => journalRequests({ user: { id: String(userId) } }, {}, () => resolve(work())));
  const asAgent = work => new Promise(resolve => journalRequests({ user: { id: String(userId) }, agentToken: { id: new mongoose.Types.ObjectId(), label: 'Claude Code', scopes: ['agent-write'] } }, {}, () => resolve(work())));

  const article = await asReader(() => Article.create({ userId, url: 'https://example.com/a', title: 'A' }));
  await asAgent(() => Article.updateOne({ _id: article._id, userId }, { $set: { title: 'A, retitled' } }));
  const note = await asReader(() => NotebookEntry.create({ userId, title: 'Mine', content: 'words' }));
  await asReader(() => NotebookEntry.create({ userId, title: 'Work', content: 'private', knowledgeContext: 'work' }));
  await asReader(() => NotebookEntry.findOneAndDelete({ _id: note._id, userId }));
  await Article.updateMany({ userId }, { $set: { archived: false } });

  const lines = await linesFor(userId, 5);
  assert.deepEqual(lines.map(line => [line.ref.split(':')[0], line.op, line.hand.kind]), [
    ['article', 'create', 'reader'],
    ['article', 'update', 'agent'],
    ['note', 'create', 'reader'],
    ['work_note', 'create', 'reader'],
    ['note', 'delete', 'reader']
  ]);
  assert.equal(lines[0].ref, `article:${article._id}`);
  assert.equal(lines[1].hand.agent, 'Claude Code');

  // A hand without Work never sees a Work note's line; `after` reads on from a line.
  const { changesAfter } = require('./journal');
  const outside = await changesAfter({ userId, work: false });
  assert.equal(outside.some(line => line.ref.startsWith('work_note:')), false);
  const rest = await changesAfter({ userId, after: lines[2].id });
  assert.deepEqual(rest.map(line => line.op), ['create', 'delete']);
});
