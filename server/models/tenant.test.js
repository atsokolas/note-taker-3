const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { everyReader } = require('./tenant');

process.env.NOEIS_TENANT_GUARD = 'throw';
const owned = { userId: { type: mongoose.Schema.Types.ObjectId, required: true } };
const Note = mongoose.model('TenantNote', new mongoose.Schema({ ...owned, text: String }));
const Share = mongoose.model('TenantShare', new mongoose.Schema({ ...owned, slug: String, visibility: String },
  { addressedBy: ['slug', { visibility: 'shared' }] }));
const refused = { message: /must name the reader/ };

let mongo;
before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
});
after(async () => { await mongoose.disconnect(); await mongo?.stop(); });

test('a query on a reader\'s records must say whose, or say it spans readers', async () => {
  const userId = new mongoose.Types.ObjectId();
  const { _id } = await Note.create({ userId, text: 'mine' });

  await assert.rejects(Note.findById(_id), refused);
  await assert.rejects(Note.updateOne({ _id }, { text: 'theirs' }), refused);
  await assert.rejects(Note.deleteMany({}), refused);
  await assert.rejects(Note.aggregate([{ $match: { _id } }]), refused);
  await assert.rejects(Note.find({ $or: [{ userId }, { _id }] }), refused);

  assert.equal((await Note.findOne({ _id, userId })).text, 'mine');
  assert.equal((await Note.find({ $and: [{ userId }, { _id }] })).length, 1);
  assert.equal((await Note.aggregate([{ $match: { userId } }])).length, 1);
  assert.equal(await everyReader(Note.countDocuments({})), 1);
});

test('a record anyone may open is opened by its address or its shared state', async () => {
  const userId = new mongoose.Types.ObjectId();
  await Share.create({ userId, slug: 'open-question', visibility: 'private' });

  assert.equal((await Share.findOne({ slug: 'open-question' })).slug, 'open-question');
  assert.equal(await Share.findOne({ visibility: 'shared' }), null);
  await assert.rejects(Share.findOne({ visibility: 'private' }), refused);
  await assert.rejects(Share.findOne({ visibility: { $ne: 'private' } }), refused);
});
