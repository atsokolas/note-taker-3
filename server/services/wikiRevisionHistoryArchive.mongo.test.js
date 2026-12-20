const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const express = require('express');
const { randomBytes } = require('node:crypto');
const { SNAPSHOT_PAYLOAD, packSnapshots } = require('./wikiRevisionSnapshotPayload');
const { restorePageSnapshot, snapshotPage, snapshotContentHash } = require('./wikiRevisionService');
const { WikiRevision: ProductionWikiRevision } = require('../models/wiki');
const {
  FIELD,
  archiveUpdate,
  packRevisionHistories,
  revisionHistoryArchivePlugin
} = require('./wikiRevisionHistoryArchive');

async function checkCompressedRoutes(WikiRevision) {
  const userId = new mongoose.Types.ObjectId();
  const pageId = new mongoose.Types.ObjectId();
  const candidateId = new mongoose.Types.ObjectId();
  const doc = text => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
  const shared = {
    _id: pageId, userId, title: 'Shared fixture', slug: 'share-proof', pageType: 'repo',
    visibility: 'shared', status: 'published', body: doc('Current'),
    externalWatches: { githubRepo: { owner: 'example', repo: 'fixture', publishedHeadSha: 'new-head' } },
    claims: [], sourceRefs: [],
    aiState: { candidateStatus: 'awaiting_maintenance_acceptance', maintenanceCandidateRevisionId: String(candidateId) }
  };
  const before = { ...shared, title: 'Restore checkpoint', body: doc('Restore this text'), plainText: 'Restore this text' };
  const after = { ...shared, title: 'Candidate checkpoint', body: doc('Review this text'), plainText: 'Review this text' };
  const repeated = randomBytes(32).toString('hex').repeat(5000);
  before.claims = [{ claimId: 'claim-1', text: 'Prior claim', history: [{ text: repeated }] }];
  after.claims = [{ claimId: 'claim-1', text: 'Changed claim', history: [{ text: repeated }] }];
  const row = {
    _id: candidateId, userId, pageId, promotionStatus: 'candidate', reason: 'agent_candidate',
    before, after, createdAt: new Date('2026-08-01'), updatedAt: new Date('2026-08-01')
  };
  await WikiRevision.collection.insertOne(row);

  const baseline = { pageId, userId, revisionId: candidateId, publicEligible: true,
    headSha: 'old-head', owner: 'example', repo: 'fixture', claims: [], sourceRefs: [] };
  const run = { pageId, userId, metadata: { comparisons: [{
    pageId, revisionId: candidateId, outcome: 'rejected', candidateHeadSha: 'candidate-head', counts: { changed: 1 }
  }] } };
  const query = value => ({ select: () => query(value), sort: () => query(value), limit: () => query(value), lean: async () => value });
  let owned = { ...shared, save: async () => {} };
  const router = express.Router();
  const deps = {
    WikiRevision, WikiPage: { findOne: () => query(shared) },
    WikiMaintenanceRun: { find: () => query([run]) }, WikiRepoBaseline: { findOne: () => query(baseline) },
    findOwnedPage: async () => owned, syncPageGraph: async () => {},
    restorePageSnapshot, evaluateWikiArticleQuality: () => ({ ok: true }),
    EVENT_NAMES: { WIKI_DRAFT_GENERATED: 'wiki_draft_generated' }, trackWikiEvent: () => {},
    publicComparisonCache: { get: () => null, set: () => {} },
    wikiAuth: (req, _res, next) => { req.user = { id: userId }; next(); }
  };
  require('../routes/wiki/sharingRoutes')(router, deps);
  require('../routes/wiki/researchRoutes')(router, deps);
  require('../routes/wiki/maintenanceRoutes')(router, deps);
  const app = express().use(router);
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const get = async (path, method = 'GET') => {
    const result = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method });
    const body = await result.json();
    assert.equal(result.status, 200, JSON.stringify(body).slice(0, 300));
    return body;
  };
  const paths = {
    compare: '/api/public/wiki/pages/share-proof/comparison',
    review: `/api/wiki/pages/${pageId}/research-candidate`,
    restore: `/api/wiki/pages/${pageId}/revisions/latest/restore`
  };
  const enabled = process.env.WIKI_SNAPSHOT_COMPRESSION_ENABLED;
  try {
    const comparison = await get(paths.compare);
    const review = await get(paths.review);
    assert.deepEqual(review.candidate.body, after.body);
    const restored = await get(paths.restore, 'POST');
    assert.deepEqual(restored.page.body, before.body);
    assert.equal(restored.restoredRevisionId, String(candidateId));
    await WikiRevision.collection.deleteMany({ pageId, _id: { $ne: candidateId } });
    owned = { ...shared, save: async () => {} };

    const legacy = await WikiRevision.collection.findOne({ _id: candidateId });
    const { packed } = packSnapshots(legacy);
    await WikiRevision.collection.replaceOne({ _id: candidateId }, packed);
    assert.deepEqual(await get(paths.compare), comparison);
    assert.deepEqual(await get(paths.review), review);
    assert.deepEqual(await get(paths.restore, 'POST'), restored);
    const projected = await WikiRevision.findById(candidateId).select('before.claims.text after.plainText -_id').lean();
    assert.deepEqual(projected, { before: { claims: [{ text: 'Prior claim' }] }, after: { plainText: after.plainText } });
    const metadata = await WikiRevision.findById(candidateId).select('reason -_id').lean();
    assert.deepEqual(metadata, { reason: 'agent_candidate' });

    process.env.WIKI_SNAPSHOT_COMPRESSION_ENABLED = 'true';
    const created = await WikiRevision.create({ userId, pageId, before, after });
    assert.deepEqual(created.toObject().before, before);
    const stored = await WikiRevision.collection.findOne({ _id: created._id, after: { $ne: null } });
    assert(stored[SNAPSHOT_PAYLOAD], 'new revisions use full payloads after the reader rollout');
    assert.deepEqual((await WikiRevision.findById(created._id).lean()).after, after);
    const hydrated = await WikiRevision.findById(created._id);
    hydrated.summary = 'metadata changed';
    await hydrated.save();
    assert.deepEqual((await WikiRevision.collection.findOne({ _id: created._id })).after, { packed: true });
    await WikiRevision.updateOne({ _id: created._id }, { $set: { before: null, after: null } });
    assert.equal((await WikiRevision.collection.findOne({ _id: created._id }))[SNAPSHOT_PAYLOAD], undefined);

    const current = snapshotPage(shared);
    const active = await WikiRevision.create({
      userId, pageId, before: current, after, reason: 'agent_candidate', actorType: 'agent',
      promotionStatus: 'candidate', sourceVersion: { trustedHeadHash: snapshotContentHash(current) }
    });
    assert((await WikiRevision.collection.findOne({ _id: active._id }))[SNAPSHOT_PAYLOAD]);
    owned = { ...shared, aiState: { ...shared.aiState, maintenanceCandidateRevisionId: String(active._id) }, save: async () => {} };
    const accepted = await get(paths.review + '/accept', 'POST');
    assert.deepEqual(accepted.page.body, after.body);
    const promoted = await WikiRevision.findById(active._id).lean();
    assert.equal(promoted.promotionStatus, 'promoted');
    assert.deepEqual(promoted.after, after);
  } finally {
    if (enabled === undefined) delete process.env.WIKI_SNAPSHOT_COMPRESSION_ENABLED;
    else process.env.WIKI_SNAPSHOT_COMPRESSION_ENABLED = enabled;
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

async function run() {
  // An in-memory server: never the application's URI.
  const memory = await MongoMemoryServer.create();
  await mongoose.connect(memory.getUri());
  const schema = new mongoose.Schema({
    before: Object, after: Object, summary: String, userId: mongoose.Types.ObjectId,
    pageId: mongoose.Types.ObjectId, promotionStatus: String, reason: String
  }, { timestamps: true });
  schema.plugin(revisionHistoryArchivePlugin);
  const Model = mongoose.model('ArchiveAcceptance', schema);
  const original = { _id: new mongoose.Types.ObjectId(), summary: 'metadata',
    before: { secret: 'private', claims: [{ claimId: 'one', support: 'partial', history: [{ at: new Date(), event: 'created' }] }] },
    after: { plainText: 'article', claims: [{ claimId: 'one', support: 'supported', history: [{ event: 'updated', text: 'private history' }] }] } };
  await Model.collection.insertOne(original);
  await Model.collection.updateOne({ _id: original._id }, archiveUpdate(original, packRevisionHistories(original)));
  assert.equal(JSON.stringify(await Model.findById(original._id).lean()), JSON.stringify(original));
  try {
    assert.deepEqual(await Model.findById(original._id).lean(), original);
    const doc = await Model.findById(original._id);
    assert.deepEqual(doc.toObject(), original);
    doc.summary = 'metadata changed';
    await doc.save();
    const stored = await Model.collection.findOne({ _id: original._id });
    assert(stored[FIELD]);
    assert.equal(stored.before.claims[0].history, null, 'metadata save must not re-inflate histories');
    const projected = await Model.findById(original._id).select('after.claims.support -_id').lean();
    assert.deepEqual(projected, { after: { claims: [{ support: 'supported' }] } });
    let wireProjection;
    mongoose.set('debug', (collection, method, query, options) => {
      if (method === 'findOne') wireProjection = options?.projection;
    });
    await Model.findById(original._id).select('after.plainText -_id').lean();
    mongoose.set('debug', false);
    assert.deepEqual(wireProjection, { 'after.plainText': 1, _id: 0, [SNAPSHOT_PAYLOAD]: 1 }, 'summary reads skip the legacy claim-history archive');
    const nested = await Model.findById(original._id).select('before.claims.history.event -_id').lean();
    assert.deepEqual(nested, { before: { claims: [{ history: [{ event: 'created' }] }] } });
    const metadata = await Model.findById(original._id).select('summary -_id').lean();
    assert.deepEqual(metadata, { summary: 'metadata changed' });
    assert.deepEqual(await Model.findById(original._id).select('_id').lean(), { _id: original._id });
    const excluded = await Model.findById(original._id).select('-before -after.claims.history -_id -updatedAt').lean();
    assert.deepEqual(excluded, { summary: 'metadata changed', after: { plainText: 'article', claims: [{ claimId: 'one', support: 'supported' }] } });
    assert.equal((await Model.findOne({ 'after.plainText': 'article' }).lean()).after.claims[0].history[0].event, 'updated');
    doc.before = { changed: true };
    await assert.rejects(doc.save(), /immutable/);
    await assert.rejects(Model.updateOne({ _id: original._id }, { $set: { 'after.claims': [] } }), /immutable/);
    const changed = await Model.findOneAndUpdate({ _id: original._id }, { $set: { summary: 'returned safely' } }, { new: true }).lean();
    assert.deepEqual(changed.after, original.after);
    assert.equal(changed[FIELD], undefined);
    const ordinary = { ...original, _id: new mongoose.Types.ObjectId() };
    await Model.collection.insertOne(ordinary);
    for (const projection of [{ before: 1 }, { 'after.claims.support': 1, _id: 0 },
      { before: 0, 'after.claims.history': 0 }, { summary: 1 }, { _id: 1 }]) {
      const expected = await Model.collection.findOne({ _id: ordinary._id }, { projection });
      assert.deepEqual(await Model.findById(ordinary._id).select(projection).lean(), expected);
    }
    await Model.updateOne({ _id: original._id }, { $set: { before: null, after: null } });
    assert.equal((await Model.collection.findOne({ _id: original._id }))[FIELD], undefined);
    await checkCompressedRoutes(ProductionWikiRevision);
    console.log('archive Mongo acceptance passed: full/lean/projections/privacy/save/query/prune');
  } finally {
    await mongoose.disconnect();
    await memory.stop();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; mongoose.disconnect(); });
