const express = require('express');
const mongoose = require('mongoose');
const { hashPublicEdition } = require('../services/editionShape');
const { visible, PASSAGE_MAX } = require('../services/museumShape');
const { dailySelection, resolvePosts, selections, sourceUrl } = require('../services/forum');
const { findLibraryArticle } = require('../services/librarySource');

const dateKey = () => new Date().toISOString().slice(0, 10);
const unavailable = res => res.status(404).json({ error: 'This contribution is unavailable.' });
const invalid = (res, error) => res.status(400).json({ error });
const text = (value, limit) => typeof value === 'string' && value.trim().length <= limit ? value.trim() : '';
const safe = fn => (req, res, next) => fn(req, res).catch(next);
const publicReply = ({ byline, body, url, at }) => ({ byline, body, url, at });

// Only a published article passage can be a quotation in Library.
// An Edition finding is commentary, even when it cites a web source.
function passageVersion(post, userId) {
  if (!userId || post.kind !== 'article' || !post.passage?.trim() || post.passage.length > PASSAGE_MAX
      || !post.byline || !post.why || post.why.length > PASSAGE_MAX || !post.url || sourceUrl(post.url) !== post.url) return undefined;
  const { id, url, title, author, passage, byline, why, createdAt } = post;
  return hashPublicEdition({ userId, id, url, title, author, passage, byline, why, createdAt });
}

async function saveSource(Article, userId, shown) {
  const url = shown.url;
  const existing = await findLibraryArticle({ Article, userId, url, restore: true });
  const copy = existing || await Article.findOneAndUpdate({ userId, url }, { $setOnInsert: {
    title: shown.sourceTitle || shown.title, author: shown.author || '',
    importMeta: { provider: 'forum', sourceUrl: url, sourceType: 'article' }
  } }, { upsert: true, new: true }).select('archived hiddenFromHome debugOnly mergedInto pencil').lean();
  if (copy.debugOnly || copy.mergedInto || copy.pencil) return null;
  if (copy.archived || copy.hiddenFromHome) {
    await Article.updateOne({ userId, _id: copy._id }, { $set: { archived: false, hiddenFromHome: false } });
  }
  return copy._id;
}

