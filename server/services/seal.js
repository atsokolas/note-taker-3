const { chatComplete, parseStructuredText } = require('../ai/hfTextClient');
const { stripTags } = require('./readableArticle');

/* The sealed guess. When you first open a piece you have not marked, Noeis
   reads it beside the lines you have marked elsewhere and seals the three it
   expects you to mark. Nothing of the guess is shown until you break the
   seal. Then each guess is a hit or not, and each line you marked that it did
   not guess is a surprise: the record of where your reading is changing.
   The marks you had made when you broke it are kept with it, so the verdict
   never changes afterwards. */
const LINES = 3;
// A guess needs something to go on: fewer marks than this, and there is no seal.
const KNOWN_MARKS = 12;
const TASTE_MARKS = 60;
const MARK_KEPT = 400;
const BODY_KEPT = 24000;
// Two passages are the same line when most of the shorter one's words are in the other.
const SAME_LINE = 0.6;

// Text as the reader sees it: tags gone, entities decoded, quotes and spaces made plain.
const plain = (value = '') => stripTags(value)
  .replace(/[\u2018\u2019]/g, "'")
  .replace(/[\u201c\u201d]/g, '"')
  .replace(/\s+/g, ' ')
  .trim();
const wordsOf = text => new Set(plain(text).toLowerCase().match(/[\p{L}\p{N}']+/gu) || []);

const sameLine = (a, b) => {
  const [x, y] = [wordsOf(a), wordsOf(b)];
  const shorter = Math.min(x.size, y.size);
  if (!shorter) return false;
  let shared = 0;
  x.forEach(word => { if (y.has(word)) shared += 1; });
  return shared / shorter >= SAME_LINE;
};

const GUESS = [
  'You are given passages a reader has marked in what they read, and a new piece they have not read yet.',
  `Choose the ${LINES} sentences of the new piece this reader is most likely to mark.`,
  'Judge by what they have marked before: what they keep, how they like a thing said. Not by what is most important.',
  'Copy each sentence exactly as it appears in the piece, word for word.',
  'Return JSON: {"lines":["...","...","..."]}'
].join(' ');

// The lines the model expects you to mark, kept only where the piece says them word for word.
const guessLines = async ({ body, marks, complete = chatComplete }) => {
  const piece = plain(body).slice(0, BODY_KEPT);
  const completion = await complete({
    maxTokens: 600,
    temperature: 0.2,
    responseFormat: { type: 'json_object' },
    messages: [
      { role: 'system', content: GUESS },
      { role: 'user', content: JSON.stringify({ marked: marks.map(text => plain(text).slice(0, MARK_KEPT)), piece }) }
    ]
  });
  const lines = parseStructuredText(completion?.text)?.lines;
  return [...new Set((Array.isArray(lines) ? lines : []).map(plain))]
    .filter(line => line && piece.includes(line))
    .slice(0, LINES);
};

// What you marked elsewhere, newest first.
const tasteOf = ({ Article, userId, besides, before = new Date() }) => Article.aggregate([
  { $match: { userId, _id: { $ne: besides }, 'highlights.0': { $exists: true } } },
  { $unwind: '$highlights' },
  { $match: { 'highlights.text': { $type: 'string', $ne: '' }, 'highlights.createdAt': { $lt: before } } },
  { $sort: { 'highlights.createdAt': -1 } },
  { $limit: TASTE_MARKS },
  { $project: { _id: 0, text: '$highlights.text' } }
]).then(rows => rows.map(row => row.text));

/* The seal on a piece, made on its first unmarked open. A piece you have
   already marked gets none: there is nothing left to guess. */
const sealFor = async ({ Article, userId, articleId, complete }) => {
  const article = await Article.findOne({ _id: articleId, userId }).select('userId content highlights.text +seal').lean();
  if (!article) return null;
  if (article.seal || article.highlights?.length || !plain(article.content)) return article.seal || null;
  const marks = await tasteOf({ Article, userId: article.userId, besides: article._id });
  if (marks.length < KNOWN_MARKS) return null;
  const lines = await guessLines({ body: article.content, marks, complete });
  if (!lines.length) return null;
  const seal = { lines, sealedAt: new Date(), openedAt: null };
  // Two opens at once seal once: the first written stands.
  await Article.updateOne({ _id: articleId, userId, seal: { $exists: false } }, { $set: { seal } }, { timestamps: false });
  return (await Article.findOne({ _id: articleId, userId }).select('+seal').lean())?.seal || null;
};

// What a broken seal says, from the guess and the marks kept when it broke.
const readSeal = ({ lines, marked = [] }) => ({
  guesses: lines.map(text => ({ text, hit: marked.some(mark => sameLine(mark, text)) })),
  surprises: marked.filter(mark => !lines.some(line => sameLine(mark, line)))
});

// The seal as the reader may see it: when it was sealed, and only once broken, what it held.
const projectSeal = seal => seal && {
  sealedAt: seal.sealedAt,
  openedAt: seal.openedAt || null,
  ...(seal.openedAt ? readSeal(seal) : {})
};

// Breaking the seal keeps the marks made until now; a seal breaks once.
const breakSeal = async ({ Article, userId, articleId }) => {
  const article = await Article.findOne({ _id: articleId, userId }).select('+seal highlights.text').lean();
  if (!article?.seal) return null;
  if (article.seal.openedAt) return article.seal;
  const marked = (article.highlights || []).map(mark => plain(mark.text)).filter(Boolean);
  await Article.updateOne({ _id: articleId, userId, 'seal.openedAt': null }, { $set: { 'seal.openedAt': new Date(), 'seal.marked': marked } }, { timestamps: false });
  return (await Article.findOne({ _id: articleId, userId }).select('+seal').lean())?.seal || null;
};

// Every line you marked since `since` that a seal did not see coming.
const surprisesSince = async ({ Article, userId, since }) => {
  const opened = await Article.find({ userId, 'seal.openedAt': { $gte: since } }).select('+seal').lean();
  return opened.reduce((count, article) => count + readSeal(article.seal).surprises.length, 0);
};

module.exports = { LINES, KNOWN_MARKS, breakSeal, guessLines, sealFor, projectSeal, sameLine, surprisesSince, tasteOf };
