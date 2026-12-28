const { Types } = require('mongoose');
const { everyReader } = require('../models/tenant');
const { findLibraryArticles } = require('./librarySource');
const { dailySelection, librarySource, resolvePosts } = require('./forum');
const { hashPublicEdition } = require('./editionShape');

const objectId = id => new Types.ObjectId(String(id));
const keySet = ids => new Set((ids || []).map(String));

async function readerOf({ ForumReader }, userId) {
  // Blocking excludes both sides in signed-in views. A mute only changes
  // the muting reader's view. Neither author list goes to the browser.
  const [prefs, reverse] = userId ? await Promise.all([
    ForumReader.findOne({ userId }).lean(),
    everyReader(ForumReader.find({ 'blocked.authorId': userId }).select('userId')).lean()
  ]) : [null, []];
  const muted = prefs?.muted || [], blocked = prefs?.blocked || [];
  return {
    id: userId ? objectId(userId) : null,
    following: keySet(prefs?.people),
    interests: prefs?.topics || [],
    bookmarks: keySet(prefs?.bookmarks),
    muted, blocked,
    excluded: keySet([...muted, ...blocked].map(p => p.authorId).concat(reverse.map(p => p.userId)))
  };
}

function candidates({ ForumPost }, filter, today, detail, reader) {
  // Bound the candidate window before inspecting activity. For lists only
  // one reply travels from Mongo per post, and voter ids never leave it.
  const replies = { $ifNull: ['$replies', []] };
  const voters = { $ifNull: ['$voters', []] };
  const otherReaders = { $setDifference: ['$replies.userId', ['$userId']] };
  const excluded = [...reader.excluded].map(objectId);
  return ForumPost.aggregate([
    { $match: filter },
    { $sort: today ? { 'pick.priority': 1, _id: 1 } : { createdAt: -1, _id: -1 } },
    { $limit: detail ? 1 : 200 },
    { $set: { replies: excluded.length ? { $filter: {
      input: replies, as: 'response', cond: { $not: [{ $in: ['$$response.userId', excluded] }] }
    } } : replies } },
    { $set: {
      votes: { $size: voters },
      voted: { $in: [reader.id, voters] },
      replyCount: { $size: '$replies' },
      participants: { $size: otherReaders },
      example: { $arrayElemAt: [{ $filter: {
        input: '$replies', as: 'response', cond: { $ne: ['$$response.userId', '$userId'] }
      } }, -1] }
    } },
    { $project: { voters: 0, reports: 0, ...(detail ? {} : { replies: 0 }) } }
  ]);
}

// One reader can move a post once with a vote and once by joining the
// conversation. Repeated replies and the author's own replies add nothing.
function score({ post }, now) {
  const hours = Math.max(0, now - post.createdAt) / 3600000;
  return (1 + Math.log1p(post.votes) + 0.7 * Math.log1p(Math.min(post.participants, 8))) / (hours + 6) ** 0.8;
}

// Replies created by Mongoose have ids. Use a stable address on older
// imports, assigning it in storage only if a reader acts on that reply.
const replyKey = (postId, reply) => reply._id ? String(reply._id)
  : hashPublicEdition([postId, reply.byline, reply.at, reply.body]).slice(0, 24);
const publicReply = (postId, reply) => {
  const { byline, body, url, at } = reply;
  return { id: replyKey(postId, reply), byline, body, url, at };
};

function discussion({ _id, replies }, reader) {
  const visible = keySet(replies.map(reply => replyKey(_id, reply)));
  return replies.map(reply => ({
    ...publicReply(_id, reply),
    ...(visible.has(String(reply.parentId)) ? { parentId: String(reply.parentId) } : {}),
    ...(reader.id ? { mine: String(reply.userId) === String(reader.id) } : {})
  }));
}

function alongside(entries, reader) {
  const voices = new Set(), people = [], examples = [];
  for (const { shown, post } of entries) {
    const author = String(post.userId);
    if (people.length < 5 && !voices.has(author) && author !== String(reader.id)) {
      people.push({ postId: shown.id, topic: shown.topic, byline: shown.byline, following: reader.following.has(author) });
      voices.add(author);
    }
    if (examples.length < 3 && post.example) {
      examples.push({ postId: shown.id, title: shown.title || shown.why, topic: shown.topic, ...publicReply(post._id, post.example) });
    }
  }
  return { people, examples };
}

