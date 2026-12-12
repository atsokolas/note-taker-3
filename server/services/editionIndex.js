const { ARRIVAL_TEXT, READER_STATUSES } = require('./editionShape');

const STAND_ORDER = { windowEnd: -1, createdAt: -1 };

// Mongo's default whitespace differs from JavaScript trim (notably BOM and NUL).
const whitespace = '\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';
const hasText = key => ({
  $ne: [{ $trim: {
    input: { $convert: { input: '$$item.' + key, to: 'string', onNull: '', onError: '' } },
    chars: whitespace
  } }, '']
});

// The inbox and index use the same eligibility fields. Only candidate links
// cross the wire so the same URL parser can decide what counts as an arrival.
const arrivals = {
  $map: {
    input: { $filter: {
      input: { $ifNull: ['$items', []] },
      as: 'item',
      cond: { $and: [
        { $not: [{ $in: ['$$item.readerState.status', READER_STATUSES] }] },
        ...ARRIVAL_TEXT.map(hasText)
      ] }
    } },
    as: 'item',
    in: '$$item.url'
  }
};

const cover = {
  $map: {
    input: { $ifNull: ['$items', []] },
    as: 'item',
    in: {
      figures: { $cond: [{ $isArray: '$$item.figures' }, { $slice: ['$$item.figures', 1] }, '$$REMOVE'] },
      plain: { $ne: [{ $ifNull: ['$$item.plain', ''] }, ''] },
      confidence: '$$item.confidence',
      passageCheck: '$$item.passageCheck',
      filedAt: '$$item.filedAt',
      readings: { $cond: [{ $isArray: '$$item.readings' },
        { $map: { input: '$$item.readings', as: 'reading', in: { filedAt: '$$reading.filedAt' } } },
        '$$REMOVE'] }
    }
  }
};

const headline = { $cond: [{ $ne: [{ $ifNull: ['$headline', ''] }, ''] }, '$headline', '$standfirst'] };

const editionIndex = (Edition, query, limit, open, depth) => {
  const covers = open === 'covers';
  const latest = { $eq: ['$_id', '$newest'] };
  const limitLabels = covers && depth > 0 && depth < limit;
  /** @type {import('mongodb').Document[]} */
  const stages = [
    { $match: { ...query, userId: Edition.castObject({ userId: query.userId }).userId } },
    { $sort: STAND_ORDER },
    { $limit: limit },
    // Drop story text and notes before sorting by paper or by date.
    { $project: {
      profile: 1, title: 1, number: 1, windowStart: 1, windowEnd: 1, createdAt: 1, updatedAt: 1,
      arrivals, ...(covers && { headline, cover })
    } }
  ];
  if (covers) {
    // Choose within this run. For equal starts the last row in stand
    // order wins. Preserve that order even when two papers share dates.
    stages.push(
      { $setWindowFields: {
        sortBy: STAND_ORDER,
        output: { position: { $sum: 1, window: { documents: ['unbounded', 'current'] } } }
      } },
      { $setWindowFields: {
        partitionBy: '$profile', sortBy: { windowStart: -1, position: -1 },
        output: { newest: { $first: '$_id' } }
      } }
    );
  }
  if (limitLabels) {
    // Rank back issues separately, keeping ties on the last visible date.
    stages.push({ $setWindowFields: {
      partitionBy: latest, sortBy: { windowStart: -1 }, output: { rank: { $rank: {} } }
    } });
  }
  if (covers) stages.push(
    { $set: {
      cover: { $cond: [latest, '$cover', '$$REMOVE'] },
      headline: limitLabels
        ? { $cond: [{ $or: [latest, { $lte: ['$rank', depth] }] }, '$headline', '$$REMOVE'] }
        : '$headline'
    } },
    { $sort: { position: 1 } },
    { $unset: ['position', 'newest', 'rank'] }
  );
  // A full batch of exactly the limit would require an empty getMore.
  return Edition.aggregate(stages).option({ batchSize: limit + 1 });
};

module.exports = { editionIndex, STAND_ORDER };
