const { BOOK_URL } = require('./import/exportFiles');
const { readingMinutes, lengthProjection, TONIGHT_MINUTES } = require('./nightstand');
const { FINISHED, readWriters, writerView, siteOf } = require('./writerArchive');

const SAW_DAYS = 30;
const DAY = 86400000;
const visible = { archived: { $ne: true }, hiddenFromHome: { $ne: true }, debugOnly: { $ne: true } };
const id = value => String(value);
const date = value => new Date(value || 0).getTime();

const fields = {
  title: 1, author: 1, siteName: 1, url: 1, createdAt: 1, placement: 1, placementAt: 1,
  placementReason: 1, readingClosedAt: 1, finishedOn: 1, 'pencil.agent': 1, 'importMeta.provider': 1,
  'importMeta.importSessionId': 1, length: lengthProjection, page: { $arrayElemAt: ['$highlights.page', -1] },
  lastMark: { $max: '$highlights.createdAt' }
};
const savedBy = row => row.pencil && 'Saved by ' + (row.pencil.agent || 'an agent');
const source = (row, place) => {
  const book = BOOK_URL.test(row.url);
  const ratio = place?.ratio || 0;
  const minutes = !book && row.length ? readingMinutes(row.length) : null;
  return {
    id: id(row._id), title: row.title, book, page: row.page, ratio,
    minutes, left: minutes && ratio ? Math.max(1, Math.ceil(minutes * (1 - ratio))) : null,
    by: row.author || savedBy(row) || row.siteName || siteOf(row.url), reason: row.placementReason
  };
};

const byPlace = rows => new Map(rows.map(place => [id(place.articleId), place]));
const placesFor = (ArticleReadingState, userId, filter = {}) =>
  ArticleReadingState.find({ userId, ...filter }).select('articleId ratio visitedAt').lean().exec();

const readingList = async ({ Article, ArticleReadingState, Writer, User }, userId, now = Date.now()) => {
  const since = new Date(now - SAW_DAYS * DAY);
  const positions = placesFor(ArticleReadingState, userId, { ratio: { $gt: 0 } });
  const [places, volumes, account] = await Promise.all([
    positions,
    readWriters({ Writer, Article, ArticleReadingState, userId, positions }),
    User.findById(userId).select('readingOrder declinedWriterSites').lean()
  ]);
  const rows = await Article.aggregate([
    { $match: { userId, ...visible, finishedOn: { $in: [null, ''] }, $or: [
      { placement: { $in: ['later', 'setAside'] } },
      { createdAt: { $gte: since } },
      { _id: { $in: places.filter(p => p.ratio > 0 && p.ratio < FINISHED).map(p => p.articleId) } },
      { url: BOOK_URL, 'highlights.page': { $exists: true } }
    ] } },
    { $project: { ...fields, folder: 1 } },
    { $lookup: { from: 'folders', localField: 'folder', foreignField: '_id', pipeline: [
      { $match: { userId, asFeed: true } }, { $project: { name: 1 } }
    ], as: 'feed' } }
  ]).option({ maxTimeMS: 10000 });
  const byArticle = byPlace(places);
  const bound = new Set();
  const ribbons = new Set();
  for (const { writer } of volumes) {
    const currentPiece = writer.pieces[writer.ribbon];
    if (currentPiece?.articleId && !currentPiece.readAt) ribbons.add(id(currentPiece.articleId));
    for (const piece of writer.pieces) {
      if (piece.articleId) bound.add(id(piece.articleId));
    }
  }
  const current = new Map();
  const reading = [], next = [], saw = [];
  for (const row of rows) {
    const place = byArticle.get(id(row._id));
    const item = source(row, place);
    if ((bound.has(item.id) && !ribbons.has(item.id)) || item.ratio >= FINISHED || (row.readingClosedAt && date(row.readingClosedAt) >= date(place?.visitedAt))) continue;
    if (item.ratio > 0 || (item.book && (item.page || row.url.startsWith('import://book/')))) {
      item.at = place?.visitedAt || row.lastMark || row.createdAt;
      current.set(item.id, item);
      reading.push(item);
    } else if (bound.has(item.id)) continue;
    else if (['later', 'setAside'].includes(row.placement)) {
      next.push({ ...item, at: row.placementAt || row.createdAt });
    } else if (!item.book && !row.lastMark && row.createdAt >= since && !row.placementAt) {
      const provider = row.importMeta?.provider;
      const via = row.pencil ? savedBy(row)
        : row.feed[0] ? 'New from ' + row.feed[0].name
        : provider === 'url' ? 'Pasted link' : item.by || 'Saved link';
      saw.push({ ...item, via, at: row.createdAt, age: (now - date(row.createdAt)) / (SAW_DAYS * DAY) });
    }
  }
  const finished = [];
  for (const volume of volumes) {
    const writer = writerView(volume);
    const piece = writer.current;
    if (writer.done || !piece) { finished.push({ id: writer._id, name: writer.name }); continue; }
    const active = current.get(id(piece.articleId));
    if (active) active.writer = writer;
    else next.push({ id: id(writer._id), title: piece.title, minutes: piece.minutes, by: writer.name, writer, at: writer.foundAt });
  }
  const order = new Map((account?.readingOrder || []).map((key, i) => [id(key), i]));
  const rank = item => order.get(item.id) ?? order.size;
  next.sort((a, b) => rank(a) - rank(b) || date(a.at) - date(b.at) || a.id.localeCompare(b.id));
  reading.sort((a, b) => date(b.at) - date(a.at));
  saw.sort((a, b) => date(b.at) - date(a.at));
  const invitation = secondSave(rows, saw[0], current, [...(account?.declinedWriterSites || []), ...volumes.map(v => v.writer.site)]);
  return { reading, next, saw, finished, invitation, shortMinutes: TONIGHT_MINUTES, sawDays: SAW_DAYS };
};

