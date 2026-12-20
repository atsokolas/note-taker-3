#!/usr/bin/env node
/* Articles from before PDFs were read on arrival still carry the file itself,
   base64 inside the article. Each one becomes what a PDF imported today
   becomes: its words in the article, its notes as highlights. Then the file
   goes, after a verified backup of every touched article.

   node scripts/pdfs_to_text.js                                    plan only
   APPLY_PDFS_TO_TEXT=YES node scripts/pdfs_to_text.js --apply */
require('dotenv').config();
const os = require('os');
const path = require('path');
const mongoose = require('mongoose');
const { parseExportFile } = require('../server/services/import/exportFiles');
const { writeVerifiedMongoBackup, assertVerifiedBackup } = require('../server/services/mongoBackupService');

const apply = process.argv.includes('--apply');
const backupDir = process.env.NOEIS_MONGO_BACKUP_DIR || path.join(os.homedir(), '.codex', 'backups', 'noeis', 'pdfs-to-text');

const asText = async ({ name, dataUrl }) => {
  const buffer = Buffer.from(String(dataUrl).split(',').pop(), 'base64');
  const { sources: [source] = [] } = await parseExportFile({ name, buffer });
  return source || null;
};

// The article as it reads once its files are words: each PDF's text after
// whatever the article already said, and every note on it a highlight.
const converted = async (article) => {
  const read = await Promise.all(article.pdfs.map(asText));
  const unread = article.pdfs.filter((_, index) => !read[index]).map(pdf => pdf.name);
  const highlights = article.pdfs.flatMap(pdf => (pdf.annotations || [])
    .filter(note => note.text || note.note)
    .map(note => ({ _id: new mongoose.Types.ObjectId(), text: note.text || '', note: note.note || '', ...(note.page ? { page: note.page } : {}), createdAt: note.createdAt || new Date() })));
  return { id: article._id, title: article.title, content: [article.content || '', ...read.filter(Boolean).map(source => source.content)].join(''), highlights, unread, files: article.pdfs.length };
};

const main = async () => {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required (read from .env; it is never printed).');
  if (apply && process.env.APPLY_PDFS_TO_TEXT !== 'YES') throw new Error('Refusing to write. Review the plan, then set APPLY_PDFS_TO_TEXT=YES.');
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
  const { Article } = require('../server/models');
  // The schema no longer knows pdfs, so the files are read from the collection itself.
  const articles = await Article.collection.find({ 'pdfs.0': { $exists: true } }, { projection: { title: 1, content: 1, pdfs: 1 } }).toArray();
  const plan = await Promise.all(articles.map(converted));
  const words = html => String(html || '').replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length;
  const summary = plan.map(({ id, title, files, unread, highlights, content }, index) => ({ id: String(id), title, files, unread, highlights: highlights.length, wordsBefore: words(articles[index].content), wordsAfter: words(content) }));
  if (!apply) return console.log(JSON.stringify({ apply: false, plan: summary }, null, 2));
  // A file that would not read stays where it is; nothing is lost to a damaged PDF.
  const ready = plan.filter(article => !article.unread.length);
  if (!ready.length) return console.log(JSON.stringify({ apply: true, plan: summary, converted: 0 }, null, 2));
  const ids = ready.map(article => article.id);
  const backup = assertVerifiedBackup(await writeVerifiedMongoBackup({
    // A lean read keeps fields the schema has dropped, so the files are in the backup.
    Model: Article,
    ids, outputDir: backupDir, prefix: 'articles-with-pdfs', manifest: { collection: 'articles' }
  }), ids.length);
  for (const { id, content, highlights } of ready) {
    await Article.collection.updateOne({ _id: id }, { $set: { content }, $push: { highlights: { $each: highlights } }, $unset: { pdfs: '' } });
  }
  console.log(JSON.stringify({ apply: true, plan: summary, converted: ready.length, backup: { file: backup.filename, documents: backup.documentCount } }, null, 2));
};

main()
  .catch((error) => { console.error(String(error?.message || error)); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
