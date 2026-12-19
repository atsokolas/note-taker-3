const express = require('express');
const { stripTags, visibleFragment } = require('../services/readableArticle');
const plainTextFrom = (value) => stripTags(value).replace(/\s+/g, ' ').trim();
const { projectReadingPlace } = require('./articleReadingStateRoutes');
const { readingMinutes, lengthProjection } = require('../services/nightstand');
const { manualPlacement } = require('../services/readingList');
const { BOOK_URL } = require('../services/import/exportFiles');
const { forNowIds } = require('../services/home');
const PREVIEW_LENGTH = 280;
const MATCH_CONTEXT = 70;
// A bounded slice of the saved source, never a reader open or a visit.
const OPENING_SLICE = 4096;
const openingProjection = { $substrCP: [{ $ifNull: ['$content', ''] }, 0, OPENING_SLICE] };
const openingOf = (content = '') => {
  try {
    const html = visibleFragment(String(content || '').slice(0, OPENING_SLICE));
    const lines = stripTags(html).split(/\n+/).map(line => line.trim());
    return (lines.find(line => line.length >= 16) || lines[0] || '').slice(0, PREVIEW_LENGTH);
  } catch (_) {
    // An invalid numeric HTML entity must not hide the rest of the shelf.
    return '';
  }
};
const excerpt = (text, query = '') => {
  const value = plainTextFrom(text || '');
  const found = query ? value.toLowerCase().indexOf(query.toLowerCase()) : 0;
  const start = Math.max(0, found - MATCH_CONTEXT);
  return `${start ? '…' : ''}${value.slice(start, start + PREVIEW_LENGTH)}${value.length > start + PREVIEW_LENGTH ? '…' : ''}`;
};
const personalTrace = (article) => {
  const highlights = article.highlights || [];
  const note = article.lastNotedHighlight || [...highlights]
    .reverse()
    .find((item) => String(item.note || '').trim());
  if (note)
    return {
      kind: 'thought',
      text: String(note.note).slice(0, PREVIEW_LENGTH),
      passage: String(note.text || '').slice(0, PREVIEW_LENGTH),
      highlightId: String(note._id),
      anchor: note.anchor
    };
  if (article.readingState)
    return {
      kind: 'continue',
      text: article.readingState.anchor.text.slice(0, PREVIEW_LENGTH)
    };
  const marked = article.lastHighlight || highlights[highlights.length - 1];
  return marked
    ? {
        kind: 'passage',
        text: String(marked.text || '').slice(0, PREVIEW_LENGTH),
        highlightId: String(marked._id),
        anchor: marked.anchor
      }
    : null;
};

const traceSummariesFor = async (Article, match) => {
  if (typeof Article?.aggregate !== 'function') return [];
  let aggregation = Article.aggregate([
    { $match: match },
    {
      $project: {
        lastHighlight: { $arrayElemAt: ['$highlights', -1] },
        lastNotedHighlight: {
          $arrayElemAt: [
            {
              $filter: {
                input: { $ifNull: ['$highlights', []] },
                as: 'highlight',
                cond: {
                  $regexMatch: {
                    input: { $ifNull: ['$$highlight.note', ''] },
                    regex: /\S/
                  }
                }
              }
            },
            -1
          ]
        }
      }
    }
  ]);
  if (aggregation?.option) aggregation = aggregation.option({ maxTimeMS: 10000 });
  return aggregation;
};
const searchMatch = (article, query) => {
  if (!query) return null;
  const has = (value) =>
    String(value || '')
      .toLowerCase()
      .includes(query.toLowerCase());
  if (has(article.title)) return { kind: 'title', text: article.title };
  const note = (article.highlights || []).find((item) => has(item.note));
  if (note)
    return {
      kind: 'thought',
      text: excerpt(note.note, query),
      passage: String(note.text || '').slice(0, PREVIEW_LENGTH),
      highlightId: String(note._id),
      anchor: note.anchor
    };
  const highlight = (article.highlights || []).find((item) => has(item.text));
  if (highlight)
    return {
      kind: 'passage',
      text: excerpt(highlight.text, query),
      highlightId: String(highlight._id),
      anchor: highlight.anchor
    };
  if (has(plainTextFrom(article.content || '')))
    return { kind: 'body', text: excerpt(article.content, query), query };
  const record = [article.author, article.siteName, article.url]
    .filter(Boolean)
    .join(' · ');
  return has(record) ? { kind: 'record', text: record } : null;
};