function buildForumRouter({ auth, humanOnly, models, editors = [] }) {
  const { ForumPost, ForumReader, Museum, Article, SharedEdition } = models;
  const router = express.Router();
  const isEditor = req => editors.includes(String(req.user?.id));
  router.use(['/api/forum', '/api/public/forum'], (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    res.vary('Authorization');
    next();
  });
  router.use('/api/forum', auth, humanOnly);

  const read = safe(async (req, res) => {
    const { view = 'today', id, day = dateKey(), q, museum, topic } = req.query;
    const userId = req.path.startsWith('/api/public/') ? null : req.user?.id;
    const prefs = userId ? await ForumReader.findOne({ userId }).lean() : null;
    const following = new Set((prefs?.people || []).map(String));
    const interests = prefs?.topics || [];
    const filter = { published: true };
    const today = view === 'today' && !id;
    if (id) {
      if (!mongoose.isObjectIdOrHexString(id)) return unavailable(res);
      filter._id = id;
    } else if (today) {
      if (!/^\d{4}-\d\d-\d\d$/.test(String(day)) || typeof day !== 'string') return invalid(res, 'Choose a date.');
      filter['pick.day'] = day;
    } else if (view === 'following' || view === 'mine') {
      if (!userId) return res.sendStatus(401);
      filter.userId = view === 'mine' ? userId : { $in: [...following] };
    } else if (view === 'museum') {
      filter.museum = text(museum, 30);
      if (!filter.museum) return unavailable(res);
    } else if (!['topics', 'search'].includes(view)) return unavailable(res);
    const order = today ? { 'pick.priority': 1, _id: 1 } : { createdAt: -1, _id: -1 };
    const query = ForumPost.find(filter).sort(order);
    if (!id) query.select('-replies');
    let live = await resolvePosts(models, await query.limit(id ? 1 : 200).lean());
    if (id && !live.length) return unavailable(res);
    const topics = view === 'topics' ? [...new Set(live.map(({ shown }) => shown.topic))].sort() : [];
    if (today) live = dailySelection(live);
    if (view === 'museum') live = live.filter(({ shown }) => shown.museum === museum);
    if (view === 'topics') live = live.filter(({ shown }) => topic ? shown.topic === topic : interests.includes(shown.topic));
    if (view === 'search') {
      const needle = text(q, 100).toLowerCase();
      live = live.filter(({ shown: p }) => needle && [p.title, p.byline, p.passage, p.why, p.topic, p.author]
        .some(part => part?.toLowerCase().includes(needle)));
    }
    const posts = live.slice(0, 40).map(({ post, shown }) => ({
      ...shown, passageVersion: passageVersion(shown, userId),
      ...(id ? { replies: post.replies.map(publicReply) } : {}),
      ...(userId ? { mine: String(post.userId) === String(userId), following: following.has(String(post.userId)) } : {})
    }));
    res.json({ posts, topics, interests, day, editor: Boolean(userId && isEditor(req)) });
  });
  router.get(['/api/public/forum', '/api/forum'], read);

  // Source choices are private. A named wall is offered only if it is open.
  router.get('/api/forum/options/:kind/:id', safe(async (req, res) => {
    const { id, kind } = req.params;
    if (!mongoose.isObjectIdOrHexString(id)) return unavailable(res);
    const userId = req.user.id;
    const choices = await selections(models, userId, kind, id);
    if (!choices.length) return unavailable(res);
    const wall = await Museum.findOne({ userId });
    res.json({ choices: choices.map(c => c.shown), museum: visible(wall) ? { name: wall.name, handle: wall.handle } : null });
  }));

  router.post('/api/forum/:step(preview|publish)', safe(async (req, res) => {
    const userId = req.user.id;
    const { kind, sourceId, selection, linkMuseum, previewHash } = req.body;
    if (!mongoose.isObjectIdOrHexString(sourceId) || !Number.isInteger(selection)) return unavailable(res);
    const choice = (await selections(models, userId, kind, sourceId))[selection];
    if (!choice?.shown) return unavailable(res);
    const details = {
      byline: text(req.body.byline, 80), topic: text(req.body.topic, 40),
      why: text(req.body.why, 400), museum: ''
    };
    if (linkMuseum === true) {
      const wall = await Museum.findOne({ userId });
      if (!visible(wall)) return unavailable(res);
      details.museum = wall.handle;
      details.byline = wall.name || wall.handle;
    }
    if (!details.byline || !details.topic || !details.why) return invalid(res, 'Add a public name, topic and reason.');
    const preview = { ...choice.shown, ...details, kind };
    const hash = hashPublicEdition({ userId, sourceId, record: choice.record, preview });
    if (req.params.step === 'preview') return res.json({ preview, previewHash: hash });
    if (previewHash !== hash) return res.status(409).json({ error: 'Your selection changed. Preview it again.' });
    const post = await ForumPost.create({ userId, sourceId, kind, ...choice.record, ...details, published: true });
    res.status(201).json({ id: String(post._id) });
  }));

  router.put('/api/forum/topic', safe(async (req, res) => {
    const topic = text(req.body.topic, 40);
    if (!topic) return invalid(res, 'Choose a topic.');
    await ForumReader.updateOne({ userId: req.user.id },
      { [req.body.follow === true ? '$addToSet' : '$pull']: { topics: topic } }, { upsert: true });
    res.sendStatus(204);
  }));

  router.post('/api/forum/:id/:action', safe(async (req, res) => {
    const { id, action } = req.params;
    if (!mongoose.isObjectIdOrHexString(id)) return unavailable(res);
    const userId = req.user.id;
    const filter = { _id: id, published: true };
    const [entry] = await resolvePosts(models, await ForumPost.find(filter).select('-replies').lean());
    if (!entry) return unavailable(res);
    const { post, shown } = entry;
    if (action === 'follow') {
      await ForumReader.updateOne({ userId },
        { [req.body.follow === true ? '$addToSet' : '$pull']: { people: post.userId } }, { upsert: true });
    } else if (action === 'reply') {
      const reply = { byline: text(req.body.byline, 80), body: text(req.body.body, 800), url: sourceUrl(req.body.url), at: new Date(), userId };
      if (!reply.byline || !reply.body || !reply.url) return invalid(res, 'Give a name, a response and a public source URL.');
      await ForumPost.updateOne(filter, { $push: { replies: reply } });
    } else if (action === 'save' || action === 'capture') {
      if (!shown.url) return invalid(res, 'There is no independent web source to save.');
      const { version, includeWhy, note } = req.body || {};
      if (action === 'capture') {
        if (!version || version !== passageVersion(shown, userId)) {
          return res.status(409).json({ error: 'The passage changed. Reopen the discussion to review it again.' });
        }
        if (typeof includeWhy !== 'boolean' || typeof note !== 'string' || note.length > 700 ||
            Object.keys(req.body).some(key => !['version', 'includeWhy', 'note'].includes(key))) {
          return invalid(res, 'Check the passage and your thought.');
        }
      }
      const articleId = await saveSource(Article, userId, shown);
      if (!articleId) return invalid(res, 'This copy cannot be restored to Library.');
      if (action === 'capture') {
        const mark = {
          _id: new mongoose.Types.ObjectId(), text: shown.passage, note: note.trim(),
          forum: { textHash: hashPublicEdition(shown.passage), author: shown.author, byline: shown.byline, publishedAt: shown.createdAt, framing: includeWhy ? shown.why : '' },
          importMeta: { provider: 'forum', sourceType: 'highlight', sourceUrl: shown.url, sourceLabel: shown.title,
            importedAt: new Date(), parentExternalId: id, externalId: version }
        };
        const owner = { _id: articleId, userId, pencil: null, mergedInto: null };
        const key = 'highlights.importMeta.externalId';
        const result = await Article.updateOne({ ...owner, [key]: { $ne: version } }, { $push: { highlights: mark } });
        if (result.modifiedCount) return res.json({ articleId, highlightId: mark._id });
        const prior = await Article.findOne({ ...owner, [key]: version }).select({ 'highlights.$': 1 }).lean();
        const saved = prior?.highlights[0];
        if (!saved) return unavailable(res);
        if (saved.text !== mark.text || saved.note !== mark.note || saved.forum?.framing !== mark.forum.framing) {
          return res.status(409).json({ error: 'This passage is already in Library. Your saved thought was left unchanged.' });
        }
        return res.json({ articleId, highlightId: saved._id });
      }
    } else if (action === 'pick') {
      if (!isEditor(req)) return res.sendStatus(403);
      const { priority, counterclaim } = req.body;
      const note = req.body.reason ?? '';
      if (typeof note !== 'string' || note.trim().length > 220) return invalid(res, 'Use a short editor’s note.');
      if (!Number.isInteger(priority) || priority < 1) return invalid(res, 'Supply a position.');
      const reason = note.trim();
      const words = reason ? reason.split(/\s+/).length : 0;
      if ((words && (words < 8 || words > 14)) || (counterclaim === true && !words)) {
        return invalid(res, 'Use 8–14 words for the editor’s note. A counterclaim needs a note.');
      }
      if (post.pick?.day && post.pick.day !== dateKey()) {
        return res.status(409).json({ error: 'This contribution belongs to an earlier selection.' });
      }
      await ForumPost.updateOne(filter, { $set: { pick: { day: dateKey(), priority, reason, counterclaim: counterclaim === true } } });
    } else return unavailable(res);
    res.sendStatus(204);
  }));

  router.delete('/api/forum/:id', safe(async (req, res) => {
    const userId = req.user.id;
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return unavailable(res);
    const filter = { userId, _id: req.params.id };
    const post = await ForumPost.findOne(filter);
    if (!post) return unavailable(res);
    if (post.editionSlug) {
      const { scope } = req.query;
      if (!['forum', 'issue'].includes(scope)) return invalid(res, 'Choose whether to revoke the Edition link.');
      if (scope === 'issue') await SharedEdition.deleteOne({ userId, editionId: post.sourceId, slug: post.editionSlug });
    }
    await ForumPost.deleteOne(filter);
    res.sendStatus(204);
  }));
  router.use((err, req, res, next) => {
    if (err.code === 11000) return res.status(409).json({ error: 'This selection has already been shared.' });
    console.error('[forum]', err.name);
    res.status(500).json({ error: 'Could not reach the forum.' });
  });
  return router;
}

module.exports = { buildForumRouter };
