#!/usr/bin/env node
/* What the database actually holds, read-only: sizes per collection and index,
   indexes the code no longer declares (and ones it declares that are missing),
   how much of Article is PDFs, and the largest documents by id. Prints JSON.

   Nothing here writes. Mongoose would build every declared index on connect,
   so autoIndex and autoCreate are off, and every query is a read. */
require('dotenv').config();
const mongoose = require('mongoose');

const MB = bytes => Math.round((Number(bytes) || 0) / 1024 / 102.4) / 10;
const attempt = async (work, fallback = null) => {
  try { return await work(); } catch (error) { return fallback ?? { error: String(error?.message || error).slice(0, 160) }; }
};

const collectionSizes = async (db) => {
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map(row => row.name).sort();
  const rows = await Promise.all(names.map(async (name) => {
    const [stats] = await attempt(() => db.collection(name).aggregate([{ $collStats: { storageStats: {} } }]).toArray(), [{}]);
    const storage = stats?.storageStats || {};
    return {
      name,
      count: storage.count ?? await attempt(() => db.collection(name).estimatedDocumentCount(), null),
      dataMB: MB(storage.size),
      storageMB: MB(storage.storageSize),
      indexMB: MB(storage.totalIndexSize),
      avgDocBytes: storage.avgObjSize || null,
      indexes: Object.fromEntries(Object.entries(storage.indexSizes || {}).map(([index, bytes]) => [index, MB(bytes)]))
    };
  }));
  return rows.sort((a, b) => (b.storageMB + b.indexMB) - (a.storageMB + a.indexMB));
};

const indexDrift = async () => Object.fromEntries((await Promise.all(mongoose.modelNames().map(async (name) => {
  const diff = await attempt(() => mongoose.model(name).diffIndexes());
  if (diff?.error) return [name, diff];
  const toDrop = diff.toDrop || [];
  const toCreate = (diff.toCreate || []).map(keys => JSON.stringify(keys));
  return toDrop.length || toCreate.length ? [name, { toDrop, toCreate }] : null;
}))).filter(Boolean));

const articleWeight = async (Article) => {
  const [pdfs] = await Article.aggregate([
    { $match: { 'pdfs.0': { $exists: true } } },
    { $group: { _id: null, articles: { $sum: 1 }, files: { $sum: { $size: '$pdfs' } }, bytes: { $sum: { $bsonSize: { pdfs: '$pdfs' } } } } }
  ]);
  const [highlights] = await Article.aggregate([
    { $project: { n: { $size: { $ifNull: ['$highlights', []] } }, contentBytes: { $strLenBytes: { $ifNull: ['$content', ''] } } } },
    { $group: { _id: null, articles: { $sum: 1 }, highlights: { $sum: '$n' }, mostOnOne: { $max: '$n' }, contentBytes: { $sum: '$contentBytes' } } }
  ]);
  const largest = await Article.aggregate([
    { $project: { bytes: { $bsonSize: '$$ROOT' }, highlights: { $size: { $ifNull: ['$highlights', []] } }, pdfs: { $size: { $ifNull: ['$pdfs', []] } } } },
    { $sort: { bytes: -1 } },
    { $limit: 10 }
  ]);
  // The unique {url, userId} index cannot build while any reader holds a URL twice.
  const twice = await Article.aggregate([
    { $group: { _id: { userId: '$userId', url: '$url' }, ids: { $push: '$_id' }, n: { $sum: 1 } } },
    { $match: { n: { $gt: 1 } } },
    { $sort: { n: -1 } }
  ]);
  return {
    duplicateUrls: { groups: twice.length, extraCopies: twice.reduce((sum, row) => sum + row.n - 1, 0), sample: twice.slice(0, 10).map(row => row.ids.map(String)) },
    pdfs: { articles: pdfs?.articles || 0, files: pdfs?.files || 0, MB: MB(pdfs?.bytes) },
    articles: highlights?.articles || 0,
    highlights: highlights?.highlights || 0,
    mostHighlightsOnOneArticle: highlights?.mostOnOne || 0,
    articleTextMB: MB(highlights?.contentBytes),
    largest: largest.map(row => ({ id: String(row._id), KB: Math.round(row.bytes / 1024), highlights: row.highlights, pdfs: row.pdfs }))
  };
};

const main = async () => {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required (read from .env; it is never printed).');
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  const models = require('../server/models');
  require('../server/models/chatgptOAuthModels');
  require('../server/models/authoredExploration');
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false, readPreference: 'secondaryPreferred' });
  const db = mongoose.connection.db;
  const stats = await attempt(() => db.stats());
  const report = {
    at: new Date().toISOString(),
    database: { dataMB: MB(stats.dataSize), storageMB: MB(stats.storageSize), indexMB: MB(stats.indexSize), collections: stats.collections, indexes: stats.indexes },
    collections: await collectionSizes(db),
    indexDrift: await indexDrift(),
    article: await attempt(() => articleWeight(models.Article)),
    vectors: await attempt(() => models.VectorItem.aggregate([{ $group: { _id: '$objectType', n: { $sum: 1 } } }, { $sort: { n: -1 } }]))
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
};

main()
  .catch((error) => { console.error(String(error?.message || error)); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
