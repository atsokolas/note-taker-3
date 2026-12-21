#!/usr/bin/env node
/* One-off: does Atlas Search find a reader's passage better than the Mongo
   text index recall uses today? Known-item test: for sampled highlights, a
   short query built from the highlight's own words must bring back its
   article. Prints only numbers, never library text.

   node scripts/recall_search_compare.js                 compare (reads only)
   APPLY_RECALL_SEARCH_INDEX=YES node … --create-index   add the search index
   APPLY_RECALL_SEARCH_INDEX=YES node … --drop-index     remove it */
require('dotenv').config();
const mongoose = require('mongoose');
const { __testables: { queryTerms } } = require('../server/services/agentRetrieval');

const INDEX = 'recall_compare';
const K = 40;           // recall's candidates per model
const SAMPLE = 80;
const definition = {
  mappings: {
    dynamic: false,
    fields: {
      userId: { type: 'objectId' },
      title: { type: 'string', analyzer: 'lucene.english' },
      content: { type: 'string', analyzer: 'lucene.english' },
      highlights: { type: 'document', fields: { text: { type: 'string', analyzer: 'lucene.english' }, note: { type: 'string', analyzer: 'lucene.english' } } }
    }
  }
};

let seed = 20261221;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (list, n) => [...list].sort(() => random() - 0.5).slice(0, n);
const plain = text => String(text || '').replace(/<[^>]*>/g, ' ');
const swap = word => word.slice(0, 2) + word[3] + word[2] + word.slice(4);
const inflect = word => (word.endsWith('s') ? word.slice(0, -1) : word.endsWith('ing') ? word.slice(0, -3) : `${word}s`);
const allWords = text => [...new Set(String(text).toLowerCase().match(/[a-z][a-z'-]{3,}/g) || [])];

const main = async () => {
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
  const articles = mongoose.connection.db.collection('articles');
  const apply = process.env.APPLY_RECALL_SEARCH_INDEX === 'YES';
  if (process.argv.includes('--create-index') || process.argv.includes('--drop-index')) {
    if (!apply) throw new Error('Set APPLY_RECALL_SEARCH_INDEX=YES to change production.');
    if (process.argv.includes('--drop-index')) await articles.dropSearchIndex(INDEX);
    else await articles.createSearchIndex({ name: INDEX, definition });
    console.log(await articles.listSearchIndexes().toArray().then(rows => rows.map(({ name, status, queryable }) => ({ name, status, queryable }))));
    return mongoose.disconnect();
  }

  const [{ _id: userId }] = await articles.aggregate([{ $group: { _id: '$userId', n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 1 }]).toArray();
  const library = await articles.find({ userId }, { projection: { title: 1, content: 1, highlights: 1 } }).toArray();
  const df = new Map();
  library.forEach(article => allWords(`${article.title} ${plain(article.content)} ${(article.highlights || []).map(h => `${h.text} ${h.note || ''}`).join(' ')}`)
    .forEach(term => df.set(term, (df.get(term) || 0) + 1)));

  const marks = library.flatMap(article => (article.highlights || [])
    .filter(h => String(h.text || '').split(/\s+/).length >= 12)
    .map(h => ({ articleId: String(article._id), words: allWords(h.text).filter(w => w.length >= 5 && (df.get(w) || 0) >= 2 && df.get(w) <= 60 && queryTerms(w).length) })))
    .filter(mark => mark.words.length >= 3);
  const sample = pick(marks, SAMPLE).map(mark => ({ ...mark, words: pick(mark.words, 3) }));

  const viaText = async q => (await articles.find({ userId, $text: { $search: q } }, { projection: { score: { $meta: 'textScore' } } })
    .sort({ score: { $meta: 'textScore' } }).limit(K).toArray()).map(row => String(row._id));
  const viaSearch = fuzzy => async q => (await articles.aggregate([
    { $search: { index: INDEX, compound: { filter: [{ equals: { path: 'userId', value: userId } }], should: [{ text: { query: q, path: ['title', 'content', 'highlights.text', 'highlights.note'], ...(fuzzy ? { fuzzy: { maxEdits: 1, prefixLength: 2 } } : {}) } }], minimumShouldMatch: 1 } } },
    { $limit: K }, { $project: { _id: 1 } }
  ]).toArray()).map(row => String(row._id));

  const engines = { text: viaText, search: viaSearch(false), searchFuzzy: viaSearch(true) };
  const shapes = {
    exact: words => words.join(' '),
    inflected: words => [inflect(words[0]), ...words.slice(1)].join(' '),
    typo: words => [swap(words[0]), ...words.slice(1)].join(' ')
  };
  const report = { reader: 'largest library', articles: library.length, queries: sample.length, k: K };
  for (const [shape, build] of Object.entries(shapes)) {
    for (const [engine, run] of Object.entries(engines)) {
      let found = 0; let top10 = 0; let rr = 0; const ms = [];
      for (const mark of sample) {
        const started = Date.now();
        const ids = await run(build(mark.words));
        ms.push(Date.now() - started);
        const rank = ids.indexOf(mark.articleId);
        if (rank >= 0) { found += 1; rr += 1 / (rank + 1); if (rank < 10) top10 += 1; }
      }
      ms.sort((a, b) => a - b);
      report[`${shape}/${engine}`] = { recallAt40: +(found / sample.length).toFixed(2), recallAt10: +(top10 / sample.length).toFixed(2), mrr: +(rr / sample.length).toFixed(3), medianMs: ms[ms.length >> 1] };
    }
  }
  console.log(JSON.stringify(report, null, 2));
  await mongoose.disconnect();
};

main().catch(error => { console.error(error.message); process.exitCode = 1; mongoose.disconnect(); });
