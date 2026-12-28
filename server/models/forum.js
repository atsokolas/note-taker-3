const mongoose = require('mongoose');
require('./tenant');
const { Schema } = mongoose;
const reference = { type: Schema.Types.ObjectId, required: true };

// Only a confirmed contribution creates a row. The public key of an issue
// is its revocable share slug, never the private edition id.
const contribution = new Schema({
  userId: reference,
  kind: { type: String, enum: ['article', 'note', 'wiki', 'edition', 'writing', 'finding', 'quote'], required: true },
  sourceId: reference,
  published: { type: Boolean, default: false },
  editionSlug: String,
  // A single finding has no issue share. Only its owner uses the issue id
  // and item key to preview a correction; the public fields stay frozen.
  editionId: Schema.Types.ObjectId,
  boundary: String,
  correction: { text: String, at: Date },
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
  voters: [Schema.Types.ObjectId],
  replies: [{ userId: reference, parentId: Schema.Types.ObjectId, byline: String, body: String, url: String, at: Date }],
  reports: {
    type: [{ userId: reference, replyId: Schema.Types.ObjectId, reason: String, at: Date }],
    select: false, default: undefined
  }
}, { timestamps: true, addressedBy: [{ published: true }] });

contribution.index({ userId: 1, kind: 1, sourceId: 1, editionSlug: 1, wikiGrant: 1 }, { unique: true });
contribution.index({ 'pick.day': 1, 'pick.priority': 1 });
contribution.index({ topic: 1, createdAt: -1 });
contribution.index({ userId: 1, createdAt: -1 });
contribution.index({ published: 1, createdAt: -1, _id: -1 });

// Keep the public reference used to hide someone so that the reader can
// undo it even after the original post or reply is gone.
const hidden = new Schema({
  authorId: reference, postId: reference, replyId: Schema.Types.ObjectId
}, { _id: false });

const preferences = new Schema({
  userId: { ...reference, unique: true },
  people: [Schema.Types.ObjectId],
  topics: [String],
  bookmarks: [Schema.Types.ObjectId],
  muted: [hidden],
  blocked: [hidden]
});
preferences.index({ 'blocked.authorId': 1 });

module.exports = {
  ForumPost: mongoose.model('ForumPost', contribution),
  ForumReader: mongoose.model('ForumReader', preferences)
};
