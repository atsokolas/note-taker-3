// The journal: a line for each change to what a reader keeps. See services/journal.js.
const mongoose = require('mongoose');
require('./tenant');

const KEPT_DAYS = 90;

const journalSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  // kind:id, as `article:66f…`. Never the record's words.
  ref: { type: String, required: true },
  op: { type: String, enum: ['create', 'update', 'delete'], required: true },
  // Whose hand: the reader, an agent (by its connection), or Noeis itself.
  hand: {
    _id: false,
    kind: { type: String, enum: ['reader', 'agent', 'noeis'], required: true },
    agent: String,
    tokenId: mongoose.Schema.Types.ObjectId
  },
  at: { type: Date, default: Date.now }
}, { versionKey: false });

// Read in _id order after a line the reader last saw; lines older than KEPT_DAYS go.
journalSchema.index({ userId: 1, _id: 1 });
journalSchema.index({ at: 1 }, { expireAfterSeconds: KEPT_DAYS * 24 * 60 * 60 });

const Journal = mongoose.model('Journal', journalSchema, 'journal');

module.exports = { Journal, KEPT_DAYS };
