const express = require('express');
const { changesAfter } = require('../services/journal');

const MOST = 500;

/* What changed in the reader's Noeis after the last line a caller saw, from
   the journal: `?after=<id>&limit=`. Each line names a record and whose hand
   changed it; the caller reads the record through its own route. Pass the
   last id back as `after` until `more` is false. */
const buildChangesRouter = ({ authenticateToken, changes = changesAfter }) => {
  const router = express.Router();

  router.get('/api/changes', authenticateToken, async (req, res) => {
    const limit = Math.min(MOST, Math.max(1, Number.parseInt(String(req.query.limit), 10) || 200));
    const work = !req.agentToken || (req.agentToken.scopes || []).includes('work');
    try {
      const lines = await changes({ userId: req.user.id, after: String(req.query.after || ''), limit: limit + 1, work });
      const more = lines.length > limit;
      return res.json({ changes: lines.slice(0, limit), more });
    } catch (error) {
      console.error('[changes] read failed', error.message);
      return res.status(500).json({ error: 'The changes could not be read.' });
    }
  });

  return router;
};

module.exports = { buildChangesRouter };
