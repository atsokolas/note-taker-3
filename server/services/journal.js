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

const handOf = (req = requests.getStore()) => {
  const token = req?.agentToken;
  if (token) return { kind: 'agent', agent: token.label || token.runtime || 'agent', tokenId: token.id || null };
  return { kind: req?.user ? 'reader' : 'noeis' };
};

const idOf = (value) => (mongoose.isValidObjectId(value) && typeof value !== 'number' ? String(value) : '');

/** @param {any} doc @param {string | ((doc: any) => string)} kind @param {'create' | 'update' | 'delete'} op */
const write = (doc, kind, op) => {
  const userId = idOf(doc?.userId);
  const id = idOf(doc?._id);
  if (!userId || !id) return;
  Journal.create({ userId, ref: `${typeof kind === 'function' ? kind(doc) : kind}:${id}`, op, hand: handOf() })
    .catch(error => console.warn('[journal] line not written', String(error?.message || error).slice(0, 120)));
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
const fromFilter = (/** @type {any} */ query) => {
  const filter = query.getFilter();
  return Object.fromEntries(['_id', 'userId', 'knowledgeContext'].map(key => [key, named(filter, key)]));
};

/** @param {import('mongoose').Schema<any>} schema @param {string | ((doc: any) => string)} kind */
function journaled(schema, kind) {
  schema.pre('save', function rememberNew() { this.$locals.journalNew = this.isNew; });
  schema.post('save', doc => write(doc, kind, doc.$locals.journalNew ? 'create' : 'update'));
  schema.post('insertMany', (/** @type {any} */ docs) => docs.forEach((/** @type {any} */ doc) => write(doc, kind, 'create')));
  schema.post(['findOneAndUpdate', 'findOneAndReplace'], doc => write(doc, kind, 'update'));
  schema.post('findOneAndDelete', doc => write(doc, kind, 'delete'));
  schema.post('updateOne', { document: false, query: true }, function (/** @type {any} */ result) {
    if (result?.matchedCount) write(fromFilter(this), kind, 'update');
  });
  schema.post('deleteOne', { document: false, query: true }, function (/** @type {any} */ result) {
    if (result?.deletedCount) write(fromFilter(this), kind, 'delete');
  });
  schema.post('deleteOne', { document: true, query: false }, doc => write(doc, kind, 'delete'));
}

const KINDS = ['article', 'note', 'work_note', 'page', 'question', 'connection'];

/* What changed after `after` (a line's id), oldest first, `limit` at most.
   Work notes are listed only to a hand that may open Work. */
const changesAfter = async ({ userId, after = '', limit = 200, work = false }) => {
  const lines = await Journal.find({
    userId,
    ...(idOf(after) ? { _id: { $gt: after } } : {}),
    ...(work ? {} : { ref: { $not: /^work_note:/ } })
  }).sort({ _id: 1 }).limit(limit).lean();
  return lines.map(line => ({ id: String(line._id), ref: line.ref, op: line.op, hand: line.hand, at: line.at }));
};

module.exports = { journaled, journalRequests, changesAfter, handOf, KINDS };
