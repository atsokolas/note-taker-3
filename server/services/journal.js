/* The journal: one line for every change to what a reader keeps, in the
   order it happened, with whose hand made it. Agents, `noeis sync` and other
   devices ask it "what changed after the last line I saw" instead of listing
   everything again. A model joins by taking the plugin with its kind; no route
   has to remember to write a line.

   A line names the record (`article:<id>`), never its words: the reader asks
   for the record itself, through the routes that already decide what each
   hand may see. Lines are written after the change and never fail it. */
const { AsyncLocalStorage } = require('node:async_hooks');
const mongoose = require('mongoose');
const { Journal } = require('../models/journal');

/** @type {AsyncLocalStorage<any>} */
const requests = new AsyncLocalStorage();

// Mounted first, so the plugin can see who is asking once auth has run.
/** @type {import('../types/request').Handler} */
const journalRequests = (req, _res, next) => requests.run(req, next);

// The reader sees Work; an agent only with the work scope.
const mayReadWork = req => !req.agentToken || (req.agentToken.scopes || []).includes('work');

const handOf = (req = requests.getStore()) => {
  const token = req?.agentToken;
  if (token) return { kind: 'agent', agent: token.label || token.runtime || 'agent', tokenId: token.id || null };
  return { kind: req?.user ? 'reader' : 'noeis' };
};

const idOf = (value) => (mongoose.isValidObjectId(value) && typeof value !== 'number' ? String(value) : '');

/* A line is written after its change. Inside a transaction it is written in
   the same session, so it commits or rolls back with the change (and the
   hook waits for it); otherwise it is sent without waiting and a failure
   never costs the reader their write. */
/** @param {any} record @param {string | ((doc: any) => string)} kind @param {'create' | 'update' | 'delete'} op @param {any} hand @param {any} [session] */
const write = (record, kind, op, hand, session) => {
  const userId = idOf(record?.userId);
  const id = idOf(record?._id);
  if (!userId || !id) return undefined;
  const line = { userId, ref: `${typeof kind === 'function' ? kind(record) : kind}:${id}`, op, hand: hand || handOf() };
  if (session?.inTransaction?.()) return Journal.create([line], { session });
  Journal.create(line).catch(error => console.warn('[journal] line not written', String(error?.message || error).slice(0, 120)));
  return undefined;
};

/* A query write names its record in the filter, perhaps inside the $and a
   scoping hook wrapped it in. One that names many (updateMany, deleteMany)
   is a sweep, and sweeps are not journaled. */
const named = (/** @type {any} */ filter, /** @type {string} */ key) => {
  if (!filter || typeof filter !== 'object') return undefined;
  if (filter[key] !== undefined) return filter[key];
  for (const part of filter.$and || []) {
    const found = named(part, key);
    if (found !== undefined) return found;
  }
  return undefined;
};
const FIELDS = ['_id', 'userId', 'knowledgeContext'];
// What the record returned says, filled in from the filter where a projection left it out.
const recordOf = (/** @type {any} */ query, /** @type {any} */ doc) => Object.fromEntries(
  FIELDS.map(key => [key, doc?.[key] ?? named(query.getFilter(), key)])
);
const sessionOf = (/** @type {any} */ query) => query.getOptions().session;
const QUERY_WRITES = ['findOneAndUpdate', 'findOneAndReplace', 'findOneAndDelete', 'updateOne', 'deleteOne'];

/** @param {import('mongoose').Schema<any>} schema @param {string | ((doc: any) => string)} kind */
function journaled(schema, kind) {
  /* Whose hand is read before the write leaves for Mongo: the driver can
     answer in another async context, where the request is no longer known. */
  schema.pre('save', function rememberHand() { this.$locals.journal = { isNew: this.isNew, hand: handOf() }; });
  schema.pre('deleteOne', { document: true, query: false }, function rememberHand() { this.$locals.journal = { hand: handOf() }; });
  QUERY_WRITES.forEach(op => schema.pre(/** @type {any} */ (op), function rememberHand() { /** @type {any} */ (this).$journalHand = handOf(); }));

  schema.post('save', (/** @type {any} */ doc) => write(doc, kind, doc.$locals.journal?.isNew ? 'create' : 'update', doc.$locals.journal?.hand, doc.$session()));
  schema.post('insertMany', (/** @type {any} */ docs) => Promise.all(docs.map((/** @type {any} */ doc) => write(doc, kind, 'create', handOf(), doc.$session()))));
  schema.post(['findOneAndUpdate', 'findOneAndReplace'], function (/** @type {any} */ doc) {
    if (doc) return write(recordOf(this, doc), kind, 'update', /** @type {any} */ (this).$journalHand, sessionOf(this));
    return undefined;
  });
  schema.post('findOneAndDelete', function (/** @type {any} */ doc) {
    if (doc) return write(recordOf(this, doc), kind, 'delete', /** @type {any} */ (this).$journalHand, sessionOf(this));
    return undefined;
  });
  schema.post('updateOne', { document: false, query: true }, function (/** @type {any} */ result) {
    if (result?.matchedCount) return write(recordOf(this, null), kind, 'update', /** @type {any} */ (this).$journalHand, sessionOf(this));
    return undefined;
  });
  schema.post('deleteOne', { document: false, query: true }, function (/** @type {any} */ result) {
    if (result?.deletedCount) return write(recordOf(this, null), kind, 'delete', /** @type {any} */ (this).$journalHand, sessionOf(this));
    return undefined;
  });
  schema.post('deleteOne', { document: true, query: false }, (/** @type {any} */ doc) => write(doc, kind, 'delete', doc.$locals.journal?.hand, doc.$session()));
}

/* A line is served once it has settled: its id is taken when it is made,
   but a line made a moment earlier can land a moment later (a slow insert,
   a transaction still committing). Holding back the last few seconds means
   a reader who moves past an id never moves past a line still landing. */
const SETTLE_MS = 10_000;

/* What changed after `after` (a line's id), oldest first, `limit` at most.
   Work notes are listed only to a hand that may open Work. */
const changesAfter = async ({ userId, after = '', limit = 200, work = false, now = Date.now() }) => {
  const settled = mongoose.Types.ObjectId.createFromTime(Math.floor((now - SETTLE_MS) / 1000));
  const lines = await Journal.find({
    userId,
    _id: { $lt: settled, ...(idOf(after) ? { $gt: after } : {}) },
    ...(work ? {} : { ref: { $not: /^work_note:/ } })
  }).sort({ _id: 1 }).limit(limit).lean();
  return lines.map(line => ({ id: String(line._id), ref: line.ref, op: line.op, hand: line.hand, at: line.at }));
};

module.exports = { journaled, journalRequests, changesAfter, handOf, mayReadWork, SETTLE_MS };
