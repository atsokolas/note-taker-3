#!/usr/bin/env node
/* Would the sealed guess have known you? Replays it on pieces you have
   already marked: for each, the guess sees only the marks you made elsewhere
   before your first mark there, then is scored against what you marked.
   Three random sentences of the same piece are the bar it has to clear.

   Read-only: nothing is written to the database. It does spend one model
   call per piece (--pieces, 20 by default).

     MONGODB_URI=... ANTHROPIC_API_KEY=... node scripts/seal_backtest.js --email you@example.com [--pieces 20] */
require('dotenv').config();
const mongoose = require('mongoose');
const { LINES, KNOWN_MARKS, guessLines, sameLine, tasteOf } = require('../server/services/seal');

const arg = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : fallback;
};
const DRAWS = 200;

const sentencesOf = html => String(html).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
  .split(/(?<=[.!?]["”’)]?)\s+(?=[A-Z“"])/).filter(line => line.length > 30);
const hitsOf = (lines, marks) => lines.filter(line => marks.some(mark => sameLine(mark, line))).length;
const chance = (sentences, marks) => {
  let hits = 0;
  for (let draw = 0; draw < DRAWS; draw += 1) {
    const picked = [...sentences].sort(() => Math.random() - 0.5).slice(0, LINES);
    hits += hitsOf(picked, marks);
  }
  return hits / DRAWS;
};

(async () => {
  const email = arg('email');
  if (!email) throw new Error('Name the reader: --email you@example.com');
  mongoose.set('autoIndex', false);
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false, readPreference: 'secondaryPreferred' });
  const { Article, User } = require('../server/models');
  const user = await User.findOne({ email: email.toLowerCase() }).select('_id').lean();
  if (!user) throw new Error('No reader with that email.');
  const pieces = await Article.find({ userId: user._id, [`highlights.${LINES - 1}`]: { $exists: true }, content: { $type: 'string', $ne: '' } })
    .select('title content highlights.text highlights.createdAt').sort({ updatedAt: -1 }).limit(Number(arg('pieces', 20))).lean();

  const rows = [];
  for (const piece of pieces) {
    const marks = piece.highlights.map(mark => mark.text).filter(Boolean);
    const first = new Date(Math.min(...piece.highlights.map(mark => new Date(mark.createdAt).getTime() || Date.now())));
    const taste = await tasteOf({ Article, userId: user._id, besides: piece._id, before: first });
    if (taste.length < KNOWN_MARKS) continue;
    const lines = await guessLines({ body: piece.content, marks: taste }).catch(() => []);
    if (!lines.length) continue;
    rows.push({ title: piece.title.slice(0, 60), guessed: hitsOf(lines, marks), chance: chance(sentencesOf(piece.content), marks), marks: marks.length });
    console.log(`${rows.at(-1).guessed}/${LINES}  (chance ${rows.at(-1).chance.toFixed(2)})  ${rows.at(-1).title}`);
  }
  const mean = key => rows.reduce((sum, row) => sum + row[key], 0) / Math.max(1, rows.length);
  console.log(JSON.stringify({
    pieces: rows.length,
    hitsPerSeal: Number(mean('guessed').toFixed(2)),
    chancePerSeal: Number(mean('chance').toFixed(2)),
    sealsWithAHit: rows.filter(row => row.guessed).length
  }, null, 2));
})()
  .catch(error => { console.error(error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
