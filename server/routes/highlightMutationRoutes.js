const express = require('express');
const { createHash } = require('node:crypto');
const thoughtHash = value => createHash('sha256').update(String(value || '')).digest('hex');
const {
  DEFAULT_HIGHLIGHT_COLOR,
  buildHighlightDocument,
  normalizeHighlightColor,
  serializeHighlightWithArticle
} = require('../utils/highlightUtils');
const { createWikiSourceEvent } = require('../services/wikiSourceEventService');
const { processWikiSourceEvent } = require('../services/wikiMaintenanceOrchestrator');
const { recordSourceCorrection } = require('../services/authoredSourceCorrection');
const { absorbPassage } = require('../utils/passages');
const { pencilOf } = require('../services/agentTokenService');
const { marksOfReading } = require('../services/closedBooks');

const buildHighlightMutationRouter = ({
  mongoose,
  authenticateToken,
  authenticateCapture = authenticateToken,
  Article,
  normalizeTags,
  enqueueHighlightEmbedding,
  deleteHighlightEmbeddingState = async () => {},
  markTourSignal,
  normalizeItemType,
  parseClaimId,
  WikiPage = null,
  WikiRevision = null,
  WikiSourceEvent = null,
  WikiMaintenanceRun = null,
  NotebookEntry = null,
  TagMeta = null,
  Question = null
}) => {
  const router = express.Router();

  const emitWikiSourceEvent = async (payload = {}) => {
    try {
      const event = await createWikiSourceEvent({ WikiSourceEvent, ...payload });
      if (event && WikiPage) {
        processWikiSourceEvent({
          sourceEvent: event,
          userId: payload.userId,
          models: { WikiSourceEvent, WikiPage, WikiRevision, WikiMaintenanceRun, Article, NotebookEntry, TagMeta, Question }
        }).catch(error => console.error('Failed processing wiki source event:', error));
      }
    } catch (error) {
      console.error('Failed creating wiki source event:', error);
    }
  };

  router.get('/api/resurface', authenticateToken, async (req, res) => {
    try {
      const userId = new mongoose.Types.ObjectId(req.user.id);

      const countAgg = await Article.aggregate([
        { $match: { userId } },
        { $unwind: '$highlights' },
        { $count: 'total' }
      ]);
      const totalHighlights = countAgg[0]?.total || 0;

      if (totalHighlights === 0) {
        return res.status(200).json({ dailyRandomHighlights: [] });
      }

      const sampleSize = Math.min(5, totalHighlights);

      const dailyRandomHighlights = await Article.aggregate([
        { $match: { userId } },
        { $unwind: '$highlights' },
        { $project: {
            _id: '$highlights._id',
            text: '$highlights.text',
            tags: '$highlights.tags',
            color: '$highlights.color',
            articleTitle: '$title',
            articleId: '$_id',
            createdAt: '$highlights.createdAt'
        } },
        { $sample: { size: sampleSize } }
      ]);

      res.status(200).json({ dailyRandomHighlights });
    } catch (error) {
      console.error("❌ Error building resurface feed:", error);
      res.status(500).json({ error: "Failed to load resurfacing highlights." });
    }
  });

  router.post('/articles/:id/highlights', authenticateCapture, async (req, res) => {
    try {
      const { id } = req.params;
      const { text, note, tags, anchor, color, captureId } = req.body;
      const userId = req.user.id;

      const typed = typeof text === 'string' ? text.trim() : '';
      const thought = typeof note === 'string' ? note.trim() : '';
      const page = Number.isInteger(req.body.page) && req.body.page > 0 ? req.body.page : undefined;
      /* A passage, a thought written beside a book with no passage under it,
         or a page of one folded with only a #word (a dog-ear). */
      if (typed ? typed.length < 3 : !thought && !(page && normalizeTags(tags).length)) {
        return res.status(400).json({ error: "Highlight text is required." });
      }
      if (captureId !== undefined && (typeof captureId !== 'string' || !/^[a-f0-9]{24}$/.test(captureId))) {
        return res.status(400).json({ error: 'That saved passage is missing its capture details.' });
      }

      const article = await Article.findOne({ _id: id, userId });
      if (!article) {
        return res.status(404).json({ error: "Article not found or you do not have permission to add highlight." });
      }
      /* A passage typed at the desk may be one already marked on the Kindle,
         or only its ends: the note joins the mark that is there. A selection
         in an article has its own anchor, and stays its own mark. An agent's
         passage joins only a mark already in pencil: a mark of yours stays
         ink, so striking the agent's words can never take yours with them. */
      const pencil = pencilOf(req);
      const joinable = marksOfReading(article).filter(mark => !pencil || mark.pencil);
      const held = typed && !anchor ? absorbPassage(joinable, { text: typed, note: thought }) : null;
      if (held) {
        held.page = held.page || page;
        held.tags = normalizeTags([...(held.tags || []), ...normalizeTags(tags)]);
        if (thought) held.pencil = pencil || held.pencil;
        await article.save();
        return res.status(200).json({
          article,
          highlight: serializeHighlightWithArticle(article, held, { includeAnchor: true, normalizeItemType })
        });
      }
      const highlight = {
        ...buildHighlightDocument({ text: typed, note: thought, tags, color, anchor, page, normalizeTags }),
        pencil
      };
      let updatedArticle;
      if (captureId) {
        // Claim the mark once even if the first acknowledgement never arrives.
        const markId = createHash('sha256').update(JSON.stringify([userId, id, captureId])).digest('hex').slice(0, 24);
        updatedArticle = await Article.findOneAndUpdate(
          { _id: id, userId, 'highlights._id': { $ne: markId } },
          { $push: { highlights: { ...highlight, _id: markId } } },
          { new: true, runValidators: true }
        );
        if (!updatedArticle) {
          const latest = await Article.findOne({ _id: id, userId });
          const saved = latest?.highlights?.find(row => String(row._id) === markId);
          if (!saved || saved.text !== typed) return res.status(409).json({ error: 'That saved passage changed. Open the article to check it.' });
          return res.status(200).json({ article: latest, highlight: serializeHighlightWithArticle(latest, saved, { includeAnchor: true, normalizeItemType }) });
        }
      } else {
        article.highlights.push(highlight);
        updatedArticle = await article.save();
      }

      const createdHighlight = updatedArticle.highlights?.at(-1);
      if (createdHighlight) {
        enqueueHighlightEmbedding({ highlight: createdHighlight, article: updatedArticle });
        await markTourSignal(req.user.id, 'firstHighlightCaptured', 'highlight_captured');
        await emitWikiSourceEvent({
          userId,
          sourceType: 'highlight',
          sourceObjectId: createdHighlight._id,
          parentObjectId: updatedArticle._id,
          provider: 'library',
          eventType: 'created',
          title: updatedArticle.title,
          summary: [createdHighlight.text, createdHighlight.note].filter(Boolean).join(' - '),
          url: updatedArticle.url,
          sourceUpdatedAt: createdHighlight.createdAt || updatedArticle.updatedAt || new Date(),
          metadata: { route: 'add-highlight' }
        });
      }
      /* A highlight is a subdocument: it belongs to the article by containment
         and carries no articleId of its own. Returning the raw subdocument told
         every caller the highlight had no article — an agent read that as its
         own write having failed and reported five saved highlights as unattached.
         Read and update already serialize; create now says the same thing. */
      res.status(200).json({
        article: updatedArticle,
        highlight: createdHighlight
          ? serializeHighlightWithArticle(updatedArticle, createdHighlight, {
            includeAnchor: true,
            normalizeItemType
          })
          : null
      });
    } catch (error) {
      console.error("❌ Error adding highlight:", error);
      if (error.name === 'CastError') {
        return res.status(400).json({ error: "Invalid article ID format." });
      }
      res.status(500).json({ error: "Failed to add highlight.", details: error.message });
    }
  });

  // The receipt lives with the existing source-bound note. Conditional updates
  // serialize reader edits and concurrent retries without a separate thought store.
  router.post('/articles/:articleId/highlights/:highlightId/thoughts', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const { articleId, highlightId } = req.params;
    const { thought, operationId, expectedNoteHash, expectedNoteRevision, expectedPassageHash, explicitlyRequested } = req.body || {};
    if (explicitlyRequested !== true || typeof thought !== 'string' || !thought.trim()
      || thought.length > 6000 || typeof operationId !== 'string'
      || !/^[a-zA-Z0-9_-]{16,128}$/.test(operationId)
      || !/^[a-f0-9]{64}$/.test(expectedNoteHash || '')
      || !/^[a-f0-9]{64}$/.test(expectedPassageHash || '')
      || !Number.isSafeInteger(expectedNoteRevision) || expectedNoteRevision < 0) {
      return res.status(400).json({ error: 'An explicitly requested thought needs its source snapshot and a stable operationId.' });
    }
    const requestHash = thoughtHash(JSON.stringify({ thought, expectedNoteHash, expectedNoteRevision, expectedPassageHash }));
    const receiptFor = operation => ({
      status: 'saved', articleId, highlightId, operationId,
      noteHash: operation.noteHash, noteRevision: operation.noteRevision,
      savedAt: operation.savedAt, nextStep: 'Thought saved privately on this source. Reread context for the current note.'
    });
    try {
      const load = () => Article.findOne({ _id: articleId, userId: req.user.id });
      const article = await load();
      const highlight = article?.highlights?.id(highlightId);
      if (!highlight) return res.status(404).json({ error: 'Source highlight not found.' });
      const prior = highlight.thoughtOperations?.find(operation => operation.operationId === operationId);
      if (prior) return prior.requestHash === requestHash
        ? res.json(receiptFor(prior))
        : res.status(409).json({ error: 'operationId was already used for a different thought.' });
      if (thoughtHash(highlight.note) !== expectedNoteHash || (highlight.noteRevision || 0) !== expectedNoteRevision
        || thoughtHash(highlight.text) !== expectedPassageHash) {
        return res.status(409).json({ error: 'The reader note or source changed. Reread and reconcile before saving; keep your draft.' });
      }
      if ((highlight.thoughtOperations?.length || 0) >= 1000) return res.status(409).json({ error: 'This source has reached its thought receipt limit. Keep your draft.' });
      const nextNote = highlight.note ? `${highlight.note}\n\n${thought}` : thought;
      if (nextNote.length > 60000) return res.status(400).json({ error: 'This source note is too long to append. Keep your draft.' });
      const operation = { operationId, requestHash, noteHash: thoughtHash(nextNote), noteRevision: expectedNoteRevision + 1, savedAt: new Date() };
      const updated = await Article.findOneAndUpdate({
        _id: articleId, userId: req.user.id,
        highlights: { $elemMatch: {
          _id: highlight._id, text: highlight.text,
          note: highlight.note == null ? { $in: [null, ''] } : highlight.note,
          noteRevision: expectedNoteRevision === 0 ? { $in: [null, 0] } : expectedNoteRevision,
          'thoughtOperations.operationId': { $ne: operationId }
        } }
      }, {
        $set: { 'highlights.$.note': nextNote, 'highlights.$.noteRevision': operation.noteRevision },
        $push: { 'highlights.$.thoughtOperations': operation },
        $inc: { __v: 1 }
      }, { new: true, runValidators: true });
      if (!updated) {
        const current = (await load())?.highlights?.id(highlightId);
        const won = current?.thoughtOperations?.find(row => row.operationId === operationId);
        if (won?.requestHash === requestHash) return res.json(receiptFor(won));
        return res.status(409).json({ error: 'The reader note or source changed. Reread and reconcile before saving; keep your draft.' });
      }
      const saved = updated.highlights.id(highlightId);
      enqueueHighlightEmbedding({ highlight: saved, article: updated });
      return res.json(receiptFor(operation));
    } catch (error) {
      return res.status(error.name === 'CastError' ? 400 : 500).json({ error: 'Thought save did not settle. Retry the same operationId and identical arguments.' });
    }
  });

  router.patch('/articles/:articleId/highlights/:highlightId', authenticateToken, async (req, res) => {
    try {
        const { articleId, highlightId } = req.params;
        const { note, tags, type, claimId, color, text } = req.body;
        const userId = req.user.id;

        const article = await Article.findOne({ _id: articleId, userId: userId });
        if (!article) {
            return res.status(404).json({ error: "Article not found or you do not have permission to modify it." });
        }

        const highlight = article.highlights.id(highlightId);
        if (!highlight) {
            return res.status(404).json({ error: "Highlight not found in this article." });
        }

        const previousText = highlight.text;
        const previousNote = highlight.note;
        const previousRevision = highlight.noteRevision || 0;
        let textChanged = false;
        if (text !== undefined) {
          const nextText = typeof text === 'string' ? text.trim() : '';
          if (nextText.length < 3) {
            return res.status(400).json({ error: 'Highlight text is required.' });
          }
          if (nextText !== String(highlight.text || '')) {
            highlight.text = nextText;
            textChanged = true;
          }
        }

        highlight.note = note !== undefined ? note : highlight.note;
        highlight.tags = tags !== undefined ? normalizeTags(tags) : highlight.tags;
        if (color !== undefined) {
          highlight.color = normalizeHighlightColor(color);
        }
        if (type !== undefined) {
          const nextType = normalizeItemType(type, '');
          if (!nextType) {
            return res.status(400).json({ error: 'type must be one of claim, evidence, note.' });
          }
          highlight.type = nextType;
          if (nextType !== 'evidence') {
            highlight.claimId = null;
          }
        }
        if (claimId !== undefined) {
          const nextClaimId = parseClaimId(claimId);
          if (claimId !== null && claimId !== '' && !nextClaimId) {
            return res.status(400).json({ error: 'Invalid claimId.' });
          }
          highlight.claimId = nextClaimId;
        }
        const finalType = normalizeItemType(highlight.type, 'note');
        if (finalType === 'evidence' && highlight.claimId) {
          const claimArticle = await Article.findOne({ userId, 'highlights._id': highlight.claimId }).select('highlights');
          const claimHighlight = claimArticle?.highlights?.id(highlight.claimId) || null;
          if (!claimHighlight || normalizeItemType(claimHighlight.type, 'note') !== 'claim') {
            return res.status(400).json({ error: 'claimId must reference one of your claim highlights.' });
          }
          if (String(claimHighlight._id) === String(highlight._id)) {
            return res.status(400).json({ error: 'An evidence highlight cannot link to itself as a claim.' });
          }
        } else if (finalType !== 'evidence') {
          highlight.claimId = null;
        }

        // Set only the named highlight fields, never write a stale document's
        // highlight array over an atomic thought append or its receipt ledger.
        const changes = {};
        for (const field of ['note', 'tags', 'color', 'type', 'claimId', 'text']) {
          if (req.body[field] !== undefined || (field === 'claimId' && type !== undefined)) changes[`highlights.$.${field}`] = highlight[field];
        }
        if (note !== undefined) changes['highlights.$.noteRevision'] = previousRevision + 1;
        const settled = await Article.findOneAndUpdate({
          _id: articleId, userId,
          highlights: { $elemMatch: { _id: highlight._id, text: previousText,
            note: previousNote == null ? { $in: [null, ''] } : previousNote,
            noteRevision: previousRevision === 0 ? { $in: [null, 0] } : previousRevision } }
        }, { $set: changes, $inc: { __v: 1 } }, { new: true, runValidators: true });
        if (!settled) return res.status(409).json({ error: 'This highlight changed elsewhere. Keep your draft and reload.' });
        article.highlights = settled.highlights;

        /* The saved document already holds the change; re-reading it by id was a
           round trip to be told what we had just written. */
        const updatedHighlight = article.highlights.id(highlightId);
        enqueueHighlightEmbedding({ highlight: updatedHighlight, article: article });
        if (textChanged) {
          await recordSourceCorrection({
            WikiSourceEvent,
            userId,
            sourceType: 'highlight',
            sourceObjectId: updatedHighlight._id,
            parentObjectId: article._id,
            provider: 'library',
            title: article.title,
            url: article.url,
            previousText,
            text: updatedHighlight.text,
            sourceUpdatedAt: article.updatedAt || new Date(),
            metadata: { route: 'update-highlight-text' }
          });
        } else {
          await emitWikiSourceEvent({
            userId,
            sourceType: 'highlight',
            sourceObjectId: updatedHighlight._id,
            parentObjectId: article._id,
            provider: 'library',
            eventType: 'updated',
            title: article.title,
            summary: [updatedHighlight.text, updatedHighlight.note].filter(Boolean).join(' - '),
            url: article.url,
            sourceUpdatedAt: article.updatedAt || new Date(),
            metadata: { route: 'update-highlight' }
          });
        }
        res.status(200).json(
          serializeHighlightWithArticle(article, updatedHighlight, {
            includeAnchor: true,
            normalizeItemType
          })
        );
    } catch (error) {
        console.error("❌ Error updating highlight:", error);
        if (error.name === 'CastError') {
            return res.status(400).json({ error: "Invalid ID format." });
        }
        res.status(500).json({ error: "Failed to update highlight.", details: error.message });
    }
  });

  router.delete('/articles/:articleId/highlights/:highlightId', authenticateToken, async (req, res) => {
    try {
        const { articleId, highlightId } = req.params;
        const userId = req.user.id;

        const article = await Article.findOne({ _id: articleId, userId: userId });
        if (!article) {
            return res.status(404).json({ error: "Article not found or you do not have permission to modify it." });
        }

        article.highlights.pull(highlightId);
        await article.save();
        await deleteHighlightEmbeddingState({ userId, highlightId });

        /* Re-read only for the populated folder the response carries, and named
           by owner like every other query here. */
        const updatedArticle = await Article.findOne({ _id: articleId, userId }).populate({ path: 'folder', match: { userId } });
        res.status(200).json(updatedArticle);
    } catch (error) {
        console.error("❌ Error deleting highlight:", error);
        if (error.name === 'CastError') {
            return res.status(400).json({ error: "Invalid ID format." });
        }
        res.status(500).json({ error: "Failed to delete highlight.", details: error.message });
    }
  });

  return router;
};

module.exports = {
  buildHighlightMutationRouter
};