const buildLibraryCollectionRouter = ({
  auth,
  humanOnly,
  mongoose,
  Article,
  ArticleReadingState
}) => {
  const router = express.Router();
  router.get('/api/library/collection/traces', auth, humanOnly, async (req, res) => {
    const ids = [...new Set(String(req.query.ids || '').split(',').map(value => value.trim()).filter(Boolean))];
    if (!ids.length || ids.length > 100 || ids.some(id => !mongoose.isValidObjectId(id))) {
      return res.sendStatus(400);
    }
    try {
      const userId = new mongoose.Types.ObjectId(req.user.id);
      const rows = await traceSummariesFor(Article, {
        userId,
        _id: { $in: ids.map(id => new mongoose.Types.ObjectId(id)) }
      });
      return res
        .set('Cache-Control', 'no-store')
        .json({
          traces: rows.map(row => ({
            articleId: String(row._id),
            trace: personalTrace(row)
          })).filter(row => row.trace)
        });
    } catch (_) {
      return res.status(503).json({ error: 'Personal traces could not load.' });
    }
  });

  router.get('/api/library/collection', auth, humanOnly, async (req, res) => {
    const {
      scope = 'all',
      folderId = '',
      query = '',
      sort = 'recent',
      offset = '0',
      limit = '40',
      showSuppressed = '0'
    } = req.query;
    if (
      typeof scope !== 'string' || typeof sort !== 'string' ||
      ![
        'all',
        'folder',
        'unfiled',
        'later',
        'set-aside',
        'kept',
        'feed',
        'pencil',
        'for-now',
        'underneath'
      ].includes(scope) ||
      !['recent', 'oldest', 'title'].includes(sort) ||
      typeof query !== 'string' ||
      query.length > 200 ||
      !Number.isSafeInteger(Number(offset)) ||
      Number(offset) < 0 ||
      Number(offset) > 100000 ||
      !Number.isInteger(Number(limit)) ||
      Number(limit) < 1 ||
      Number(limit) > 100 ||
      (['folder', 'feed'].includes(scope) &&
        !mongoose.isValidObjectId(folderId))
    )
      return res.sendStatus(400);
    try {
      const userId = new mongoose.Types.ObjectId(req.user.id);
      const match = { userId };
      if (showSuppressed !== '1')
        Object.assign(match, {
          archived: { $ne: true },
          debugOnly: { $ne: true },
          hiddenFromHome: { $ne: true }
        });
      if (['folder', 'feed'].includes(scope))
        match.folder = new mongoose.Types.ObjectId(folderId);
      if (scope === 'unfiled') match.folder = null;
      if (scope === 'later') match.placement = 'later';
      if (scope === 'set-aside') match.placement = 'setAside';
      if (scope === 'kept') match.evergreen = true;
      // For now is Home's fortnight; Underneath is everything that sank out of it.
      if (scope === 'for-now' || scope === 'underneath') {
        const recent = await forNowIds({ Article, ArticleReadingState, userId, now: Date.now() });
        if (scope === 'for-now') match._id = { $in: recent };
        else match.$and = [{ $or: [{ _id: { $nin: recent } }, { readingClosedAt: { $ne: null } }] }];
      }
      // The agent shelf is an additional view; attribution does not hide articles.
      if (scope === 'pencil') match.pencil = { $ne: null };
      const needle = query.replace(/\s+/g, ' ').trim();
      const ordering =
        sort === 'title'
          ? { title: 1, _id: 1 }
          : {
              createdAt: sort === 'oldest' ? 1 : -1,
              _id: sort === 'oldest' ? 1 : -1
            };
      const metadata = ['title', 'url', 'author', 'siteName', 'createdAt', 'folder', 'evergreen', 'placement', 'placementAt', 'placementReason', 'pencil'];
      const metadataSelection = Object.fromEntries(metadata.map((field) => [field, 1]));
      // Sizing an article walks its entire body. Only the Nightstand plans by minutes.
      if (scope === 'later' || req.query.includeMinutes !== '0') Object.assign(metadataSelection, { length: lengthProjection });
      const start = Number(offset);
      const pageSize = Number(limit);
      let total, rows;
      if (needle) {
        // Search the owned corpus, not the loaded page. Streaming keeps the
        // working set bounded and validates matches against visible text,
        // including phrases spanning HTML tags, before counting or paginating.
        total = 0;
        rows = [];
        const cursor = Article.find(match)
          .select({ ...metadataSelection, content: 1, highlights: 1 })
          .sort(ordering)
          .maxTimeMS(10000)
          .lean()
          .cursor();
        try {
          for await (const row of cursor) {
            const hit = searchMatch(row, needle);
            if (!hit) continue;
            if (total >= start && rows.length < pageSize)
              rows.push({ ...row, hit });
            total += 1;
          }
        } finally {
          await cursor.close();
        }
        if (rows.length) {
          const [, places] = await Promise.all([
            Article.populate(rows, { path: 'folder', select: 'name asFeed', match: { userId } }),
            ArticleReadingState.find({ userId, articleId: { $in: rows.map(row => row._id) } }).lean()
          ]);
          const byId = new Map(places.map(place => [String(place.articleId), place]));
          for (const row of rows) row.readingState = byId.get(String(row._id));
        }
      } else {
        // Browsing needs only a next page. Keep exact counts for existing clients.
        const includeTotal = req.query.includeTotal !== '0';
        const ownedLookup = (model, localField, foreignField, as, projection) => ({
          $lookup: {
            from: model.collection.name, localField, foreignField, as,
            pipeline: [{ $match: { userId } }, { $project: projection }]
          }
        });
        [total, rows] = await Promise.all([
          includeTotal ? Article.countDocuments(match).maxTimeMS(10000) : null,
          Article.aggregate([
            { $match: match },
            { $sort: ordering },
            { $skip: start },
            { $limit: includeTotal ? pageSize : pageSize + 1 },
            { $project: {
              ...metadataSelection,
              opening: openingProjection,
              hasHighlights: { $gt: [{ $size: { $ifNull: ['$highlights', []] } }, 0] }
            } },
            ownedLookup(mongoose.model('Folder'), 'folder', '_id', 'folder', { name: 1, asFeed: 1 }),
            ownedLookup(ArticleReadingState, '_id', 'articleId', 'readingState', {
              _id: 0, anchor: 1, ratio: 1, visitedAt: 1
            }),
            { $set: { folder: { $first: '$folder' }, readingState: { $first: '$readingState' } } }
          ]).option({ maxTimeMS: 10000 })
        ]);
      }
      const hasMore = total === null ? rows.length > pageSize : start + rows.length < total;
      const items = rows.slice(0, pageSize).map((row) => {
        const readingState = projectReadingPlace(row.readingState);
        const withPlace = { ...row, readingState };
        return {
          _id: String(row._id),
          title: row.title,
          url: row.url,
          book: BOOK_URL.test(row.url),
          author: row.author,
          siteName: row.siteName,
          createdAt: row.createdAt,
          folder: row.folder || null,
          evergreen: Boolean(row.evergreen),
          placement: row.placement || 'stream',
          readingPlacement: manualPlacement(row, readingState),
          placementAt: row.placementAt || null,
          placementReason: row.placementReason || '',
          pencil: row.pencil || null,
          minutes: row.length == null ? undefined : readingMinutes(row.length),
          hasHighlights: row.hasHighlights ?? Boolean(row.highlights?.length),
          opening: openingOf(needle ? row.content : row.opening),
          readingState,
          trace: personalTrace(withPlace),
          match: row.hit || null
        };
      });
      res
        .set('Cache-Control', 'no-store')
        .json({
          items,
          total,
          nextOffset: hasMore ? start + items.length : null,
          coverage: 'saved-corpus',
          query: needle
        });
    } catch (_) {
      res
        .status(503)
        .json({ error: 'Your collection could not load. Please retry.' });
    }
  });
  return router;
};
module.exports = { buildLibraryCollectionRouter, personalTrace, searchMatch };
