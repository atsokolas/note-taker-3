const express = require('express');

// What you leave set in a room, the same on every device. Last write wins: these are settings, not writing.
const NAME = /^[\w.:-]{1,120}$/, MOST = 64 * 1024;
function buildReaderStateRouter({ authenticateToken, ReaderState }) {
  const router = express.Router();
  const handle = fn => (req, res) => fn(req, res).catch(() => res.status(500).json({ error: 'Could not reach how your rooms are set.' }));
  router.use('/api/reader-state', authenticateToken, (req, res, next) => {
    res.set('Cache-Control', 'no-store, private');
    if (req.agentToken) return res.status(403).json({ error: 'Only you change how your rooms are set.' });
    next();
  });
  router.get('/api/reader-state', handle(async (req, res) => {
    const rows = await ReaderState.find({ userId: req.user.id }).lean();
    res.json(Object.fromEntries(rows.map(row => [row.key, row.value])));
  }));
  router.put('/api/reader-state/:key', handle(async (req, res) => {
    const { key } = req.params, value = req.body?.value;
    if (!NAME.test(key) || value === undefined || JSON.stringify(value).length > MOST) return res.status(400).json({ error: 'Choose a short name and a value under 64 KB.' });
    await ReaderState.updateOne({ userId: req.user.id, key }, { $set: { value } }, { upsert: true });
    res.json({ [key]: value });
  }));
  return router;
}
module.exports = { buildReaderStateRouter };
