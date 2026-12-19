// Writers: a whole site's pieces on the Books shelf, read one at a time with a ribbon at your place.
const { isValidObjectId } = require('mongoose');
const { findArchive, attachSaved, bindIn, finish, readWriters, writerView } = require('../../services/writerArchive');

module.exports = (router, { Article, ArticleReadingState, Writer, authenticateToken, saveLink, toTrimmedString, fetchImpl }) => {
  if (!Writer) return;
  const read = (req, id = null) => readWriters({ Writer, Article, ArticleReadingState, userId: req.user.id, id });
  const one = async req => (isValidObjectId(req.params.id) ? (await read(req, req.params.id))[0] || null : null);
  const missing = res => res.status(404).json({ error: 'That writer is not on your shelf.' });
  const failed = (res, what) => (error) => {
    console.error(`Error ${what}:`, error);
    res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : 'That did not work just now. Try it again.' });
  };

  router.get('/api/writers', authenticateToken, async (req, res) => {
    try {
      res.json({ writers: (await read(req)).map(found => writerView(found)) });
    } catch (error) { failed(res, 'reading writers')(error); }
  });

  /* A site pasted: every piece on it, bound oldest first. Pasting a site
     already on the shelf binds in what it published since, and keeps your place. */
  router.post('/api/writers', authenticateToken, async (req, res) => {
    const url = toTrimmedString(req.body?.url);
    if (!url) return res.status(400).json({ error: 'Paste the writer’s site.' });
    let found;
    try {
      found = await findArchive({ url, fetchImpl });
    } catch (error) {
      return res.status(422).json({ error: 'That site could not be read. Check the address and try again.' });
    }
    if (!found.pieces.length) return res.status(422).json({ error: 'No archive of pieces was found on that site.' });
    try {
      const held = await Writer.findOne({ userId: req.user.id, site: found.site });
      const writer = held ? bindIn(held, found) : new Writer({ userId: req.user.id, ...found });
      await attachSaved({ writer, Article, ArticleReadingState, keepRibbon: Boolean(held) });
      await writer.save();
      const [view] = await read(req, writer._id);
      res.status(held ? 200 : 201).json({ writer: writerView(view) });
    } catch (error) { failed(res, 'binding the writer')(error); }
  });

  router.get('/api/writers/:id', authenticateToken, async (req, res) => {
    try {
      const found = await one(req);
      if (!found) return missing(res);
      res.json({ writer: writerView(found, { pieces: true }) });
    } catch (error) { failed(res, 'reading the writer')(error); }
  });

  /* Opening a piece saves it to the Library the first time, like any pasted
     link, so marks and the desk work on it. Choosing a piece you haven't read
     puts the ribbon there; rereading an old one leaves it where it was. */
  router.post('/api/writers/:id/pieces/:index/open', authenticateToken, async (req, res) => {
    try {
      const found = await one(req);
      if (!found) return missing(res);
      const { writer } = found;
      const index = Number(req.params.index);
      const piece = writer.pieces[index];
      if (!piece) return res.status(404).json({ error: 'That piece is not in this writer’s archive.' });
      if (!piece.articleId || !(await Article.exists({ _id: piece.articleId, userId: req.user.id }))) {
        const saved = await saveLink({ userId: req.user.id, url: piece.url, title: piece.title, author: writer.name });
        piece.articleId = saved.article._id;
      }
      if (!piece.readAt) writer.ribbon = index;
      await writer.save();
      res.json({ articleId: piece.articleId });
    } catch (error) { failed(res, 'opening the piece')(error); }
  });

  // Read, by your say-so.
  router.put('/api/writers/:id/pieces/:index/read', authenticateToken, async (req, res) => {
    try {
      const found = await one(req);
      if (!found) return missing(res);
      const { writer } = found;
      const index = Number(req.params.index);
      if (!writer.pieces[index]) return res.status(404).json({ error: 'That piece is not in this writer’s archive.' });
      finish(writer, index);
      await writer.save();
      const [view] = await read(req, writer._id);
      res.json({ writer: writerView(view, { pieces: true }) });
    } catch (error) { failed(res, 'marking the piece')(error); }
  });

  router.put('/api/writers/:id', authenticateToken, async (req, res) => {
    try {
      if (!isValidObjectId(req.params.id)) return missing(res);
      const writer = await Writer.findOneAndUpdate({ _id: req.params.id, userId: req.user.id }, { $set: { newestFirst: Boolean(req.body?.newestFirst) } });
      if (!writer) return missing(res);
      const [view] = await read(req, writer._id);
      res.json({ writer: writerView(view, { pieces: true }) });
    } catch (error) { failed(res, 'turning the order')(error); }
  });

  // Off the shelf. What you read stays in the Library.
  router.delete('/api/writers/:id', authenticateToken, async (req, res) => {
    try {
      if (!isValidObjectId(req.params.id)) return res.sendStatus(404);
      const { deletedCount } = await Writer.deleteOne({ _id: req.params.id, userId: req.user.id });
      res.sendStatus(deletedCount ? 204 : 404);
    } catch (error) { failed(res, 'taking the writer off the shelf')(error); }
  });
};
