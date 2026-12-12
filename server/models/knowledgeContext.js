// Capability stays in server memory; a JSON option or filter cannot grant Work access.
/** @type {{ keys: import('mongoose').IndexDefinition, options: import('mongoose').IndexOptions }} */
const workOperationIndex = {
  keys: { userId: 1, operationId: 1 },
  options: { unique: true, partialFilterExpression: { knowledgeContext: 'work', operationId: { $type: 'string' } } }
};
const workQueries = new WeakSet();
const trashQueries = new WeakSet();
/** @template {WeakKey} Q @param {Q} query @returns {Q} */
const inNotebookTrash = query => { trashQueries.add(query); return query; };
const personalContext = () => ({ $or: [{ knowledgeContext: 'personal' }, { knowledgeContext: { $exists: false } }] });
/** @template {WeakKey} Q @param {Q} query @returns {Q} */
const inWork = query => { workQueries.add(query); return query; };
// Keep the raw personal boundary for retention scans. A recoverable note
// still owns its references, but must not turn up in searches or editing.
const notebookScope = (/** @type {object} */ query) => workQueries.has(query)
  ? { knowledgeContext: 'work' }
  : { ...personalContext(), trashedAt: trashQueries.has(query) ? { $ne: null } : null };
/** Pipeline stages are whatever a caller wrote, so they stay untyped. @param {any[]} pipeline @param {object} scope */
function scopePipeline(pipeline, scope, filterRoot = true) {
  for (const stage of pipeline) {
    if (stage.$lookup) {
      const lookup = stage.$lookup;
      if (['notebookentries', 'notebookfolders'].includes(lookup.from)) {
        lookup.pipeline ||= [];
        scopePipeline(lookup.pipeline, scope);
      } else if (lookup.pipeline) scopePipeline(lookup.pipeline, scope, false);
    }
    if (stage.$unionWith) {
      if (typeof stage.$unionWith === 'string') stage.$unionWith = { coll: stage.$unionWith };
      if (['notebookentries', 'notebookfolders'].includes(stage.$unionWith.coll)) {
        stage.$unionWith.pipeline ||= [];
        scopePipeline(stage.$unionWith.pipeline, scope);
      } else if (stage.$unionWith.pipeline) scopePipeline(stage.$unionWith.pipeline, scope, false);
    }
    if (stage.$graphLookup && ['notebookentries', 'notebookfolders'].includes(stage.$graphLookup.from)) {
      stage.$graphLookup.restrictSearchWithMatch = { $and: [stage.$graphLookup.restrictSearchWithMatch || {}, scope] };
    }
    if (stage.$facet) Object.values(stage.$facet).forEach(branch => scopePipeline(branch, scope, false));
  }
  if (!filterRoot) return;
  const match = { $match: scope };
  if (pipeline[0]?.$geoNear || pipeline[0]?.$search) pipeline.splice(1, 0, match);
  else if (pipeline[0]?.$match?.$text) pipeline[0].$match = { $and: [pipeline[0].$match, scope] };
  else pipeline.unshift(match);
}
/** @param {import('mongoose').Schema<any>} schema */
function knowledgeContext(schema) {
  schema.add({ knowledgeContext: { type: String, enum: ['personal', 'work'], default: 'personal', immutable: true } });
  schema.pre(['find', 'findOne', 'countDocuments', 'distinct', 'findOneAndUpdate', 'findOneAndDelete', 'updateOne', 'updateMany', 'deleteOne', 'deleteMany', 'replaceOne', 'findOneAndReplace'], function () {
    this.setQuery({ $and: [this.getFilter(), notebookScope(this)] });
  });
  schema.pre('estimatedDocumentCount', function () { throw new Error('Use scoped countDocuments for notebooks.'); });
  schema.pre('aggregate', function () {
    scopePipeline(this.pipeline(), notebookScope(this));
  });
}
module.exports = { knowledgeContext, inWork, inNotebookTrash, personalContext, workOperationIndex };
