// Every record a reader owns carries userId, and every query on one must say
// whose. A route that forgets is one reader seeing another's library. A pass
// that truly spans readers (a worker, a public page found by its slug) says so
// with everyReader(query); the capability lives in server memory, so no filter
// or JSON option can grant it.
//
// Tests refuse such a query outright (NOEIS_TENANT_GUARD=throw, set by the
// server test runner). Production logs it as [tenant] until the logs run
// clean, then sets the same variable.
const mongoose = require('mongoose');

const spanning = new WeakSet();
/** @template {WeakKey} Q @param {Q} query @returns {Q} */
const everyReader = query => { spanning.add(query); return query; };

/** @param {any} filter @returns {boolean} */
const names = filter => Boolean(filter) && typeof filter === 'object' && (
  filter.userId !== undefined
  || (Array.isArray(filter.$and) && filter.$and.some(names))
  || (Array.isArray(filter.$or) && filter.$or.length > 0 && filter.$or.every(names))
);

const QUERIES = ['find', 'findOne', 'countDocuments', 'distinct', 'findOneAndUpdate', 'findOneAndReplace', 'findOneAndDelete', 'updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany'];

/** @param {string} model @param {string} op */
const refuse = (model, op) => {
  const error = new Error(`${model}.${op} must name the reader (userId), or be marked everyReader().`);
  if (process.env.NOEIS_TENANT_GUARD === 'throw') throw error;
  console.warn(`[tenant] ${error.message}\n${String(error.stack).split('\n').slice(2, 6).join('\n')}`);
};

/** @param {mongoose.Schema<any>} schema */
function tenantGuard(schema) {
  if (!schema.path('userId')?.isRequired) return;
  schema.pre(/** @type {any} */ (QUERIES), { document: false, query: true }, /** @this {any} */ function guard() {
    if (!spanning.has(this) && !names(this.getFilter())) refuse(this.model.modelName, this.op);
  });
  schema.pre('aggregate', /** @this {any} */ function guard() {
    const [first = {}] = /** @type {any[]} */ (this.pipeline());
    const filter = first.$match || first.$vectorSearch?.filter || first.$geoNear?.query;
    if (!spanning.has(this) && !names(filter)) refuse(this._model?.modelName, 'aggregate');
  });
}

mongoose.plugin(tenantGuard);

module.exports = { everyReader, tenantGuard };
