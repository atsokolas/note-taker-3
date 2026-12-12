const { Types } = require('mongoose');
const { buildMixedLibraryRelevancePage } = require('./libraryMixedSourceService');
const { feedFolderIdsFrom, rankFeedTopics } = require('../lib/feedHome');

const visibleArticleQuery = (userId, includeSuppressed) => (
  includeSuppressed
    ? { userId }
    : {
      userId,
      hiddenFromHome: { $ne: true },
      debugOnly: { $ne: true },
      archived: { $ne: true }
    }
);

const count = async (Article, query) => (
  typeof Article?.countDocuments === 'function'
    ? Article.countDocuments(query)
    : 0
);

const PILE_SELECT = '_id title url author siteName placement placementAt createdAt updatedAt evergreen evergreenAt';

const findPile = async (Article, query, direction) => {
  if (typeof Article?.find !== 'function') return [];
  let cursor = Article.find(query);
  if (cursor.select) cursor = cursor.select(PILE_SELECT);
  if (cursor.sort) cursor = cursor.sort({ placementAt: direction, createdAt: direction });
  if (cursor.lean) cursor = cursor.lean();
  const rows = await cursor;
  return (Array.isArray(rows) ? rows : []).map((row) => (
    row?.toObject ? row.toObject({ virtuals: false }) : row
  ));
};

const feedArrivals = async (Article, query, feedFolderIds) => {
  if (!feedFolderIds.length || typeof Article?.aggregate !== 'function') return [];
  return Article.aggregate([
    {
      $match: {
        ...query,
        // Mongoose casts find/count filters but leaves aggregation stages unchanged.
        userId: new Types.ObjectId(query.userId),
        folder: { $in: feedFolderIds }
      }
    },
    {
      $group: {
        _id: '$folder',
        count: { $sum: 1 },
        arrivedAt: { $max: { $ifNull: ['$updatedAt', '$createdAt'] } }
      }
    }
  ]);
};

const buildLibraryShelvesProjection = async ({
  userId,
  models = {},
  getFoldersWithCounts,
  includeSuppressed = false,
  navigationOnly = false
} = {}) => {
  const { Article } = models;
  const visibleQuery = visibleArticleQuery(userId, includeSuppressed);
  const unparked = { ...visibleQuery, placement: { $nin: ['later', 'setAside'] } };
  // A source without a folder cannot belong to a feed. Count it alongside the tree.
  const [rows, unfiledArticles] = await Promise.all([
    typeof getFoldersWithCounts === 'function' ? getFoldersWithCounts(userId) : [],
    count(Article, { ...unparked, folder: null })
  ]);
  const folders = Array.isArray(rows) ? rows : [];
  const feedFolderIds = feedFolderIdsFrom(folders);
  const topics = feedArrivals(Article, unparked, feedFolderIds)
    .then(arrivals => rankFeedTopics(folders, arrivals));
  if (navigationOnly) return { folders, counts: { unfiledArticles }, feedTopics: await topics };

  const imboxQuery = feedFolderIds.length ? { ...unparked, folder: { $nin: feedFolderIds } } : unparked;
  const [feedTopics, rawArticles, visibleArticles, keptArticles, laterPile, setAsidePile, ordinaryVisibleArticles] = await Promise.all([
    topics,
    count(Article, { userId }),
    count(Article, imboxQuery),
    count(Article, { ...visibleQuery, evergreen: true }),
    findPile(Article, { ...visibleQuery, placement: 'later' }, 1),
    findPile(Article, { ...visibleQuery, placement: 'setAside' }, -1),
    count(Article, visibleArticleQuery(userId, false))
  ]);

  return {
    folders,
    counts: {
      articles: visibleArticles,
      rawArticles,
      unfiledArticles,
      keptArticles,
      laterArticles: laterPile.length,
      setAsideArticles: setAsidePile.length,
      suppressedArticles: Math.max(0, rawArticles - ordinaryVisibleArticles)
    },
    piles: { later: laterPile, setAside: setAsidePile },
    feedTopics
  };
};

const buildLibraryRoomProjection = async ({
  userId,
  models = {},
  getFoldersWithCounts,
  view = 'recent',
  limit = 40,
  includeSuppressed = false
} = {}) => {
  const [relevance, shelves] = await Promise.all([
    buildMixedLibraryRelevancePage({
      userId,
      models,
      view,
      limit,
      includeSuppressed
    }),
    buildLibraryShelvesProjection({
      userId,
      models,
      getFoldersWithCounts,
      includeSuppressed
    })
  ]);
  return { ...relevance, shelves };
};

module.exports = {
  buildLibraryRoomProjection,
  buildLibraryShelvesProjection,
  visibleArticleQuery
};
