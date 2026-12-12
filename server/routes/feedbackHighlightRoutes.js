const { escapeRegExp } = require('../utils/searchSnippet');
const express = require('express');
const {
  HIGHLIGHT_AGGREGATE_PROJECTION,
  normalizeHighlightColor
} = require('../utils/highlightUtils');
const { requireAdmin } = require('../utils/requireAdmin');

const buildFeedbackHighlightRouter = ({
  mongoose,
  authenticateToken,
  Feedback,
  Article,
  normalizeItemType,
  parseClaimId,
  normalizeTags,
  enqueueHighlightEmbedding,
  mapHighlightWithArticle
}) => {
  const router = express.Router();

  const normalizeFeedbackKind = (value) => {
    const kind = String(value || '').trim().toLowerCase();
    if (['feature', 'bug', 'feedback'].includes(kind)) return kind;
    return 'feedback';
  };

  router.post('/api/feedback', async (req, res) => {
    try {
      const { message, rating, email, source, kind, title, pageUrl, userAgent } = req.body || {};
      const trimmedMessage = String(message || '').trim().slice(0, 5000);
      if (!trimmedMessage) {
        return res.status(400).json({ error: "Feedback message is required." });
      }
      const safeRating = Number.isFinite(Number(rating)) ? Math.max(1, Math.min(5, Number(rating))) : null;
      const feedback = new Feedback({
        message: trimmedMessage,
        rating: safeRating,
        email: (email || '').trim(),
        kind: normalizeFeedbackKind(kind),
        title: String(title || '').trim().slice(0, 180),
        pageUrl: String(pageUrl || '').trim().slice(0, 500),
        userAgent: String(userAgent || '').trim().slice(0, 500),
        source: String(source || 'web-app').slice(0, 80),
        userId: req.user?.id || null
      });
      await feedback.save();
      res.status(200).json({ message: "Feedback saved. Thank you!" });
    } catch (error) {
      console.error("❌ Error saving feedback:", error);
      res.status(500).json({ error: "Failed to save feedback." });
    }
  });

  router.get('/api/feedback', authenticateToken, requireAdmin, async (req, res) => {
    try {
      const query = {};
      const kind = normalizeFeedbackKind(req.query.kind);
      if (req.query.kind) query.kind = kind;
      const days = Number(req.query.days || 0);
      if (Number.isFinite(days) && days > 0) {
        query.createdAt = { $gte: new Date(Date.now() - Math.min(days, 365) * 24 * 60 * 60 * 1000) };
      }
      const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 500);
      const feedback = await Feedback.find(query).sort({ createdAt: -1 }).limit(limit);
      res.status(200).json(feedback);
    } catch (error) {
      console.error("❌ Error fetching feedback:", error);
      res.status(500).json({ error: "Failed to fetch feedback." });
    }
  });

  router.get('/api/feedback/weekly-review', authenticateToken, requireAdmin, async (req, res) => {
    try {
      const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 90);
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const items = await Feedback.find({ createdAt: { $gte: since } }).sort({ createdAt: -1 }).limit(500);
      const counts = items.reduce((acc, item) => {
        const key = normalizeFeedbackKind(item.kind);
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, { feature: 0, bug: 0, feedback: 0 });

      res.status(200).json({
        since,
        through: new Date(),
        total: items.length,
        counts,
        items: items.map(item => ({
          id: item._id,
          kind: normalizeFeedbackKind(item.kind),
          title: item.title || '',
          message: item.message || '',
          rating: item.rating,
          email: item.email || '',
          pageUrl: item.pageUrl || '',
          source: item.source || '',
          createdAt: item.createdAt
        }))
      });
    } catch (error) {
      console.error("❌ Error building feedback weekly review:", error);
      res.status(500).json({ error: "Failed to build feedback weekly review." });
    }
  });

  router.get('/api/highlights', authenticateToken, async (req, res) => {
    try {
      const userId = new mongoose.Types.ObjectId(req.user.id);
      const { folderId, tag, articleId, q, cursor, limit = 120 } = req.query;
      const match = { userId };

      if (folderId) {
        if (folderId === 'unfiled') {
          match.folder = null;
        } else {
          match.folder = new mongoose.Types.ObjectId(folderId);
        }
      }

      if (articleId) {
        match._id = new mongoose.Types.ObjectId(articleId);
      }

      const highlightMatch = {};
      if (tag) {
        highlightMatch['highlights.tags'] = tag;
      }
      if (cursor) {
        const cursorDate = new Date(cursor);
        if (!Number.isNaN(cursorDate.getTime())) {
          highlightMatch['highlights.createdAt'] = { $lt: cursorDate };
        }
      }
      if (q) {
        // Searched as written, never as a pattern: `C++` is a word, not an error.
        const regex = new RegExp(escapeRegExp(q), 'i');
        highlightMatch.$or = [
          { 'highlights.text': regex },
          { 'highlights.note': regex },
          { 'highlights.tags': regex },
          { title: regex }
        ];
      }

      // A passage row needs no article body or anchor. Drop both before
      // expanding the array, especially for books with hundreds of marks.
      const pipeline = [
        { $match: { ...match, 'highlights.0': { $exists: true } } },
        { $project: { title: 1, ...Object.fromEntries(Object.values(HIGHLIGHT_AGGREGATE_PROJECTION)
          .filter(field => field.startsWith('$highlights.')).map(field => [field.slice(1), 1])) } },
        { $unwind: '$highlights' }
      ];

      if (Object.keys(highlightMatch).length > 0) {
        pipeline.push({ $match: highlightMatch });
      }

      pipeline.push(
        { $sort: { 'highlights.createdAt': -1 } },
        { $limit: Math.min(Number(limit) || 120, 200) },
        { $project: HIGHLIGHT_AGGREGATE_PROJECTION }
      );

      const highlights = await Article.aggregate(pipeline);
      res.status(200).json(highlights);
    } catch (error) {
      console.error("❌ Error fetching highlights:", error);
      res.status(500).json({ error: "Failed to fetch highlights." });
    }
  });

  /* One highlight, by its own id. Without this the only way to reach a single
     passage was to fetch every highlight the reader owns and search the pile —
     which is what get_highlight did. The {userId, highlights._id} index makes
     this the lookup it always looked like.

     Registered after /api/highlights/all, which an earlier router owns, so the
     literal path still wins over this parameter. */
  router.get('/api/highlights/:highlightId', authenticateToken, async (req, res) => {
    try {
      const userId = new mongoose.Types.ObjectId(req.user.id);
      const { highlightId } = req.params;
      if (!mongoose.Types.ObjectId.isValid(highlightId)) {
        return res.status(400).json({ error: 'Invalid highlight id.' });
      }
      const highlightObjectId = new mongoose.Types.ObjectId(highlightId);
      const [highlight] = await Article.aggregate([
        { $match: { userId, 'highlights._id': highlightObjectId } },
        { $unwind: '$highlights' },
        { $match: { 'highlights._id': highlightObjectId } },
        { $limit: 1 },
        { $project: HIGHLIGHT_AGGREGATE_PROJECTION }
      ]);
      if (!highlight) return res.status(404).json({ error: 'Highlight not found.' });
      res.status(200).json(highlight);
    } catch (error) {
      console.error("❌ Error fetching highlight:", error);
      res.status(500).json({ error: "Failed to fetch highlight." });
    }
  });

  router.get('/api/highlights/organize/claims', authenticateToken, async (req, res) => {
    try {
      const userId = new mongoose.Types.ObjectId(req.user.id);
      const queryText = String(req.query.q || '').trim();
      const pipeline = [
        { $match: { userId } },
        { $unwind: '$highlights' },
        { $match: { 'highlights.type': 'claim' } }
      ];
      if (queryText) {
        const regex = new RegExp(escapeRegExp(queryText), 'i');
        pipeline.push({
          $match: {
            $or: [
              { 'highlights.text': regex },
              { 'highlights.tags': regex },
              { title: regex }
            ]
          }
        });
      }
      pipeline.push(
        { $sort: { 'highlights.createdAt': -1 } },
        { $limit: 30 },
        {
          $project: {
            _id: '$highlights._id',
            articleId: '$_id',
            articleTitle: '$title',
            text: '$highlights.text',
            tags: '$highlights.tags',
            createdAt: '$highlights.createdAt'
          }
        }
      );
      const claims = await Article.aggregate(pipeline);
      res.status(200).json(claims);
    } catch (error) {
      console.error("❌ Error fetching highlight claims:", error);
      res.status(500).json({ error: 'Failed to fetch claims.' });
    }
  });

  router.patch('/api/highlights/:id/organize', authenticateToken, async (req, res) => {
    try {
      const userId = req.user.id;
      const highlightId = req.params.id;
      if (!mongoose.Types.ObjectId.isValid(highlightId)) {
        return res.status(400).json({ error: 'Invalid highlight ID format.' });
      }
      const { type, tags, claimId, color } = req.body || {};
      const article = await Article.findOne({ userId, 'highlights._id': new mongoose.Types.ObjectId(highlightId) });
      if (!article) {
        return res.status(404).json({ error: 'Highlight not found.' });
      }
      const highlight = article.highlights.id(highlightId);
      if (!highlight) {
        return res.status(404).json({ error: 'Highlight not found.' });
      }

      const hasType = type !== undefined;
      const nextType = hasType ? normalizeItemType(type, '') : normalizeItemType(highlight.type, 'note');
      if (hasType && !nextType) {
        return res.status(400).json({ error: 'type must be one of claim, evidence, note.' });
      }

      let nextClaimId = claimId !== undefined ? parseClaimId(claimId) : highlight.claimId;
      if (claimId !== undefined && claimId !== null && claimId !== '' && !nextClaimId) {
        return res.status(400).json({ error: 'Invalid claimId.' });
      }

      if (nextType !== 'evidence') {
        nextClaimId = null;
      }

      if (nextType === 'evidence' && nextClaimId) {
        const claimArticle = await Article.findOne({ userId, 'highlights._id': nextClaimId }).select('highlights');
        const claimHighlight = claimArticle?.highlights?.id(nextClaimId) || null;
        if (!claimHighlight || normalizeItemType(claimHighlight.type, 'note') !== 'claim') {
          return res.status(400).json({ error: 'claimId must reference one of your claim highlights.' });
        }
        if (String(claimHighlight._id) === String(highlight._id)) {
          return res.status(400).json({ error: 'An evidence highlight cannot link to itself as a claim.' });
        }
      }

      if (hasType) highlight.type = nextType;
      if (tags !== undefined) highlight.tags = normalizeTags(tags);
      if (color !== undefined) highlight.color = normalizeHighlightColor(color);
      highlight.claimId = nextClaimId;
      await article.save();
      enqueueHighlightEmbedding({ highlight, article });
      res.status(200).json(mapHighlightWithArticle(article, highlight));
    } catch (error) {
      console.error("❌ Error organizing highlight:", error);
      res.status(500).json({ error: 'Failed to organize highlight.' });
    }
  });

  router.post('/api/highlights/:id/link-claim', authenticateToken, async (req, res) => {
    try {
      const userId = req.user.id;
      const highlightId = req.params.id;
      if (!mongoose.Types.ObjectId.isValid(highlightId)) {
        return res.status(400).json({ error: 'Invalid highlight ID format.' });
      }
      const claimObjectId = parseClaimId(req.body?.claimId);
      if (!claimObjectId) {
        return res.status(400).json({ error: 'claimId is required.' });
      }

      const evidenceArticle = await Article.findOne({ userId, 'highlights._id': new mongoose.Types.ObjectId(highlightId) });
      if (!evidenceArticle) {
        return res.status(404).json({ error: 'Highlight not found.' });
      }
      const evidenceHighlight = evidenceArticle.highlights.id(highlightId);

      const claimArticle = await Article.findOne({ userId, 'highlights._id': claimObjectId });
      const claimHighlight = claimArticle?.highlights?.id(claimObjectId) || null;
      if (!claimHighlight || normalizeItemType(claimHighlight.type, 'note') !== 'claim') {
        return res.status(400).json({ error: 'claimId must reference one of your claim highlights.' });
      }
      if (String(claimHighlight._id) === String(evidenceHighlight._id)) {
        return res.status(400).json({ error: 'An evidence highlight cannot link to itself as a claim.' });
      }

      evidenceHighlight.type = 'evidence';
      evidenceHighlight.claimId = claimHighlight._id;
      await evidenceArticle.save();
      enqueueHighlightEmbedding({ highlight: evidenceHighlight, article: evidenceArticle });
      res.status(200).json(mapHighlightWithArticle(evidenceArticle, evidenceHighlight));
    } catch (error) {
      console.error("❌ Error linking highlight evidence to claim:", error);
      res.status(500).json({ error: 'Failed to link evidence to claim.' });
    }
  });

  router.get('/api/highlights/:id/claim', authenticateToken, async (req, res) => {
    try {
      const userId = new mongoose.Types.ObjectId(req.user.id);
      const claimId = req.params.id;
      if (!mongoose.Types.ObjectId.isValid(claimId)) {
        return res.status(400).json({ error: 'Invalid highlight ID format.' });
      }
      const claimObjectId = new mongoose.Types.ObjectId(claimId);

      const claimRows = await Article.aggregate([
        { $match: { userId } },
        { $unwind: '$highlights' },
        {
          $match: {
            'highlights._id': claimObjectId,
            'highlights.type': 'claim'
          }
        },
        {
          $project: {
            _id: '$highlights._id',
            articleId: '$_id',
            articleTitle: '$title',
            text: '$highlights.text',
            note: '$highlights.note',
            tags: '$highlights.tags',
            type: '$highlights.type',
            claimId: '$highlights.claimId',
            createdAt: '$highlights.createdAt'
          }
        }
      ]);
      const claim = claimRows[0];
      if (!claim) {
        return res.status(404).json({ error: 'Claim highlight not found.' });
      }

      const evidence = await Article.aggregate([
        { $match: { userId } },
        { $unwind: '$highlights' },
        {
          $match: {
            'highlights.type': 'evidence',
            'highlights.claimId': claimObjectId
          }
        },
        { $sort: { 'highlights.createdAt': -1 } },
        {
          $project: {
            _id: '$highlights._id',
            articleId: '$_id',
            articleTitle: '$title',
            text: '$highlights.text',
            note: '$highlights.note',
            tags: '$highlights.tags',
            type: '$highlights.type',
            claimId: '$highlights.claimId',
            createdAt: '$highlights.createdAt'
          }
        }
      ]);

      res.status(200).json({ claim, evidence });
    } catch (error) {
      console.error("❌ Error fetching claim evidence:", error);
      res.status(500).json({ error: 'Failed to fetch claim evidence.' });
    }
  });

  return router;
};

module.exports = {
  buildFeedbackHighlightRouter
};
