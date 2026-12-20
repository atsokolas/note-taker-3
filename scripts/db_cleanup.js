#!/usr/bin/env node
/* Two production cleanups Athan approved on 2026-12-20, dry run unless told:

   1. Copies of one URL. A reader holding a URL more than once keeps the
      unique {url, userId} index from building, so a URL can be saved twice
      again. The fullest copy stays. The others give it the marks it lacks and
      are put away pointing at it (mergedInto, archived, hidden), as the shelf
      puts away a second copy of a book, with a #copy- suffix on their URL so
      the index can build. Nothing is deleted.
   2. Indexes the code no longer declares. Dropped, after their definitions
      are written beside the backup so any one can be built again.

   Every touched article is backed up, verified, before anything changes.
   Wiki history has its own tool: npm run wiki:storage.

   node scripts/db_cleanup.js                    plan only
   APPLY_DB_CLEANUP=YES node scripts/db_cleanup.js --apply */
require('dotenv').config();
const fs = require('fs');
const os = require('os');
const path = require('path');
const mongoose = require('mongoose');
const { writeVerifiedMongoBackup, assertVerifiedBackup } = require('../server/services/mongoBackupService');

const apply = process.argv.includes('--apply');
const backupDir = process.env.NOEIS_MONGO_BACKUP_DIR || path.join(os.homedir(), '.codex', 'backups', 'noeis', 'db-cleanup');

// A mark is the same mark whatever copy it sits in: its passage, or its note.
const sameMark = mark => `${String(mark.text || '').trim()}\n${String(mark.note || '').trim()}`;

const copiesOfOneUrl = async (Article) => {
  const groups = await Article.aggregate([
    { $group: { _id: { userId: '$userId', url: '$url' }, ids: { $push: '$_id' }, n: { $sum: 1 } } },
    { $match: { n: { $gt: 1 } } }
  ]);
  return Promise.all(groups.map(async ({ _id: { userId, url }, ids }) => {
    const copies = await Article.find({ _id: { $in: ids } }).select('title archived mergedInto highlights content createdAt').lean();
    // The fullest copy stays: one not put away, then the most marks, then the most text, then the oldest.
    const [kept, ...rest] = copies.sort((a, b) => (Number(Boolean(a.archived || a.mergedInto)) - Number(Boolean(b.archived || b.mergedInto)))
      || ((b.highlights?.length || 0) - (a.highlights?.length || 0))
      || ((b.content?.length || 0) - (a.content?.length || 0))
      || (a.createdAt - b.createdAt));
    const held = new Set((kept.highlights || []).map(sameMark));
    const moving = rest.flatMap(copy => (copy.highlights || []).filter(mark => {
      const key = sameMark(mark);
      if (held.has(key)) return false;
      held.add(key);
      return true;
    }));
    return { userId: String(userId), url, kept: String(kept._id), keptTitle: kept.title, putAway: rest.map(copy => String(copy._id)), moving };
  }));
};

const staleIndexes = async () => (await Promise.all(mongoose.modelNames().map(async (name) => {
  const Model = mongoose.model(name);
  const { toDrop = [] } = await Model.diffIndexes().catch(() => ({ toDrop: [] }));
  if (!toDrop.length) return null;
  const specs = await Model.collection.indexes();
  return { model: name, collection: Model.collection.collectionName, drop: specs.filter(spec => toDrop.includes(spec.name)) };
}))).filter(Boolean);

const main = async () => {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required (read from .env; it is never printed).');
  if (apply && process.env.APPLY_DB_CLEANUP !== 'YES') throw new Error('Refusing to write. Review the plan, then set APPLY_DB_CLEANUP=YES.');
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  const { Article } = require('../server/models');
  require('../server/models/chatgptOAuthModels');
  require('../server/models/authoredExploration');
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });

  const merges = await copiesOfOneUrl(Article);
  const indexes = await staleIndexes();
  const plan = {
    copies: merges.map(({ moving, ...merge }) => ({ ...merge, marksMoving: moving.length })),
    indexes: indexes.map(({ model, drop }) => ({ model, drop: drop.map(spec => spec.name) }))
  };
  if (!apply) return console.log(JSON.stringify({ apply: false, plan }, null, 2));

  const touched = merges.flatMap(merge => [merge.kept, ...merge.putAway]);
  const backup = touched.length
    ? assertVerifiedBackup(await writeVerifiedMongoBackup({ Model: Article, ids: touched, outputDir: backupDir, prefix: 'articles-before-merge', manifest: { collection: 'articles' } }), touched.length)
    : null;
  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  const indexFile = path.join(backupDir, `indexes-before-drop-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(indexFile, JSON.stringify(indexes, null, 2), { mode: 0o600 });

  for (const { kept, putAway, moving } of merges) {
    if (moving.length) {
      await Article.updateOne({ _id: kept, 'highlights._id': { $nin: moving.map(mark => mark._id) } }, { $push: { highlights: { $each: moving } } });
    }
    for (const id of putAway) {
      const { url } = /** @type {any} */ (await Article.findById(id).select('url').lean());
      await Article.updateOne({ _id: id }, {
        $pull: { highlights: { _id: { $in: moving.map(mark => mark._id) } } },
        $set: { mergedInto: kept, archived: true, hiddenFromHome: true, url: `${url}#copy-${id}` }
      });
    }
  }
  const dropped = [];
  for (const { collection, drop } of indexes) {
    for (const spec of drop) {
      await mongoose.connection.db.collection(collection).dropIndex(spec.name);
      dropped.push(`${collection}.${spec.name}`);
    }
  }
  // With the copies put away, the unique index the code declares can build.
  await Article.collection.createIndex({ url: 1, userId: 1 }, { unique: true });
  console.log(JSON.stringify({ apply: true, plan, backup: backup && { file: backup.filename, documents: backup.documentCount }, indexFile, dropped, built: 'articles.url_1_userId_1' }, null, 2));
};

main()
  .catch((error) => { console.error(String(error?.message || error)); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
