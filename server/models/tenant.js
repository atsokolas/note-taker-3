// Every record a reader owns carries userId, and every query on one must say
// whose. A route that forgets is one reader seeing another's library. A pass
// that truly spans readers (a worker, a sweep at waking) says so with
// everyReader(query); the capability lives in server memory, so no filter or
// JSON option can grant it. A record anyone may open names what opens it in
// its schema options: an address or a secret (a shared question's slug, a
// token's hashed secret) as a field, or a state such as { visibility:
// 'shared' } as values the filter must hold.
//
// Tests refuse such a query outright (NOEIS_TENANT_GUARD=throw, set by the
// server test runner). Production logs it as [tenant] until the logs run
// clean, then sets the same variable. The guard polices the server, not a
// test reading back what it stored.
const mongoose = require('mongoose');

const spanning = new WeakSet();
/** @template {WeakKey} Q @param {Q} query @returns {Q} */
const everyReader = query => { spanning.add(query); return query; };

/** @typedef {string | Record<string, unknown>} Opener */
/** @param {any} filter @returns {(opener: Opener) => boolean} */
const opens = filter => opener => (typeof opener === 'string'
  ? filter[opener] !== undefined
  : Object.entries(opener).every(([key, value]) => filter[key] === value));

/** @param {Opener[]} openers @returns {(filter: any) => boolean} */
const naming = openers => function names(filter) {
  return Boolean(filter) && typeof filter === 'object' && (
    openers.some(opens(filter))
    || (Array.isArray(filter.$and) && filter.$and.some(names))
    || (Array.isArray(filter.$or) && filter.$or.length > 0 && filter.$or.every(names)));
};

const QUERIES = ['find', 'findOne', 'countDocuments', 'distinct', 'findOneAndUpdate', 'findOneAndReplace', 'findOneAndDelete', 'updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany'];

/** @param {string} model @param {string} op */
const refuse = (model, op) => {
  const error = new Error(`${model}.${op} must name the reader (userId), or be marked everyReader().`);
  const caller = String(error.stack).split('\n').find(line => /\/server\//.test(line) && !/node_modules|models\/tenant\.js/.test(line)) || '';
  if (/\.test\.js|__tests__/.test(caller)) return;
  if (process.env.NOEIS_TENANT_GUARD === 'throw') throw error;
  console.warn(`[tenant] ${error.message} ${caller.trim()}`);
};

/** @param {mongoose.Schema<any>} schema */
function tenantGuard(schema) {
  if (!schema.path('userId')?.isRequired) return;
  const names = naming(['userId', ...(schema.get(/** @type {any} */ ('addressedBy')) || [])]);
  // First in line (kareem's unshift), so it runs before any async hook and the
  // stack still names the line that asked.
  const before = /** @type {any} */ (schema.pre.bind(schema));
  before(/** @type {any} */ (QUERIES), { document: false, query: true }, /** @this {any} */ function guard() {
    if (!spanning.has(this) && !names(this.getFilter())) refuse(this.model.modelName, this.op);
  }, undefined, true);
  before('aggregate', {}, /** @this {any} */ function guard() {
    const [first = {}] = /** @type {any[]} */ (this.pipeline());
    const filter = first.$match || first.$vectorSearch?.filter || first.$geoNear?.query;
    if (!spanning.has(this) && !names(filter)) refuse(this._model?.modelName, 'aggregate');
  }, undefined, true);
}

mongoose.plugin(tenantGuard);

module.exports = { everyReader, tenantGuard };