async function feed(models, reader, { view, id, day, q, museum, topic, cursor }) {
  const today = view === 'today' && !id;
  const filter = { published: true };
  if (id) filter._id = objectId(id);
  else if (today) filter['pick.day'] = day;
  else if (view === 'mine') filter.userId = reader.id;
  else if (view === 'following') filter.userId = { $in: [...reader.following].map(objectId) };
  else if (view === 'saved') filter._id = { $in: [...reader.bookmarks].map(objectId) };
  else if (view === 'museum') filter.museum = museum;
  if (reader.excluded.size) filter.$and = [{ userId: { $nin: [...reader.excluded].map(objectId) } }];

  // Keep neighboring topics available after filtering. A distinct() on
  // stored tags would reveal topics belonging to revoked issues or pages.
  const neighborhood = !id && topic ? { ...filter } : null;
  if (neighborhood) filter.topic = topic;
  const chronological = !id && !today && view !== 'top';
  if (chronological && cursor) {
    const [stamp, lastId] = cursor.split('.');
    const createdAt = new Date(Number(stamp));
    filter.$or = [{ createdAt: { $lt: createdAt } }, { createdAt, _id: { $lt: objectId(lastId) } }];
  }
  const [rows, neighbors] = await Promise.all([
    candidates(models, filter, today, Boolean(id), reader),
    neighborhood ? models.ForumPost.find(neighborhood)
      .select('userId kind sourceId wikiGrant editionSlug itemId museum topic')
      .sort({ createdAt: -1, _id: -1 }).limit(200).lean() : []
  ]);
  const [page, nearby] = await Promise.all([
    resolvePosts(models, rows, reader.excluded),
    resolvePosts(models, neighbors, reader.excluded, false)
  ]);
  let live = page;
  if (view === 'museum') live = live.filter(({ shown }) => shown.museum === museum);
  const topics = [...new Set([...live, ...nearby]
    .filter(({ shown }) => view !== 'museum' || shown.museum === museum)
    .map(({ shown }) => shown.topic))].sort();
  if (!id && view === 'topics' && !topic) live = live.filter(({ shown }) => reader.interests.includes(shown.topic));
  if (!id && (q || view === 'search')) {
    const needle = q.toLowerCase();
    live = live.filter(({ shown: p }) => needle && [p.title, p.byline, p.passage, p.why, p.topic, p.author, p.sourceTitle]
      .some(part => part?.toLowerCase().includes(needle)));
  }
  if (today) live = dailySelection(live);
  if (view === 'top') {
    const now = Date.now();
    live.sort((a, b) => score(b, now) - score(a, now));
  }
  const entries = live.slice(0, 40);
  let nextCursor = null;
  if (chronological && (live.length > entries.length || rows.length === 200)) {
    const last = live.length > entries.length ? entries.at(-1).post : rows.at(-1);
    if (last.createdAt) nextCursor = last.createdAt.getTime() + '.' + last._id;
  }
  const urls = reader.id ? entries.map(({ shown }) => librarySource(shown).url) : [];
  const library = await findLibraryArticles({ Article: models.Article, userId: reader.id, urls });
  const posts = entries.map(({ post, shown }, index) => ({
    ...shown, votes: post.votes, replyCount: post.replyCount,
    ...(id ? { replies: discussion(post, reader) } : {}),
    ...(reader.id ? {
      mine: String(post.userId) === String(reader.id),
      following: reader.following.has(String(post.userId)),
      voted: post.voted, saved: reader.bookmarks.has(shown.id),
      libraryArticleId: library.get(urls[index])?._id
    } : {})
  }));
  return { posts, topics, interests: reader.interests, day, nextCursor, ...alongside(entries, reader) };
}

// Retrieve a name only from a still-public contribution. An unavailable
// reference can still be used to undo the preference without naming anyone.
async function hiddenPeople(models, reader) {
  const hidden = [...reader.muted, ...reader.blocked];
  const references = new Map(hidden.map(p => [String(p.authorId), p]));
  const posts = await models.ForumPost.find({
    published: true, _id: { $in: hidden.map(p => p.postId) }
  }).select('-voters -replies.body -replies.url').lean();
  const live = new Map((await resolvePosts(models, posts)).map(({ post }) => [String(post._id), post]));
  return [...references].map(([author, ref]) => {
    const post = live.get(String(ref.postId));
    const target = ref.replyId ? post?.replies.find(r => String(r._id) === String(ref.replyId)) : post;
    return {
      postId: ref.postId, replyId: ref.replyId, byline: target?.byline || 'Unavailable contributor',
      muted: reader.muted.some(p => String(p.authorId) === author),
      blocked: reader.blocked.some(p => String(p.authorId) === author)
    };
  });
}

module.exports = { feed, hiddenPeople, readerOf, replyKey };