// Only deliberate saves count. Two posts from a feed or a batch of agent finds are not a request.
const secondSave = (rows, newest, current, ignored) => {
  if (!newest) return null;
  const human = rows.filter(r => !r.pencil && !r.feed.length && !r.readingClosedAt && !r.importMeta?.importSessionId);
  const latest = human.find(row => id(row._id) === newest.id);
  if (!latest) return null;
  const site = siteOf(latest.url);
  if (!site || ignored.includes(site)) return null;
  const pair = human.filter(row => siteOf(row.url) === site);
  if (pair.length !== 2 || new Set(pair.map(row => row.author?.trim().toLowerCase()).filter(Boolean)).size > 1) return null;
  const other = pair.find(row => row !== latest);
  return { site, name: latest.author || other.author || site, other: other.title, title: latest.title, started: current.has(id(other._id)) };
};

const questionSources = async ({ Article, Question, ArticleReadingState }, userId, ids) => {
  const questions = await Question.find({ userId, ...visible, _id: { $in: ids } })
    .select('blocks.articleId blocks.highlightId linkedHighlightId linkedHighlightIds inquiry.run.passages.articleId').lean();
  const refs = questions.map(q => ({
    id: id(q._id),
    articles: [...(q.blocks || []).map(b => b.articleId), ...(q.inquiry?.run?.passages || []).map(p => p.articleId)].filter(Boolean).map(id),
    marks: [q.linkedHighlightId, ...(q.linkedHighlightIds || []), ...(q.blocks || []).map(b => b.highlightId)].filter(Boolean).map(id)
  }));
  const asIds = values => [...new Set(values)].filter(v => /^[a-f\d]{24}$/i.test(v)).map(v => new Article.base.Types.ObjectId(v));
  const articles = asIds(refs.flatMap(ref => ref.articles));
  const marks = asIds(refs.flatMap(ref => ref.marks));
  if (!articles.length && !marks.length) return {};
  const rows = await Article.aggregate([
    { $match: { userId, ...visible, $or: [{ _id: { $in: articles } }, { 'highlights._id': { $in: marks } }] } },
    { $project: { ...fields, matches: { $setIntersection: [{ $ifNull: ['$highlights._id', []] }, marks] } } }
  ]).option({ maxTimeMS: 5000 });
  const places = byPlace(await placesFor(ArticleReadingState, userId, { articleId: { $in: rows.map(r => r._id) } }));
  return Object.fromEntries(refs.map(ref => [ref.id, rows
    .filter(row => ref.articles.includes(id(row._id)) || row.matches.some(mark => ref.marks.includes(id(mark))))
    .map(row => source(row, places.get(id(row._id))))]));
};

module.exports = { readingList, questionSources };
