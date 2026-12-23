const mongoose = require('mongoose');
require('./tenant');
const { Schema } = mongoose;
const reference = { type: Schema.Types.ObjectId, required: true };

// Only a confirmed contribution creates a row. The public key of an issue
// is its revocable share slug, never the private edition id.
const contribution = new Schema({
  userId: reference,
  kind: { type: String, enum: ['article', 'note', 'wiki', 'edition'], required: true },
  sourceId: reference,
  published: { type: Boolean, default: false },
  editionSlug: String,
  wikiGrant: Schema.Types.ObjectId,
  itemId: String,
  title: String,
  author: String,
  passage: String,
  url: String,
  byline: { type: String, required: true },
  museum: String,
  topic: { type: String, required: true },
  why: { type: String, required: true },
  pick: { day: String, priority: Number, reason: String, counterclaim: Boolean },
  replies: [{ userId: reference, byline: String, body: String, url: String, at: Date }]
}, { timestamps: true, addressedBy: [{ published: true }] });

contribution.index({ userId: 1, kind: 1, sourceId: 1, editionSlug: 1, wikiGrant: 1 }, { unique: true });
contribution.index({ 'pick.day': 1, 'pick.priority': 1 });
contribution.index({ topic: 1, createdAt: -1 });
contribution.index({ userId: 1, createdAt: -1 });

const preferences = new Schema({
  userId: { ...reference, unique: true },
  people: [Schema.Types.ObjectId],
  topics: [String]
});

module.exports = {
  ForumPost: mongoose.model('ForumPost', contribution),
  ForumReader: mongoose.model('ForumReader', preferences)
};
