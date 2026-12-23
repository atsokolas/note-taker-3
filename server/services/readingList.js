const { arrange, queueStatus } = require('./upNext');
const { BOOK_URL } = require('./import/exportFiles');
const { readingMinutes, lengthProjection, TONIGHT_MINUTES } = require('./nightstand');
const { FINISHED, readWriters, writerView, siteOf } = require('./writerArchive');

const accountFields = {
  library: 'readingOrder readingNowOrder declinedWriterSites upNext.version upNext.pins upNext.previous.agent',
  desktop: 'readingOrder readingNowOrder',
  queue: 'readingOrder upNext'
};
const SAW_DAYS = 30;
const DAY = 86400000;
const visible = { archived: { $ne: true }, hiddenFromHome: { $ne: true }, debugOnly: { $ne: true } };
const id = value => String(value);
const date = value => new Date(value || 0).getTime();

// A deliberate move wins over earlier progress. Reading further wins it back.
const hasLaterMove = (row, place) =>
  row.placement !== 'stream' && row.placementAt && date(row.placementAt) >= date(place?.visitedAt);

const manualPlacement = (row, place) => {
  if (!hasLaterMove(row, place)) return null;
  if (row.placement === 'inbox' && date(row.placementAt) < Date.now() - SAW_DAYS * DAY) return null;
  return row.placement === 'setAside' ? 'later' : row.placement;
};

const fields = {
  title: 1, author: 1, siteName: 1, url: 1, createdAt: 1, placement: 1, placementAt: 1,
  readingClosedAt: 1, length: lengthProjection, page: { $arrayElemAt: ['$highlights.page', -1] },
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
    by: row.author || row.siteName || siteOf(row.url)
  };
};

const byPlace = rows => new Map(rows.map(place => [id(place.articleId), place]));
const placesFor = (ArticleReadingState, userId, filter = {}) =>
  ArticleReadingState.find({ userId, ...filter }).select('articleId ratio visitedAt').lean().exec();

