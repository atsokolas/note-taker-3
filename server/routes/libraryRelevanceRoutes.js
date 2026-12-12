const express = require('express');
const {
  LIBRARY_RELEVANCE_VIEWS,
  buildLibraryRelevancePage,
  buildLibrarySourceDetail
} = require('../services/libraryRelevanceService');
const {
  buildMixedLibraryRelevancePage,
  decodeCursor
} = require('../services/libraryMixedSourceService');
const {
  buildLibraryRoomProjection,
  buildLibraryShelvesProjection
} = require('../services/libraryRoomProjectionService');
const { buildTrail } = require('../services/readingTrail');
const { buildReadingMap } = require('../services/readingMapService');
const { buildCommonplaceBook } = require('../services/commonplaceBook');

const parseLimit = value => {
  if (value === undefined || value === null || value === '') return 40;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return undefined;
  return Math.min(parsed, 100);
};
const isObjectId = value => /^[a-f\d]{24}$/i.test(String(value || '').trim());

const buildLibraryRelevanceRouter = ({
  authenticateToken,
  getFoldersWithCounts,
  // Tests hand the trail its retrieval and model; the app uses the real ones.
  trail = {},
  ...models
} = {}) => {
  const router = express.Router();

  router.get('/api/library/shelves', authenticateToken, async (req, res) => {
    const showSuppressed = String(req.query.showSuppressed || '0').trim();
    if (!['0', '1'].includes(showSuppressed)) {
      return res.status(400).json({ error: 'showSuppressed must be 0 or 1.' });
    }
    try {
      const shelves = await buildLibraryShelvesProjection({
        userId: req.user.id,
        models,
        getFoldersWithCounts,
        navigationOnly: req.query.projection === 'navigation',
        includeSuppressed: showSuppressed === '1'
      });
      return res.status(200).json({
        room: 'library',
        shelves,
        generatedAt: new Date().toISOString()
      });
    } catch (error) {
      console.error('Error building Library shelves projection:', error);
      return res.status(500).json({ error: 'Failed to load Library shelves.' });
    }
  });

  router.get('/api/library/room', authenticateToken, async (req, res) => {
    const view = String(req.query.view || 'recent').trim();
    if (!LIBRARY_RELEVANCE_VIEWS.includes(view)) {
      return res.status(400).json({
        error: `view must be one of: ${LIBRARY_RELEVANCE_VIEWS.join(', ')}.`
      });
    }
    const limit = parseLimit(req.query.limit);
    if (limit === undefined) {
      return res.status(400).json({ error: 'limit must be a positive integer.' });
    }
    const showSuppressed = String(req.query.showSuppressed || '0').trim();
    if (!['0', '1'].includes(showSuppressed)) {
      return res.status(400).json({ error: 'showSuppressed must be 0 or 1.' });
    }

    try {
      const projection = await buildLibraryRoomProjection({
        userId: req.user.id,
        models,
        getFoldersWithCounts,
        view,
        limit,
        includeSuppressed: showSuppressed === '1'
      });
      return res.status(200).json({
        room: 'library',
        view,
        sourceScope: 'mixed',
        ...projection,
        generatedAt: new Date().toISOString()
      });
    } catch (error) {
      console.error('Error building Library room projection:', error);
      return res.status(500).json({ error: 'Failed to load Library.' });
    }
  });

  /* Everything read, as one picture. Cached per reader until the library or
     the writing that names its blind spots changes. */
  router.get('/api/library/map', authenticateToken, async (req, res) => {
    try {
      return res.status(200).json(await buildReadingMap({ userId: req.user.id, models }));
    } catch (error) {
      console.error('Error building reading map:', error);
      return res.status(500).json({ error: 'Failed to draw the reading map.' });
    }
  });

  // A year of passages as a book. With no year, the latest year you marked.
  router.get('/api/library/book', authenticateToken, async (req, res) => {
    const year = req.query.year === undefined ? undefined : Number(req.query.year);
    if (year !== undefined && !(Number.isInteger(year) && year >= 1900 && year <= 9999)) {
      return res.status(400).json({ error: 'year must be a four-digit year.' });
    }
    try {
      return res.status(200).json(await buildCommonplaceBook({ userId: req.user.id, year, models }));
    } catch (error) {
      console.error('Error setting the commonplace book:', error);
      return res.status(500).json({ error: 'Failed to set the book.' });
    }
  });

  router.get('/api/library/relevance', authenticateToken, async (req, res) => {
    const view = String(req.query.view || 'recent').trim();
    if (!LIBRARY_RELEVANCE_VIEWS.includes(view)) {
      return res.status(400).json({
        error: `view must be one of: ${LIBRARY_RELEVANCE_VIEWS.join(', ')}.`
      });
    }
    const limit = parseLimit(req.query.limit);
    if (limit === undefined) {
      return res.status(400).json({ error: 'limit must be a positive integer.' });
    }
    const sourceScope = String(req.query.sourceScope || 'articles').trim();
    if (!['articles', 'mixed'].includes(sourceScope)) {
      return res.status(400).json({ error: 'sourceScope must be articles or mixed.' });
    }
    const showSuppressed = String(req.query.showSuppressed || '0').trim();
    if (!['0', '1'].includes(showSuppressed)) {
      return res.status(400).json({ error: 'showSuppressed must be 0 or 1.' });
    }
    const cursor = String(req.query.cursor || '').trim();
    if (cursor && sourceScope !== 'mixed') {
      return res.status(400).json({ error: 'cursor requires sourceScope=mixed.' });
    }
    if (cursor) {
      try {
        decodeCursor(cursor, view);
      } catch (error) {
        return res.status(400).json({ error: error.message });
      }
    }

    try {
      const page = sourceScope === 'mixed'
        ? await buildMixedLibraryRelevancePage({
          userId: req.user.id,
          models,
          view,
          limit,
          cursor,
          includeSuppressed: showSuppressed === '1'
        })
        : await buildLibraryRelevancePage({
          userId: req.user.id,
          models,
          view,
          limit
        });
      return res.status(200).json({
        view,
        sourceScope,
        ...page,
        generatedAt: new Date().toISOString()
      });
    } catch (error) {
      console.error('Error building Library relevance:', error);
      return res.status(500).json({ error: 'Failed to load Library relevance.' });
    }
  });

  router.get('/api/library/relevance/:articleId', authenticateToken, async (req, res) => {
    const articleId = String(req.params.articleId || '').trim();
    if (!isObjectId(articleId)) {
      return res.status(400).json({ error: 'articleId must be a valid object id.' });
    }

    try {
      const source = await buildLibrarySourceDetail({
        userId: req.user.id,
        articleId,
        models
      });
      if (!source) {
        return res.status(404).json({ error: 'Library source not found.' });
      }
      return res.status(200).json({
        source,
        generatedAt: new Date().toISOString()
      });
    } catch (error) {
      console.error('Error building Library source detail:', error);
      return res.status(500).json({ error: 'Failed to load Library source context.' });
    }
  });

  // What to read next on a subject: your pieces first, the gap, and the
  // works from outside that fill it. The service says what qualifies.
  router.get('/api/library/trail', authenticateToken, async (req, res) => {
    const subject = String(req.query.subject || '').replace(/\s+/g, ' ').trim();
    if (!subject || subject.length > 120) {
      return res.status(400).json({ error: 'Name a subject of up to 120 characters.' });
    }
    try {
      return res.status(200).json(await buildTrail({ userId: req.user.id, subject, models, ...trail }));
    } catch (error) {
      console.error('Error laying a reading trail:', error);
      return res.status(500).json({ error: 'Failed to lay the trail.' });
    }
  });

  return router;
};

module.exports = {
  buildLibraryRelevanceRouter,
  isObjectId,
  parseLimit
};
