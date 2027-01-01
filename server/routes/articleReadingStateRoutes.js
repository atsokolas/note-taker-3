const express = require('express');
const { isGoneStatus, publicUrlStatus } = require('../lib/publicUrlFetch');
const { breakSeal, projectSeal, sealFor, surprisesSince } = require('../services/seal');

/* One look at an original a day is plenty; it answers a click, never a clock. */
const SOURCE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const originalUrlOf = (article) => [article?.url, article?.importMeta?.sourceUrl]
  .map((value) => String(value || '').trim())
  .find((value) => /^https?:\/\//i.test(value)) || '';

const validReadingPlace = ({ anchor, ratio } = {}) =>
  Boolean(
    anchor &&
      typeof anchor.text === 'string' &&
      anchor.text.trim() &&
      anchor.text.length <= 6000 &&
      typeof anchor.prefix === 'string' &&
      anchor.prefix.length <= 240 &&
      typeof anchor.suffix === 'string' &&
      anchor.suffix.length <= 240 &&
      Number.isSafeInteger(anchor.startOffsetApprox) &&
      anchor.startOffsetApprox >= 0 &&
      typeof ratio === 'number' &&
      Number.isFinite(ratio) &&
      ratio >= 0 &&
      ratio <= 1
  );
const projectReadingPlace = (row) =>
  row
    ? { anchor: row.anchor, ratio: row.ratio, visitedAt: row.visitedAt }
    : null;

const buildArticleReadingStateRouter = ({
  auth,
  humanOnly,
  // The reader, or their own desktop: where they stopped is theirs to keep from either.
  ownDesktop = [auth, humanOnly],
  Article,
  ArticleReadingState,
  checkStatus = publicUrlStatus,
  complete
}) => {
  const router = express.Router();
  const owned = async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    try {
      if (!(await Article.exists({ _id: req.params.id, userId: req.user.id })))
        return res.sendStatus(404);
      next();
    } catch (error) {
      res.sendStatus(error.name === 'CastError' ? 404 : 503);
    }
  };
  const path = '/api/articles/:id/reading-state';
  router.get(path, ownDesktop, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const row = await ArticleReadingState.findOne({
        userId: req.user.id,
        articleId: req.params.id
      }).lean();
      // Check ownership once, after the owner-scoped place lookup: a deletion
      // that won while fetching the place must never return it.
      if (!(await Article.exists({ _id: req.params.id, userId: req.user.id }))) {
        if (row) await ArticleReadingState.deleteMany({
          userId: req.user.id,
          articleId: req.params.id
        });
        return res.sendStatus(404);
      }
      res.json({ readingState: projectReadingPlace(row) });
    } catch (error) {
      if (error.name === 'CastError') return res.sendStatus(404);
      res.status(503).json({ error: 'Reading place is temporarily unavailable.' });
    }
  });
  router.put(path, ownDesktop, owned, async (req, res) => {
    if (!validReadingPlace(req.body || {}))
      return res
        .status(400)
        .json({
          error: 'A bounded passage anchor and ratio from 0 to 1 are required.'
        });
    const { text, prefix, suffix, startOffsetApprox } = req.body.anchor;
    const scope = { userId: req.user.id, articleId: req.params.id };
    const update = {
      anchor: { text, prefix, suffix, startOffsetApprox },
      ratio: req.body.ratio,
      visitedAt: new Date()
    };
    try {
      let row;
      try {
        row = await ArticleReadingState.findOneAndUpdate(
          scope,
          { $set: update },
          { upsert: true, new: true, runValidators: true }
        ).lean();
      } catch (error) {
        if (error.code !== 11000) throw error;
        row = await ArticleReadingState.findOneAndUpdate(
          scope,
          { $set: update },
          { new: true, runValidators: true }
        ).lean();
      }
      // A deletion may have won between the ownership check and the upsert.
      if (
        !(await Article.exists({ _id: req.params.id, userId: req.user.id }))
      ) {
        await ArticleReadingState.deleteMany(scope);
        return res.sendStatus(404);
      }
      res.json({ readingState: projectReadingPlace(row) });
    } catch (_) {
      res
        .status(503)
        .json({
          error: 'Reading place did not sync. Reading remains available.'
        });
    }
  });

  /* Opening a passage again. The reader inks it a little deeper. */
  router.post('/api/articles/:id/highlights/:highlightId/opened', auth, humanOnly, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const result = await Article.updateOne(
        { _id: req.params.id, userId: req.user.id, 'highlights._id': req.params.highlightId },
        { $inc: { 'highlights.$.opens': 1 } },
        { timestamps: false }
      );
      res.sendStatus(result.matchedCount ? 204 : 404);
    } catch (error) {
      res.sendStatus(error.name === 'CastError' ? 404 : 503);
    }
  });

  /* The reader pressed Open source. A HEAD, at most once a day per piece,
     records whether the original still answers. Only 404 and 410 mean gone;
     any success clears it; anything else leaves what we knew. */
  router.post('/api/articles/:id/source-check', auth, humanOnly, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const since = new Date(Date.now() - SOURCE_CHECK_INTERVAL_MS);
      const article = await Article.findOneAndUpdate(
        { _id: req.params.id, userId: req.user.id, $or: [{ sourceCheckedAt: null }, { sourceCheckedAt: { $lt: since } }] },
        { $set: { sourceCheckedAt: new Date() } },
        { timestamps: false, projection: 'url importMeta.sourceUrl sourceGoneAt' }
      ).lean();
      if (!article) {
        const known = await Article.findOne({ _id: req.params.id, userId: req.user.id }, 'sourceGoneAt').lean();
        return known ? res.json({ sourceGoneAt: known.sourceGoneAt || null }) : res.sendStatus(404);
      }
      const url = originalUrlOf(article);
      const status = url ? await checkStatus({ url }) : 0;
      let sourceGoneAt = article.sourceGoneAt || null;
      if (isGoneStatus(status)) sourceGoneAt = sourceGoneAt || new Date();
      else if (status >= 200 && status < 300) sourceGoneAt = null;
      if (String(sourceGoneAt) !== String(article.sourceGoneAt || null)) {
        await Article.updateOne({ _id: article._id, userId: req.user.id }, { $set: { sourceGoneAt } }, { timestamps: false });
      }
      res.json({ sourceGoneAt });
    } catch (error) {
      res.sendStatus(error.name === 'CastError' ? 404 : 503);
    }
  });
  /* The sealed guess. The first open of an unmarked piece seals it; the seal
     says only when, until the reader breaks it at the end of the piece. A
     broken seal also says how often this year one did not see a line coming. */
  const shown = async (req, seal) => {
    if (!seal?.openedAt) return projectSeal(seal) || null;
    const since = new Date(new Date().getFullYear(), 0, 1);
    return { ...projectSeal(seal), surprisesThisYear: await surprisesSince({ Article, userId: req.user.id, since }) };
  };
  router.post('/api/articles/:id/seal', auth, humanOnly, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      res.json({ seal: await shown(req, await sealFor({ Article, userId: req.user.id, articleId: req.params.id, complete })) });
    } catch (error) {
      if (error.name === 'CastError') return res.sendStatus(404);
      console.warn('[seal] not sealed', String(error?.message || error).slice(0, 160));
      res.json({ seal: null });
    }
  });
  router.post('/api/articles/:id/seal/open', auth, humanOnly, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const seal = await breakSeal({ Article, userId: req.user.id, articleId: req.params.id });
      if (!seal) return res.sendStatus(404);
      res.json({ seal: await shown(req, seal) });
    } catch (error) {
      res.sendStatus(error.name === 'CastError' ? 404 : 503);
    }
  });
  return router;
};
module.exports = {
  buildArticleReadingStateRouter,
  validReadingPlace,
  projectReadingPlace
};
