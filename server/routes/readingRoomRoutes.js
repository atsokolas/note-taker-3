const express = require('express');
const { restoreArticleMedia } = require('../services/restoreArticleMedia');
const { queueView, queueStatus, readerQueue, changeQueue } = require('../services/upNext');
const { readingList, desktopReading, questionSources } = require('../services/readingList');
const {
  buildReadingRoom,
  buildReadingContinuation,
  loadWorthSaying,
  phraseWorthSaying,
  explainItBack,
  canExplainBack
} = require('../services/readingRoomService');

/* getTimezoneOffset() minutes, bounded to the offsets the planet uses. */
const offsetFrom = (value) => {
  const offset = Number(value);
  return Number.isInteger(offset) && Math.abs(offset) <= 14 * 60 ? offset : 0;
};

const buildReadingRoomRouter = ({
  auth,
  humanOnly,
  ownDesktop = [auth, humanOnly],
  mongoose,
  Article,
  ArticleReadingState,
  User, Writer, Folder, Question,
  room = { buildReadingRoom, buildReadingContinuation, loadWorthSaying, phraseWorthSaying, explainItBack, canExplainBack }
}) => {
  const router = express.Router();
  const owner = (req) => new mongoose.Types.ObjectId(req.user.id);
  const models = { Article, ArticleReadingState, User, Writer, Folder, Question };
  const idsOnly = ids => Array.isArray(ids) && ids.every(key => typeof key === 'string' && mongoose.isObjectIdOrHexString(key));

  const list = (view, present = result => result) => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const result = await readingList(models, owner(req), Date.now(), view);
      res.json(present(result));
    } catch (error) {
      console.error('Reading list:', error.message);
      res.sendStatus(503);
    }
  };
  router.post('/api/library/reading/:id/media', auth, humanOnly, async (req, res) => {
    if (!idsOnly([req.params.id])) return res.sendStatus(400);
    try {
      const result = await restoreArticleMedia({ Article, ArticleReadingState, userId: owner(req), articleId: req.params.id });
      if (result.error) return res.status(result.status).json({ error: result.error });
      res.json(result);
    } catch {
      res.sendStatus(503);
    }
  });

  router.get('/api/library/reading', auth, humanOnly, list('library'));
  router.get('/api/library/reading/next', auth, humanOnly, list('queue', readerQueue));
  router.get('/api/library/reading/desktop', ownDesktop, list('desktop', result => desktopReading(result.reading, result.next)));

  router.get('/api/library/reading/questions', auth, humanOnly, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const ids = String(req.query.ids || '').split(',');
    if (!idsOnly(ids) || ids.length > 50) return res.sendStatus(400);
    try {
      res.json(await questionSources(models, owner(req), ids));
    } catch (_) { res.sendStatus(503); }
  });

  const validOrder = ids => Array.isArray(ids) && ids.length <= 10000
    && idsOnly(ids) && new Set(ids.map(id => id.toLowerCase())).size === ids.length;
  const queue = userId => readingList(models, userId, Date.now(), 'queue');
  const path = '/api/library/reading/up-next';
  router.get(path, auth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      res.json(queueView(await queue(owner(req)), req.agentToken));
    } catch (_) { res.sendStatus(503); }
  });

  router.post(path, auth, async (req, res) => {
    const { ids, pin, undo, version } = req.body || {};
    if (!Number.isSafeInteger(version) || version < 0 ||
        [ids, pin, undo].filter(value => value !== undefined).length !== 1 ||
        (ids !== undefined && (!validOrder(ids) || !ids.length)) ||
        (pin !== undefined && !idsOnly([pin])) ||
        (undo !== undefined && undo !== true)) return res.sendStatus(400);
    const userId = owner(req);
    try {
      const current = await queue(userId);
      const result = await changeQueue(User, userId, current, { ids, pin, undo, version }, req.agentToken);
      if (result.error) return res.status(result.status).json({ error: result.error });
      const status = queueStatus(result.state, req.agentToken);
      if (!req.agentToken) return res.json(status);
      res.json({ version: status.version, canUndo: status.canUndo, ids: result.ids });
    } catch (error) {
      console.error('Up next:', error.message);
      res.sendStatus(503);
    }
  });

  router.put('/api/library/reading/order', auth, humanOnly, async (req, res) => {
    const { ids, lane } = req.body || {};
    if (lane !== 'reading' || !validOrder(ids)) return res.sendStatus(400);
    const userId = owner(req);
    try {
      // Reading now always uses the open article ID, including a writer's current essay.
      if (await Article.countDocuments({ userId, _id: { $in: ids } }) !== ids.length) return res.sendStatus(409);
      await User.updateOne({ _id: userId }, { $set: { readingNowOrder: ids } });
      res.sendStatus(204);
    } catch (_) { res.sendStatus(503); }
  });

  router.put('/api/library/reading/decline', auth, humanOnly, async (req, res) => {
    const site = req.body?.site;
    if (typeof site !== 'string' || !/^[a-z0-9.-]{1,253}$/.test(site)) return res.sendStatus(400);
    try {
      await User.updateOne({ _id: owner(req) }, { $addToSet: { declinedWriterSites: site } });
      res.sendStatus(204);
    } catch (_) { res.sendStatus(503); }
  });

  router.get('/api/library/reading-room', auth, humanOnly, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      res.json(await room.buildReadingRoom({ models, userId: owner(req), offset: offsetFrom(req.query.tz) }));
    } catch (_) {
      res.status(503).json({ error: 'The reading room could not open. The list below still works.' });
    }
  });

  router.get('/api/library/reading-room/resume', auth, humanOnly, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      res.json({ resume: await room.buildReadingContinuation({ models, userId: owner(req) }) });
    } catch (_) {
      res.sendStatus(503);
    }
  });

  router.get('/api/library/reading-room/said', auth, humanOnly, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const userId = owner(req);
      const lines = await room.loadWorthSaying({ models, userId, offset: offsetFrom(req.query.tz) });
      const said = lines ? await room.phraseWorthSaying(lines, { userId: String(userId) }) : null;
      res.json({ said: said ? lines.map((line, index) => ({ articleId: line.articleId, said: said[index] })) : null });
    } catch (_) {
      res.json({ said: null });
    }
  });

  const ownedArticle = async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      res.sendStatus(404);
      return null;
    }
    const article = await Article.findOne({ _id: req.params.id, userId: req.user.id })
      .select('title content highlights.text').lean();
    if (!article) res.sendStatus(404);
    return article;
  };

  router.get('/api/articles/:id/explain-back', auth, humanOnly, async (req, res) => {
    try {
      const article = await ownedArticle(req, res);
      if (article) res.json({ available: room.canExplainBack(article) });
    } catch (_) {
      res.json({ available: false });
    }
  });

  router.post('/api/articles/:id/explain-back', auth, humanOnly, async (req, res) => {
    const text = String(req.body?.text || '').replace(/\s+/g, ' ').trim();
    if (text.length < 20 || text.length > 800) {
      return res.status(400).json({ error: 'Two sentences in your own words, please.' });
    }
    try {
      const article = await ownedArticle(req, res);
      if (!article) return undefined;
      if (!room.canExplainBack(article)) return res.status(409).json({ error: 'Explain it back is not available for this piece.' });
      return res.json(await room.explainItBack({ article, text }));
    } catch (_) {
      return res.status(502).json({ error: 'Could not compare this time. Your words are still here.' });
    }
  });

  return router;
};

module.exports = { buildReadingRoomRouter, offsetFrom };