const readingList = async ({ Article, ArticleReadingState, Writer, User, Folder }, userId, now = Date.now(), view = 'library') => {
  const queueOnly = view === 'queue';
  const library = view === 'library';
  const since = new Date(now - SAW_DAYS * DAY);
  const positions = placesFor(ArticleReadingState, userId, { ratio: { $gt: 0 } });
  const [places, volumes, account, feeds] = await Promise.all([
    positions,
    readWriters({ Writer, Article, ArticleReadingState, userId, positions, saveProgress: library }),
    User.findById(userId).select(accountFields[view]).lean(),
    library ? Folder.find({ userId, asFeed: true }).select('name').lean() : []
  ]);
  const ribbonIds = volumes.map(({ writer }) => writer.pieces[writer.ribbon]?.articleId).filter(Boolean);
  /** @type {object[]} */
  const candidates = [
    { placement: { $in: ['later', 'setAside'] } },
    { _id: { $in: ribbonIds } }
  ];
  if (!queueOnly) candidates.push(
    { placement: 'reading' },
    { _id: { $in: places.filter(p => p.ratio > 0 && p.ratio < FINISHED).map(p => p.articleId) } },
    { url: BOOK_URL, 'highlights.page': { $exists: true } }
  );
  if (view === 'desktop') candidates.push({ url: BOOK_URL, createdAt: { $gte: since } });
  if (library) candidates.push({ placement: 'inbox', placementAt: { $gte: since } }, { createdAt: { $gte: since } });
  const rows = await Article.aggregate([
    { $match: { userId, ...visible, finishedOn: { $in: [null, ''] }, $or: candidates } },
    { $project: library ? { ...fields, folder: 1, 'pencil.agent': 1, 'importMeta.provider': 1, 'importMeta.importSessionId': 1 } : fields }
  ]).option({ maxTimeMS: 10000 });
  // Resolve each feed once, including when many articles share a folder.
  const feedNames = new Map(feeds.map(feed => [id(feed._id), feed.name]));
  const byArticle = byPlace(places);
  const bound = new Map();
  const ribbons = new Map();
  const finished = [];
  for (const volume of volumes) {
    for (const piece of volume.writer.pieces) {
      if (piece.articleId) bound.set(id(piece.articleId), piece.readAt || volume.writer.updatedAt);
    }
    const writer = writerView(volume);
    if (writer.done || !writer.current) finished.push({ id: writer._id, name: writer.name });
    else ribbons.set(id(writer.current.articleId || writer._id), writer);
  }

  const current = new Map();
  const reading = [], next = [], saw = [];
  for (const row of rows) {
    if (row.folder) row.feed = feedNames.get(id(row.folder));
    const key = id(row._id);
    const place = byArticle.get(key);
    const writer = ribbons.get(key);
    const chosen = hasLaterMove(row, place);
    const queued = ['later', 'setAside'].includes(row.placement);
    if (bound.has(key) && !writer && (!chosen || date(row.placementAt) <= date(bound.get(key)))) continue;
    if (writer) ribbons.delete(key);
    if (row.readingClosedAt && date(row.readingClosedAt) >= date(place?.visitedAt)) continue;
    if (place?.ratio >= FINISHED && !chosen) continue;
    const item = source(row, place?.ratio >= FINISHED ? null : place);
    if (writer) item.writer = writer;
    if ((item.ratio > 0 && !chosen) || row.placement === 'reading' ||
        (item.book && (item.page || row.url.startsWith('import://book/')))) {
      item.at = chosen ? row.placementAt : place?.visitedAt || row.lastMark || row.createdAt;
      current.set(key, item);
      reading.push(item);
    } else if (queued || (writer && row.placement !== 'inbox')) {
      next.push({ ...item, id: writer ? id(writer._id) : key, at: row.placementAt || writer?.foundAt || row.createdAt });
    } else if (library) {
      const inbox = row.placement === 'inbox';
      const at = inbox ? row.placementAt : row.createdAt;
      if (item.book || at < since || (!inbox && (row.lastMark || row.placementAt))) continue;
      const via = row.pencil ? savedBy(row)
        : row.feed ? 'New from ' + row.feed
        : row.importMeta?.provider === 'url' ? 'Pasted link' : item.by || 'Saved link';
      saw.push({ ...item, via, at, age: (now - date(at)) / (SAW_DAYS * DAY) });
    }
  }
  for (const writer of ribbons.values()) {
    const piece = writer.current;
    next.push({ id: id(writer._id), title: piece.title, minutes: piece.minutes, by: writer.name, writer, at: writer.foundAt });
  }
  const orderedNext = arrange(next, account?.readingOrder, 1);
  if (queueOnly) return { next, state: account?.upNext || {}, saved: account?.readingOrder || [] };
  const orderedReading = arrange(reading, account?.readingNowOrder, -1);
  if (!library) return { reading, next };
  saw.sort((a, b) => date(b.at) - date(a.at));
  const invitation = secondSave(rows, saw[0], current, [...(account?.declinedWriterSites || []), ...volumes.map(v => v.writer.site)]);
  return { reading, next, upNext: queueStatus(account?.upNext), saw, finished, invitation, hasOrder: orderedReading || orderedNext, shortMinutes: TONIGHT_MINUTES, sawDays: SAW_DAYS };
};

// Desktop opens one piece at a time. Its place is fetched when opened.
const DESKTOP_LANE_SIZE = 20;
const desktopReading = (reading, next) => {
  const lane = (rows, section) => rows.slice(0, DESKTOP_LANE_SIZE).map(item => ({
    _id: item.id, section, title: item.title, author: item.writer?.name || item.by,
    kind: item.book ? 'book' : item.writer && id(item.writer._id) === item.id ? 'writer' : 'article',
    minutes: item.left || item.minutes, ratio: item.ratio
  }));
  return {
    items: [...lane(reading, 'reading'), ...lane(next, 'next')],
    total: reading.length + next.length, shortMinutes: TONIGHT_MINUTES
  };
};

// Only deliberate saves count. Two posts from a feed or a batch of agent finds are not a request.
const secondSave = (rows, newest, current, ignored) => {
  if (!newest) return null;
  const human = rows.filter(r => !r.pencil && !r.feed && !r.readingClosedAt && !r.importMeta?.importSessionId);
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
    { $project: { ...fields, placementReason: 1, matches: { $setIntersection: [{ $ifNull: ['$highlights._id', []] }, marks] } } }
  ]).option({ maxTimeMS: 5000 });
  const places = byPlace(await placesFor(ArticleReadingState, userId, { articleId: { $in: rows.map(r => r._id) } }));
  return Object.fromEntries(refs.map(ref => [ref.id, rows
    .filter(row => ref.articles.includes(id(row._id)) || row.matches.some(mark => ref.marks.includes(id(mark))))
    .map(row => ({ ...source(row, places.get(id(row._id))), reason: row.placementReason }))]));
};

module.exports = { manualPlacement, readingList, desktopReading, questionSources };
