const express = require('express');
const mongoose = require('mongoose');
const { hashPublicEdition } = require('../services/editionShape');
const { visible } = require('../services/museumShape');
const { resolvePosts, selections, sourceChoices, sourceUrl } = require('../services/forum');
const { feed, hiddenPeople, readerOf, replyKey } = require('../services/forumCommunity');
const { findLibraryArticle } = require('../services/librarySource');

const dateKey = () => new Date().toISOString().slice(0, 10);
const unavailable = res => res.status(404).json({ error: 'This contribution is unavailable.' });
const invalid = (res, error) => res.status(400).json({ error });
const text = (value, limit) => typeof value === 'string' && value.trim().length <= limit ? value.trim() : '';
const safe = fn => (req, res, next) => fn(req, res).catch(next);
const changed = res => res.status(409).json({ error: 'Your selection changed. Preview it again.' });
const validId = value => typeof value === 'string' && mongoose.isObjectIdOrHexString(value);
const targetOf = (post, replyId) => replyId ? post.replies.find(r => String(r._id) === replyId) : post;
const privateViews = ['following', 'mine', 'saved'];
const views = ['today', 'topics', 'search', 'museum', 'new', 'top', ...privateViews];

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
    const { view = 'today', id, day = dateKey(), cursor } = req.query;
    const userId = req.path.startsWith('/api/public/') ? null : req.user?.id;
    if (!userId && privateViews.includes(view)) return res.sendStatus(401);
    if (!views.includes(view) || (id && !validId(id))) return unavailable(res);
    if (cursor && (typeof cursor !== 'string' || !/^\d{1,14}\.[a-f\d]{24}$/.test(cursor))) return invalid(res, 'Invalid page.');
    if (typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day)) return invalid(res, 'Choose a date.');
    const q = text(req.query.q, 100), topic = text(req.query.topic, 40), museum = text(req.query.museum, 30);
    if (view === 'museum' && !museum) return unavailable(res);
    if ((req.query.q && !q) || (req.query.topic && !topic)) return invalid(res, 'Choose a shorter search or topic.');
    const reader = await readerOf(models, userId);
    const page = await feed(models, reader, { view, id, day, q, museum, topic, cursor });
    if (id && !page.posts.length) return unavailable(res);
    res.json({ ...page, editor: Boolean(userId && isEditor(req)) });
  });
  router.get(['/api/public/forum', '/api/forum'], read);

  router.get('/api/forum/hidden', safe(async (req, res) => {
    res.json({ people: await hiddenPeople(models, await readerOf(models, req.user.id)) });
  }));

  router.get('/api/forum/sources', safe(async (req, res) => {
    const { kind, sourceId } = req.query;
    if (!['article', 'finding'].includes(kind) || (sourceId && !validId(sourceId))) return unavailable(res);
    const q = text(req.query.q, 100);
    if (req.query.q && !q) return invalid(res, 'Choose a shorter search.');
    res.json({ sources: await sourceChoices(models, req.user.id, kind, sourceId, q) });
  }));

  // Source choices are private. A named wall is offered only if it is open.
  router.get('/api/forum/options/:kind/:id', safe(async (req, res) => {
    const { id, kind } = req.params;
    if (!mongoose.isObjectIdOrHexString(id)) return unavailable(res);
    const userId = req.user.id;
    const choices = await selections(models, userId, kind, id);
    if (!choices.some(Boolean)) return unavailable(res);
    const wall = await Museum.findOne({ userId });
    res.json({ choices: choices.map(c => c?.shown || null), museum: visible(wall) ? { name: wall.name, handle: wall.handle } : null });
  }));

  router.post('/api/forum/:step(preview|publish)', safe(async (req, res) => {
    const userId = req.user.id;
    const { kind, selection = 0, linkMuseum, previewHash } = req.body;
    const sourceId = kind === 'writing' ? null : req.body.sourceId;
    if ((kind !== 'writing' && !validId(sourceId)) || !Number.isInteger(selection) || selection < 0) return unavailable(res);
    let choice;
    if (kind === 'writing') {
      const title = text(req.body.title, 180);
      if (req.body.title && !title) return invalid(res, 'Choose a shorter title.');
      choice = { shown: { title }, record: { title } };
    } else if (kind === 'quote' && selection === 0) {
      const { excluded } = await readerOf(models, userId);
      const originals = await ForumPost.find({ _id: sourceId, published: true }).select('-voters -replies').lean();
      const [original] = await resolvePosts(models, originals, excluded, false);
      if (original) choice = { shown: { quote: original.shown }, record: {} };
    } else {
      choice = (await selections(models, userId, kind, sourceId))[selection];
    }
    if (!choice?.shown) return unavailable(res);
    const details = {
      byline: text(req.body.byline, 80), topic: text(req.body.topic, 40),
      why: text(req.body.why, 650), museum: ''
    };
    if (linkMuseum === true) {
      const wall = await Museum.findOne({ userId });
      if (!visible(wall)) return unavailable(res);
      details.museum = wall.handle;
      details.byline = wall.name || wall.handle;
    }
    if (!details.byline || !details.topic || !details.why) return invalid(res, 'Add a public name, topic and text of up to 650 characters.');
    const preview = { ...choice.shown, ...details, kind };
    const hash = hashPublicEdition({ userId, sourceId, record: choice.record, preview });
    if (req.params.step === 'preview') return res.json({ preview, previewHash: hash });
    if (previewHash !== hash) return changed(res);
    // Keep the existing unique index. A finding is one stable item, not
    // the entire issue; a retry of identical writing is one contribution.
    const key = kind === 'writing' ? hash.slice(0, 24)
      : kind === 'finding' ? hashPublicEdition([choice.record.editionId, choice.record.itemId]).slice(0, 24)
        : sourceId;
    const post = await ForumPost.create({ userId, sourceId: key, kind, ...choice.record, ...details, published: true });
    res.status(201).json({ id: String(post._id) });
  }));

  const correction = safe(async (req, res) => {
    const { id } = req.params;
    if (!validId(id)) return unavailable(res);
    const userId = req.user.id;
    const filter = { userId, _id: id, published: true, kind: 'finding' };
    const post = await ForumPost.findOne(filter).select('-voters -replies').lean();
    if (!post) return unavailable(res);
    const choices = await selections(models, userId, 'finding', post.editionId);
    const choice = choices.find(c => c?.record.itemId === post.itemId);
    if (!choice) return unavailable(res);
    const { kind, byline, why, topic } = post;
    const preview = { kind, byline, why, topic, ...choice.shown };
    const previewHash = hashPublicEdition({ userId, id, preview, previous: post.correction });
    if (req.method === 'GET') return res.json({ preview, previewHash });
    if (req.body.previewHash !== previewHash) return changed(res);
    const note = text(req.body.correction, 300);
    if (!note) return invalid(res, 'Describe the correction in up to 300 characters.');
    const result = await ForumPost.updateOne({ ...filter, 'correction.at': post.correction?.at || null },
      { $set: { ...choice.shown, correction: { text: note, at: new Date() } } });
    if (!result.matchedCount) return changed(res);
    res.sendStatus(204);
  });
  router.get('/api/forum/:id/correction', correction);
  router.post('/api/forum/:id/correct', correction);

  router.get('/api/forum/reports', safe(async (req, res) => {
    if (!isEditor(req)) return res.sendStatus(403);
    const rows = await ForumPost.find({ published: true, 'reports.0': { $exists: true } })
      .select('+reports -voters').sort({ 'reports.at': 1 }).limit(40).lean();
    const reports = [];
    for (const { post, shown } of await resolvePosts(models, rows)) {
      for (const { _id, replyId, reason, at } of post.reports) {
        const reply = replyId && targetOf(post, String(replyId));
        if (replyId && !reply) continue;
        reports.push({ id: _id, postId: shown.id, replyId, reason, at,
          byline: reply?.byline || shown.byline, title: shown.title, why: reply?.body || shown.why });
      }
    }
    res.json({ reports: reports.slice(0, 100) });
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
    const { replyId, parentId } = req.body;
    const safety = action === 'mute' || action === 'block';
    if (!validId(id) || (replyId != null && (!validId(replyId) || !(safety || ['report', 'moderate'].includes(action))))) return unavailable(res);
    if (action === 'moderate' && !isEditor(req)) return res.sendStatus(403);
    const userId = req.user.id;
    const reader = await readerOf(models, userId);
    const field = action === 'mute' ? 'muted' : 'blocked';
    if (safety && req.body[action] === false) {
      const ref = [...reader.muted, ...reader.blocked].find(item =>
        String(item.postId) === id && String(item.replyId || '') === (replyId || ''));
      if (ref) await ForumReader.updateOne({ userId }, { $pull: { [field]: { authorId: ref.authorId } } });
      return res.sendStatus(204);
    }
    const filter = { _id: id, published: true };
    const reference = replyId || (action === 'reply' && parentId);
    const rows = await ForumPost.find(filter).select(reference ? '-voters' : '-voters -replies').lean();
    const excluded = action === 'moderate' ? new Set() : reader.excluded;
    const [entry] = await resolvePosts(models, rows, excluded, false);
    if (!entry) return unavailable(res);
    const { post, shown } = entry;
    if (validId(reference)) {
      const index = post.replies.findIndex(r => !r._id && replyKey(post._id, r) === reference);
      if (index >= 0) {
        const reply = post.replies[index];
        if (excluded.has(String(reply.userId))) return unavailable(res);
        const path = 'replies.' + index;
        const result = await ForumPost.updateOne({
          ...filter, [path + '._id']: null, [path + '.userId']: reply.userId, [path + '.body']: reply.body
        }, { $set: { [path + '._id']: reference } });
        if (!result.matchedCount) return unavailable(res);
        reply._id = reference;
      }
    }
    const target = targetOf(post, replyId);
    if (!target || excluded.has(String(target.userId))) return unavailable(res);
    const self = String(target.userId) === String(userId);
    if (self && (safety || ['vote', 'follow', 'report'].includes(action))) return invalid(res, 'Choose another contributor.');
    if (action === 'vote') {
      if (typeof req.body.vote !== 'boolean') return invalid(res, 'Choose whether to vote.');
      await ForumPost.updateOne(filter, { [req.body.vote ? '$addToSet' : '$pull']: { voters: userId } });
    } else if (action === 'bookmark' || action === 'follow') {
      const follow = action === 'follow';
      const add = follow ? req.body.follow : req.body.save;
      if (typeof add !== 'boolean') return invalid(res, 'Choose whether to keep this.');
      await ForumReader.updateOne({ userId }, {
        [add ? '$addToSet' : '$pull']: follow ? { people: post.userId } : { bookmarks: post._id }
      }, { upsert: true });
    } else if (safety) {
      if (req.body[action] !== true) return invalid(res, 'Choose whether to hide this person.');
      await ForumReader.updateOne({ userId }, {
        $addToSet: { [field]: { authorId: target.userId, postId: id, replyId } },
        ...(action === 'block' ? { $pull: { people: target.userId } } : {})
      }, { upsert: true });
    } else if (action === 'report') {
      const reason = text(req.body.reason, 500);
      if (!reason) return invalid(res, 'Give a reason in up to 500 characters.');
      const ref = { userId, replyId: replyId || null };
      await ForumPost.updateOne({
        ...filter, reports: { $not: { $elemMatch: ref } }, ...(replyId ? { 'replies._id': replyId } : {})
      }, { $push: { reports: { ...ref, reason, at: new Date() } } });
    } else if (action === 'moderate') {
      const { decision } = req.body;
      if (!['remove', 'dismiss'].includes(decision)) return invalid(res, 'Choose a moderation decision.');
      const ref = { replyId: replyId || null };
      const remove = decision === 'remove';
      const result = await ForumPost.updateOne({ ...filter, reports: { $elemMatch: ref } }, {
        $pull: { reports: ref, ...(remove && replyId ? { replies: { _id: replyId } } : {}) },
        ...(remove && !replyId ? { $set: { published: false } } : {})
      });
      if (!result.matchedCount) return unavailable(res);
    } else if (action === 'reply') {
      if (parentId != null && !validId(parentId)) return invalid(res, 'Choose a reply in this discussion.');
      const parent = targetOf(post, parentId);
      if (!parent || excluded.has(String(parent.userId))) return unavailable(res);
      const reply = { byline: text(req.body.byline, 80), body: text(req.body.body, 800), url: sourceUrl(req.body.url), at: new Date(), userId, parentId };
      if (!reply.byline || !reply.body) return invalid(res, 'Give a name and a response in up to 800 characters.');
      if (req.body.url && !reply.url) return invalid(res, 'Use a public source URL or leave it blank.');
      const result = await ForumPost.updateOne({
        ...filter, 'replies.499': { $exists: false }, ...(parentId ? { 'replies._id': parentId } : {})
      }, { $push: { replies: reply } });
      if (!result.matchedCount) return res.status(409).json({ error: 'This thread is full or no longer available.' });
    } else if (action === 'save') {
      const url = shown.url;
      if (!url) return invalid(res, 'There is no independent web source to save.');
      const existing = await findLibraryArticle({ Article, userId, url });
      if (!existing) {
        const copy = await Article.findOneAndUpdate({ userId, url }, { $setOnInsert: {
          title: shown.sourceTitle || shown.title, author: shown.author || '',
          importMeta: { provider: 'forum', sourceUrl: url, sourceType: 'article' }
        } }, { upsert: true, new: true }).select('archived hiddenFromHome debugOnly mergedInto').lean();
        if (copy.debugOnly || copy.mergedInto) return invalid(res, 'This copy cannot be restored to Library.');
        if (copy.archived || copy.hiddenFromHome) {
          await Article.updateOne({ userId, _id: copy._id }, { $set: { archived: false, hiddenFromHome: false } });
        }
      }
    } else if (action === 'pick') {
      if (!isEditor(req)) return res.sendStatus(403);
      const { priority, counterclaim } = req.body;
      const reason = text(req.body.reason, 220);
      if (!reason || !Number.isInteger(priority) || priority < 1) return invalid(res, 'Supply a position and a reason.');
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
