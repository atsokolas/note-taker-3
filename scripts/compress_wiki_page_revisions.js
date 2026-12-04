#!/usr/bin/env node
// Operator-only. Dry run by default. Apply only after the reader is deployed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const readline = require('node:readline');
const { createGunzip } = require('node:zlib');
const { EJSON, serialize } = require('bson');
const mongoose = require('mongoose');
const { FIELD, unpackRevisionHistories } = require('../server/services/wikiRevisionHistoryArchive');
const { SNAPSHOT_PAYLOAD, packSnapshots, unpackSnapshots } = require('../server/services/wikiRevisionSnapshotPayload');
const { assertVerifiedBackup, writeVerifiedMongoBackup } = require('../server/services/mongoBackupService');
const { readStorageMetrics } = require('../server/services/wikiStorageGovernorService');

mongoose.set('autoIndex', false);
mongoose.set('autoCreate', false);
const { WikiRevision } = require('../server/models');
const policyId = 'automatic-snapshots-v1';
const json = value => EJSON.stringify(value, { relaxed: false });
const hasSameSnapshots = (left, right) => serialize({ before: left.before, after: left.after })
  .equals(serialize({ before: right.before, after: right.after }));
const exactField = (row, field) => Object.hasOwn(row, field) ? { $eq: row[field] } : { $exists: false };

async function verifyRawBackup(backup, plan) {
  const expected = new Map(plan.map(({ row }) => [String(row._id), json(row)]));
  const lines = readline.createInterface({
    input: fs.createReadStream(backup.filename).pipe(createGunzip()), crlfDelay: Infinity
  });
  for await (const line of lines) {
    const record = JSON.parse(line);
    if (record.type !== 'document') continue;
    const id = record.document._id.$oid;
    assert.equal(JSON.stringify(record.document), expected.get(id), 'Exact raw backup comparison failed');
    expected.delete(id);
  }
  assert.equal(expected.size, 0, 'Backups must cover every selected revision');
}

async function main() {
  const pageId = process.env.NOEIS_WIKI_PAGE_ID;
  const envFile = process.env.NOEIS_ENV_FILE;
  assert(mongoose.isObjectIdOrHexString(pageId) && envFile, 'NOEIS_WIKI_PAGE_ID and NOEIS_ENV_FILE required');
  const apply = process.argv.includes('--apply');
  const { MONGODB_URI } = require('dotenv').parse(fs.readFileSync(envFile));
  if (apply) {
    const response = await fetch('https://note-taker-3-unrg.onrender.com/api/version', { signal: AbortSignal.timeout(12000) });
    assert(response.ok, 'Production API version unavailable');
    const { commit } = await response.json();
    assert(process.env.NOEIS_READER_COMMIT && commit === process.env.NOEIS_READER_COMMIT,
      'Production must report the verified snapshot-reader commit');
  }

  await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  const db = mongoose.connection.db;
  const collection = db.collection('wikirevisions');
  const id = new mongoose.Types.ObjectId(pageId);
  const page = await db.collection('wikipages').findOne({ _id: id }, { projection: { userId: 1, visibility: 1 } });
  assert(page, 'Target page missing');
  const scope = { pageId: id, userId: page.userId };
  const state = () => db.collection('wikistoragestate').findOne({ _id: policyId }, { projection: {
    backgroundPaused: 1, status: 1, lastCompletedAt: 1, logicalBytes: 1
  } });
  const beforeState = await state();
  if (apply) assert.equal(beforeState?.backgroundPaused, true, 'Wiki storage governor must be paused before backfill');
  const groupBytes = async () => (await collection.aggregate([
    { $match: scope }, { $group: { _id: null, logicalBytes: { $sum: { $bsonSize: '$$ROOT' } }, count: { $sum: 1 } } }
  ]).next());
  const before = await readStorageMetrics(db);
  const beforePage = await groupBytes();

  const plan = [];
  const filter = { ...scope, [SNAPSHOT_PAYLOAD]: { $exists: false }, snapshotPrunedAt: null, snapshotUnchanged: { $ne: true } };
  for await (const row of collection.find(filter, { batchSize: 3 })) {
    const decoded = unpackRevisionHistories(row);
    const result = packSnapshots(row, decoded);
    if (!result) continue;
    assert(hasSameSnapshots(decoded, unpackSnapshots(result.packed[SNAPSHOT_PAYLOAD])), 'Snapshot codec round trip failed');
    plan.push({ row, decoded, ...result });
  }
  const estimatedSavings = plan.reduce((sum, { savedBytes }) => sum + savedBytes, 0);
  console.log(JSON.stringify({ apply, pageId, beforePage, before, beforeState, candidates: plan.length, estimatedSavings }));
  if (!apply || !plan.length) return;

  const outputDir = path.join(os.homedir(), '.codex', 'backups', 'noeis', 'wiki-storage', new Date().toISOString().slice(0, 10));
  const backup = await writeVerifiedMongoBackup({
    // Keep the on-disk BSON representation, including legacy archives.
    Model: { find: () => ({ lean: () => plan.map(({ row }) => row) }) },
    ids: plan.map(({ row }) => String(row._id)), outputDir, prefix: 'wiki-snapshots-' + pageId,
    manifest: { collection: 'wikirevisions', pageId }
  });
  assertVerifiedBackup(backup, plan.length);
  await verifyRawBackup(backup, plan);
  console.log(JSON.stringify({ backup }));

  for (const [index, { row, decoded, packed }] of plan.entries()) {
    const update = await collection.updateOne({
      ...filter, _id: row._id, updatedAt: exactField(row, 'updatedAt'),
      before: exactField(row, 'before'), after: exactField(row, 'after'), [FIELD]: exactField(row, FIELD)
    }, {
      $set: { before: packed.before, after: packed.after, [SNAPSHOT_PAYLOAD]: packed[SNAPSHOT_PAYLOAD] },
      $unset: { [FIELD]: '' }
    });
    assert.equal(update.modifiedCount, 1, 'Concurrent revision change. Backfill stopped; verified rows are safe to skip on retry.');
    const readable = await WikiRevision.findById(row._id).lean();
    assert(hasSameSnapshots(decoded, readable), 'Application readback lost snapshot information');
    if ((index + 1) % 6 === 0 || index + 1 === plan.length) console.log(JSON.stringify({ verifiedRows: index + 1 }));
  }
  const afterPage = await groupBytes();
  const after = await readStorageMetrics(db);
  const afterState = await state();
  assert.equal(afterPage.count, beforePage.count, 'Revision count changed unexpectedly');
  console.log(JSON.stringify({
    afterPage, after, afterState, pageSavings: beforePage.logicalBytes - afterPage.logicalBytes,
    clusterSavings: before.logicalBytes - after.logicalBytes
  }));
}

main().catch(error => {
  console.error(error.name + ': ' + error.message);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
