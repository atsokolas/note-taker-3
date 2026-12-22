const express = require('express');
const { shaped, z } = require('../utils/requestShape');
const { serializeHighlightWithArticle } = require('../utils/highlightUtils');
const { deriveImportedTitle } = require('../services/importTitleService');
const { pencilOf } = require('../services/agentTokenService');
const { createWikiSourceEvent } = require('../services/wikiSourceEventService');
const { processWikiSourceEvent } = require('../services/wikiMaintenanceOrchestrator');
const { isProceduralShelf } = require('../lib/proceduralShelf');
const { firstGraphOf } = require('../lib/feedHome');
const {
  fetchArticleBody: readArticleBody,
  fetchReadableArticle: defaultFetchReadableArticle
} = require('../services/readableArticle');
const { isGoneStatus } = require('../lib/publicUrlFetch');
const { applyDefaultArticleVisibility } = require('../utils/articleVisibility');
const { sameName } = require('../utils/sameName');

const ARTICLE_PLACEMENTS = new Set(['stream', 'later', 'setAside', 'reading', 'inbox']);

const noteShape = z.object({
  title: z.string().max(500).optional(),
  content: z.string().nullish(),
  checklist: z.array(z.object({ text: z.unknown(), done: z.unknown() }).passthrough()).max(500).nullish()
});
/* Opens closer together than this are one visit. */
const VISIT_GAP_MS = 30 * 60 * 1000;

const hasText = (value) => String(value || '').replace(/<[^>]*>/g, '').trim().length > 0;

const normalizeArticlePlacement = (value) => {
  const candidate = String(value || '').trim();
  if (!candidate) return 'stream';
  return ARTICLE_PLACEMENTS.has(candidate) ? candidate : '';
};

const buildLegacyContentRouter = ({
  authenticateToken,
  mongoose,
  Note,
  normalizeChecklist,
  Folder,
  Article,
  ArticleReadingState = null,
  enqueueArticleEmbedding,
  deleteArticleEmbeddingState,
  getFoldersWithCounts,
  normalizeItemType,
  fetchReadableArticle = defaultFetchReadableArticle,
  WikiPage = null,
  WikiRevision = null,
  WikiSourceEvent = null,
  WikiMaintenanceRun = null,
  NotebookEntry = null,
  TagMeta = null,
  Question = null
}) => {
  const router = express.Router();

  /* An agent saving through the API knows a title and a URL; it rarely holds the
     body the browser extension reads off the page. Left alone that lands a shell
     in the Library, and the reader falls back to a highlight-only edition — the
     highlights survive, the article never arrives.

     The edition save door already had this problem and already solved it, so
     this fetches the way that one does. The URL comes from outside, and
     fetchReadableArticle goes through the public-URL guard: no localhost, no
     private address, every redirect re-checked. A plainer fetcher here would
     have let a caller point the server at its own metadata service and read the
     answer back out of their Library. */
  const fetchArticleBody = async (url) => {
    let status = 0;
    const content = await readArticleBody({
      url,
      fetchReadable: async (args) => {
        const readable = await fetchReadableArticle(args);
        status = readable.status || 0;
        return readable;
      }
    });
    /* A fetch that answered Not Found or Gone has told us the original is
       dead. That is worth keeping; we never go looking for it otherwise. */
    return { content, gone: isGoneStatus(status) };
  };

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

  const clampListLimit = (value, fallback = 1000, max = 1000) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
    return Math.min(Math.floor(parsed), max);
  };

  const buildArticleSort = (sort = 'recent') => {
    if (sort === 'oldest') return { createdAt: 1, _id: 1 };
    if (sort === 'most-highlighted') return { highlightCount: -1, createdAt: -1, _id: -1 };
    return { createdAt: -1, _id: -1 };
  };

  const escapeRegex = (value = '') => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  router.get('/api/notes', authenticateToken, async (req, res) => {
    try {
      const userId = req.user.id;
      // Edition thoughts share storage, but require their own revision-checked API.
      const notes = await Note.find({ userId, editionContext: { $exists: false } }).sort({ updatedAt: -1 });
      res.status(200).json(notes);
    } catch (error) {
      console.error("❌ Error fetching notes:", error);
      res.status(500).json({ error: "Failed to fetch notes." });
    }
  });

  router.post('/api/notes', authenticateToken, shaped({ body: noteShape }), async (req, res) => {
    try {
      const userId = req.user.id;
      const { title, content, checklist } = req.body;

      if (!title || !title.trim()) {
        return res.status(400).json({ error: "A title is required to create a note." });
      }

      const newNote = new Note({
        title: title.trim(),
        content: content || '',
        checklist: normalizeChecklist(checklist),
        userId
      });

      await newNote.save();
      res.status(201).json(newNote);
    } catch (error) {
      console.error("❌ Error creating note:", error);
      res.status(500).json({ error: "Failed to create note." });
    }
  });

  router.patch('/api/notes/:id', authenticateToken, shaped({ body: noteShape }), async (req, res) => {
    try {
      const userId = req.user.id;
      const { id } = req.params;
      const { title, content, checklist } = req.body;

      const updates = {};
      if (title !== undefined) {
        const trimmed = title.trim();
        updates.title = trimmed.length ? trimmed : 'Untitled note';
      }
      if (content !== undefined) updates.content = content;
      if (checklist !== undefined) updates.checklist = normalizeChecklist(checklist);

      const updatedNote = await Note.findOneAndUpdate(
        { _id: id, userId, editionContext: { $exists: false } },
        updates,
        { new: true }
      );

      if (!updatedNote) {
        return res.status(404).json({ error: "Note not found or you do not have permission to edit it." });
      }

      res.status(200).json(updatedNote);
    } catch (error) {
      console.error("❌ Error updating note:", error);
      if (error.name === 'CastError') {
        return res.status(400).json({ error: "Invalid note ID format." });
      }
      res.status(500).json({ error: "Failed to update note." });
    }
  });

  router.delete('/api/notes/:id', authenticateToken, async (req, res) => {
    try {
      const userId = req.user.id;
      const { id } = req.params;

      const deletedNote = await Note.findOneAndDelete({ _id: id, userId, editionContext: { $exists: false } });
      if (!deletedNote) {
        return res.status(404).json({ error: "Note not found or you do not have permission to delete it." });
      }

      res.status(200).json({ message: "Note deleted successfully." });
    } catch (error) {
      console.error("❌ Error deleting note:", error);
      if (error.name === 'CastError') {
        return res.status(400).json({ error: "Invalid note ID format." });
      }
      res.status(500).json({ error: "Failed to delete note." });
    }
  });

  router.post('/save-article', authenticateToken, async (req, res) => {
    try {
      const { title, content, folderId, author, publicationDate, siteName, placement } = req.body;
      // An address is text: an object here would be a query, not a page.
      const url = typeof req.body.url === 'string' ? req.body.url : '';
      const userId = req.user.id;

      if (!url) {
        return res.status(400).json({ error: "Missing required fields: title and url." });
      }
      const safeTitle = deriveImportedTitle({
        metadataTitle: title,
        content,
        author,
        siteName,
        url,
        publishedAt: publicationDate
      });
      if (!safeTitle) {
        return res.status(400).json({ error: "Missing required fields: title and url." });
      }

      let actualFolderId = null;
      if (folderId && folderId !== 'null' && folderId !== 'uncategorized') {
        const folderExists = await Folder.findOne({ _id: folderId, userId: userId });
        if (!folderExists) {
          console.warn(`Attempted to save article with non-existent or unauthorized folderId: ${folderId} for user ${userId}`);
          return res.status(400).json({ error: "Provided folderId does not exist or is not accessible." });
        }
        actualFolderId = folderId;
      }

      /* Saving is an upsert, so every field written unconditionally is a field a
         later partial save erases. An agent re-saving a title and a URL used to
         blank the body, the author and the filing the extension had captured.
         Only what the caller actually sent is written; the rest is left standing. */
      const existing = await Article.findOne({ url: url, userId: userId }, 'content');
      /* Whatever the caller sent is what gets stored — an image-only body is
         still their body. The fetch is a backstop for the empty case alone. */
      let resolvedContent = typeof content === 'string' ? content.trim() : '';
      let contentSource = resolvedContent ? 'request' : '';
      let sourceGone = false;
      if (!resolvedContent && !hasText(existing?.content)) {
        const fetched = await fetchArticleBody(url);
        resolvedContent = fetched.content;
        sourceGone = fetched.gone;
        contentSource = resolvedContent ? 'fetched' : 'missing';
      }

      const articleData = {
        title: safeTitle,
        userId: userId,
        ...(resolvedContent ? { content: resolvedContent } : {}),
        ...(folderId !== undefined ? { folder: actualFolderId } : {}),
        ...(author ? { author } : {}),
        ...(publicationDate ? { publicationDate } : {}),
        ...(siteName ? { siteName } : {}),
        ...(sourceGone ? { sourceGoneAt: new Date() } : {}),
        /* A placement chosen on the save card. Three decisions, one card:
           the piece arrives already filed and already placed, so it never
           touches the Imbox as triage. Absent means home, which is what a
           save has always meant. */
        ...(normalizeArticlePlacement(placement) && normalizeArticlePlacement(placement) !== 'stream'
          ? { placement: normalizeArticlePlacement(placement), placementAt: new Date() }
          : {}),
        /* Everything omitted above keeps its schema default on insert, and on an
           update keeps whatever the article already holds. content is the one
           path with no schema default, so it says its own empty. */
        $setOnInsert: {
          highlights: [],
          pencil: pencilOf(req),
          ...(resolvedContent ? {} : { content: '' })
        }
      };

      const updatedArticle = await Article.findOneAndUpdate({ url: url, userId: userId }, articleData, {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true
      });
      const queuedArticleEmbedding = enqueueArticleEmbedding(updatedArticle);
      if (typeof queuedArticleEmbedding?.catch === 'function') {
        queuedArticleEmbedding.catch(error => {
          console.error('Failed queueing article embedding:', error);
        });
      }
      await emitWikiSourceEvent({
        userId,
        sourceType: 'article',
        sourceObjectId: updatedArticle._id,
        provider: 'library',
        eventType: 'updated',
        title: updatedArticle.title,
        summary: updatedArticle.content || '',
        url: updatedArticle.url,
        sourceUpdatedAt: updatedArticle.updatedAt || new Date(),
        metadata: { route: 'save-article' }
      });
      /* A save that quietly stored no body is the bug this route had. Say so in
         the receipt so the caller can fetch the text and save again. */
      res.status(200).json({
        ...(typeof updatedArticle?.toObject === 'function' ? updatedArticle.toObject() : updatedArticle),
        contentSource: contentSource || (hasText(updatedArticle?.content) ? 'existing' : 'missing')
      });
    } catch (error) {
      console.error("❌ Error in /save-article:", error);
      res.status(500).json({ error: "Internal server error.", details: error.message });
    }
  });

  router.get('/api/folders', authenticateToken, async (req, res) => {
    try {
      const userId = req.user.id;
      const includeCounts = String(req.query.includeCounts || '').toLowerCase() === 'true';
      if (includeCounts) {
        const data = await getFoldersWithCounts(userId);
        return res.json(data);
      }
      const folders = await Folder.find({ userId: userId }).sort({ name: 1 });
      return res.json(folders);
    } catch (err) {
      console.error("❌ Failed to fetch folders:", err);
      res.status(500).json({ error: "Failed to fetch folders" });
    }
  });

  router.get('/folders', authenticateToken, async (req, res) => {
    try {
      const userId = req.user.id;
      const folders = await Folder.find({ userId: userId }).sort({ name: 1 });
      res.json(folders);
    } catch (err) {
      console.error("❌ Failed to fetch folders:", err);
      res.status(500).json({ error: "Failed to fetch folders" });
    }
  });

  router.post('/folders', authenticateToken, shaped({ body: z.object({ name: z.string().max(200).optional() }) }), async (req, res) => {
    try {
      const { name } = req.body;
      const userId = req.user.id;
      if (!name) {
        return res.status(400).json({ error: "Folder name is required." });
      }
      const existingFolder = await Folder.findOne({ name: { $regex: sameName(name) }, userId: userId });
      if (existingFolder) {
        return res.status(409).json({ error: "A folder with this name already exists for your account." });
      }
      const newFolder = new Folder({ name, userId: userId });
      await newFolder.save();
      res.status(201).json(newFolder);
    } catch (err) {
      console.error("❌ Failed to create folder:", err);
      res.status(500).json({ error: "Failed to create folder" });
    }
  });

  router.delete('/folders/:id', authenticateToken, async (req, res) => {
    try {
      const { id } = req.params;
      const userId = req.user.id;

      const articlesInFolder = await Article.countDocuments({ folder: id, userId: userId });
      if (articlesInFolder > 0) {
        return res.status(409).json({ error: "Cannot delete folder with articles. Please move or delete articles first." });
      }

      const result = await Folder.findOneAndDelete({ _id: id, userId: userId });
      if (!result) {
        return res.status(404).json({ error: "Folder not found or you do not have permission to delete it." });
      }
      res.status(200).json({ message: "Folder deleted successfully." });
    } catch (error) {
      console.error("❌ Error deleting folder:", error);
      if (error.name === 'CastError') {
        return res.status(400).json({ error: "Invalid folder ID format." });
      }
      res.status(500).json({ error: "Failed to delete folder.", details: error.message });
    }
  });

  router.patch('/folders/:id/feed', authenticateToken, async (req, res) => {
    try {
      const asFeed = req.body?.asFeed;
      if (typeof asFeed !== 'boolean') {
        return res.status(400).json({ error: 'asFeed must be true or false.' });
      }
      const folder = await Folder.findOne({ _id: req.params.id, userId: req.user.id });
      if (!folder) {
        return res.status(404).json({ error: 'Folder not found or you do not have permission to update it.' });
      }
      if (asFeed && isProceduralShelf(folder.name)) {
        return res.status(400).json({ error: 'A filing tray cannot be a feed.' });
      }
      folder.asFeed = asFeed;
      /* Screening is a decision, so it leaves a date. Unscreening clears it
         rather than leaving a stale one behind — a folder that is no longer a
         scroll has no screening to date. */
      folder.asFeedAt = asFeed ? new Date() : null;
      await folder.save();
      return res.status(200).json({
        _id: String(folder._id),
        name: folder.name,
        asFeed: Boolean(folder.asFeed),
        asFeedAt: folder.asFeedAt ? folder.asFeedAt.toISOString() : null
      });
    } catch (error) {
      if (error.name === 'CastError') {
        return res.status(400).json({ error: 'Invalid folder ID format.' });
      }
      console.error('Error screening folder as feed:', error);
      return res.status(500).json({ error: 'Failed to update this shelf.' });
    }
  });

  router.patch('/folders/:id/parent', authenticateToken, async (req, res) => {
    try {
      const { id } = req.params;
      const raw = req.body?.parentFolderId;
      const target = raw === null || raw === undefined || String(raw).trim() === ''
        ? null
        : String(raw).trim();
      const folder = await Folder.findOne({ _id: id, userId: req.user.id });
      if (!folder) {
        return res.status(404).json({ error: 'Folder not found or you do not have permission to update it.' });
      }
      /* A filing tray is machinery, not a place: it can neither hold a drawer
         nor be held inside one. */
      if (isProceduralShelf(folder.name)) {
        return res.status(400).json({ error: 'A filing tray cannot be nested.' });
      }
      if (target && target === String(folder._id)) {
        return res.status(400).json({ error: 'A drawer cannot hold itself.' });
      }
      if (target) {
        const parent = await Folder.findOne({ _id: target, userId: req.user.id });
        if (!parent) {
          return res.status(404).json({ error: 'Parent folder not found or you do not have permission to use it.' });
        }
        if (isProceduralShelf(parent.name)) {
          return res.status(400).json({ error: 'A filing tray cannot hold a drawer.' });
        }
        /* A cycle would hang the cabinet walk; a drawer cannot move inside
           anything that already lives inside it. */
        const seen = new Set([String(folder._id)]);
        let current = parent;
        while (current) {
          const currentId = String(current._id);
          if (seen.has(currentId)) {
            return res.status(400).json({ error: 'A drawer cannot move inside one of its own drawers.' });
          }
          seen.add(currentId);
          const nextId = current.parentFolderId ? String(current.parentFolderId) : '';
          if (!nextId) break;
          current = await Folder.findOne({ _id: nextId, userId: req.user.id });
        }
      }
      folder.parentFolderId = target || null;
      await folder.save();
      return res.status(200).json({
        _id: String(folder._id),
        name: folder.name,
        parentFolderId: folder.parentFolderId ? String(folder.parentFolderId) : null
      });
    } catch (error) {
      if (error.name === 'CastError') {
        return res.status(400).json({ error: 'Invalid folder ID format.' });
      }
      console.error('Error moving folder in cabinet:', error);
      return res.status(500).json({ error: 'Failed to move this shelf.' });
    }
  });

  router.get('/get-articles', authenticateToken, async (req, res) => {
    try {
      const userId = req.user.id;
      const articles = await Article.find({ userId: userId })
        .populate({ path: 'folder', match: { userId } })
        .select('title url createdAt folder highlights')
        .sort({ createdAt: -1 });
      res.json(articles);
    } catch (err) {
      console.error("❌ Failed to fetch articles:", err);
      res.status(500).json({ error: "Failed to fetch articles" });
    }
  });

  router.get('/api/articles', authenticateToken, async (req, res) => {
    try {
      const userId = new mongoose.Types.ObjectId(req.user.id);
      const {
        scope = 'all',
        folderId = '',
        q = '',
        query = '',
        sort = 'recent',
        limit,
        includeSuppressed = '',
        includePreview = '',
        placement = '',
        offset = 0
      } = req.query;
      let match = { userId };
      const normalizedScope = String(scope || 'all').trim();
      if (normalizedScope === 'unfiled') {
        match.$or = [{ folder: null }, { folder: { $exists: false } }];
      } else if (normalizedScope === 'folder' && folderId) {
        match.folder = new mongoose.Types.ObjectId(folderId);
      } else if (normalizedScope === 'kept') {
        /* The shelf. `{ userId, evergreen, updatedAt }` has been on this
           collection the whole time with nothing asking for it — every reader
           of the canon so far has pulled the entire library down and filtered
           in the browser. */
        match.evergreen = true;
      }

      if (placement && !['stream', 'later', 'setAside'].includes(placement)) {
        return res.status(400).json({ error: 'Unknown article placement.' });
      }
      if (placement === 'stream') match.placement = { $in: ['stream', null] };
      else if (placement) match.placement = placement;

      const normalizedQuery = String(q || query || '').trim();
      if (normalizedQuery) {
        const regex = new RegExp(escapeRegex(normalizedQuery), 'i');
        match.$and = [
          ...(match.$and || []),
          { $or: [{ title: regex }, { url: regex }, { author: regex }, { siteName: regex }] }
        ];
      }
      match = applyDefaultArticleVisibility(match, {
        includeSuppressed: String(includeSuppressed).toLowerCase() === 'true'
      });
      const preview = String(includePreview).toLowerCase() === 'true';

      const rows = await Article.aggregate([
        { $match: match },
        {
          $project: {
            title: 1,
            url: 1,
            createdAt: 1,
            updatedAt: 1,
            folder: 1,
            author: 1,
            publicationDate: 1,
            siteName: 1,
            hiddenFromHome: 1,
            debugOnly: 1,
            archived: 1,
            /* The Kept shelf filters on this, and the drift view reads tags.
               Both were silently empty without them in the projection: an
               explicit $project drops whatever it does not name. */
            evergreen: 1,
            evergreenAt: 1,
            placement: 1,
            placementAt: 1,
            placementReason: 1,
            tags: 1,
            highlightCount: { $size: { $ifNull: ['$highlights', []] } },
            /* Where the reader left off, derived rather than stored: the
               furthest point they marked, over the length of the piece, and
               the day they last marked anything. The content itself never
               leaves the server — only the ratio does. A piece with no
               highlights, or no content to measure against, reports null,
               and the column then says nothing rather than "0% through". */
            lastPlace: {
              at: { $max: '$highlights.createdAt' },
              ratio: {
                $let: {
                  vars: {
                    furthest: { $max: '$highlights.anchor.startOffsetApprox' },
                    len: { $strLenCP: { $ifNull: ['$content', ''] } }
                  },
                  in: {
                    $cond: [
                      { $and: [{ $gt: ['$$len', 0] }, { $gt: ['$$furthest', 0] }] },
                      { $divide: ['$$furthest', '$$len'] },
                      null
                    ]
                  }
                }
              }
            },
            ...(preview ? { content: { $substrCP: [{ $ifNull: ['$content', ''] }, 0, 4000] } } : {})
          }
        },
        { $sort: placement ? (placement === 'later' ? { placementAt: 1, createdAt: 1, _id: 1 } : { placementAt: -1, createdAt: -1, _id: -1 }) : buildArticleSort(sort) },
        { $skip: Math.max(0, Math.min(100000, parseInt(offset, 10) || 0)) },
        { $limit: clampListLimit(limit) },
        {
          $lookup: {
            from: 'folders',
            localField: 'folder',
            foreignField: '_id',
            as: 'folderDoc'
          }
        },
        {
          $addFields: {
            folder: {
              $let: {
                vars: { folder: { $arrayElemAt: ['$folderDoc', 0] } },
                in: {
                  $cond: [
                    { $ifNull: ['$$folder', false] },
                    {
                      _id: '$$folder._id',
                      name: '$$folder.name',
                      asFeed: { $eq: ['$$folder.asFeed', true] },
                      createdAt: '$$folder.createdAt',
                      updatedAt: '$$folder.updatedAt'
                    },
                    null
                  ]
                }
              }
            }
          }
        },
        { $project: { folderDoc: 0 } }
      ]);

      const payload = preview
        ? rows.map((row) => {
          const firstGraph = firstGraphOf(row.content);
          const { content, ...rest } = row;
          return { ...rest, firstGraph };
        })
        : rows;

      res.json(payload);
    } catch (err) {
      console.error("❌ Failed to fetch article summaries:", err);
      res.status(500).json({ error: "Failed to fetch articles" });
    }
  });

  router.get('/articles/:id', authenticateToken, async (req, res) => {
    try {
      const { id } = req.params;
      const userId = req.user.id;
      // The reader has dedicated endpoints for highlights and references. Sending
      // the whole document here also serialized PDF attachments and the embedded
      // highlight array, making an ordinary open depend on unrelated payloads.
      const article = await Article.findOne({ _id: id, userId: userId })
        .select([
          '_id',
          'url',
          'title',
          'content',
          'folder',
          'author',
          'publicationDate',
          'siteName',
          'importMeta',
          'evergreen',
          'evergreenAt',
          'finishedOn',
          'closingLine',
          'interview',
          'readingHandoff',
          'readBefore',
          'lentAs',
          'mergedInto',
          'placement',
          'placementAt',
          'placementReason',
          'lastOpenedAt',
          'visitStartedAt',
          'previousVisitAt',
          'sourceGoneAt',
          'createdAt',
          'updatedAt'
        ].join(' '))
        .populate({ path: 'folder', select: '_id name asFeed', match: { userId } })
        .lean();
      if (!article) {
        return res.status(404).json({ error: "Article not found or you do not have permission to view it." });
      }
      // Stamp the read, fire-and-forget and without touching `updatedAt`:
      // reading is not editing, and a failure here must never cost the
      // reader their article. Opens closer together than VISIT_GAP_MS are one
      // visit, so a refresh or a refetch does not move `previousVisitAt` —
      // the reader greets a return, not a reload.
      const now = new Date();
      const { lastOpenedAt, visitStartedAt, previousVisitAt, ...served } = article;
      const visitBegins = !lastOpenedAt || now - new Date(lastOpenedAt) > VISIT_GAP_MS;
      const lastVisitAt = (visitBegins ? visitStartedAt || lastOpenedAt : previousVisitAt) || null;
      Article.updateOne(
        { _id: id, userId },
        { $set: { lastOpenedAt: now, ...(visitBegins ? { visitStartedAt: now, previousVisitAt: lastVisitAt } : {}) } },
        { timestamps: false }
      ).catch(error => console.error('Failed to stamp article lastOpenedAt:', error.message));
      res.status(200).json({ ...served, lastVisitAt });
    } catch (error) {
      console.error("❌ Error fetching single article by ID:", error);
      if (error.name === 'CastError') {
        return res.status(400).json({ error: "Invalid article ID format." });
      }
      res.status(500).json({ error: "Failed to fetch article.", details: error.message });
    }
  });

  router.get('/api/articles/:id/highlights', authenticateToken, async (req, res) => {
    try {
      const { id } = req.params;
      const userId = req.user.id;
      const article = await Article.findOne({ _id: id, userId }).select('highlights title');
      if (!article) {
        return res.status(404).json({ error: "Article not found." });
      }
      const highlights = (article.highlights || []).map(h => (
        serializeHighlightWithArticle(article, h, {
          includeAnchor: true,
          normalizeItemType
        })
      ));
      res.status(200).json(highlights);
    } catch (error) {
      console.error("❌ Error fetching article highlights:", error);
      res.status(500).json({ error: "Failed to fetch article highlights." });
    }
  });

  router.get('/api/articles/by-url', authenticateToken, async (req, res) => {
    try {
      const { url } = req.query;
      if (!url) {
        return res.status(400).json({ error: 'URL query parameter is required.' });
      }

      const userId = req.user.id;
      /* The extension asks only whether a page is saved and what was marked
         on it; it has no use for the body, so brief leaves it on the server. */
      const brief = req.query.brief === '1';
      const found = Article.findOne({ url: url, userId: userId });
      const article = await (brief ? found.select('_id title createdAt highlights._id highlights.text') : found);

      if (!article) {
        return res.status(200).json(null);
      }

      res.status(200).json(article);
    } catch (error) {
      console.error("❌ Error fetching article by URL:", error);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  router.delete('/articles/:id', authenticateToken, async (req, res) => {
    try {
      const { id } = req.params;
      const userId = req.user.id;
      const result = await Article.findOneAndDelete({ _id: id, userId: userId });
      // Retryable even after the source is gone. A concurrent reading write
      // rechecks ownership after saving and removes its own orphan as well.
      if (ArticleReadingState) await ArticleReadingState.deleteMany({ userId, articleId: id });
      if (typeof deleteArticleEmbeddingState !== 'function') {
        throw new Error('Article embedding cleanup is not configured.');
      }
      // Cleanup is idempotent and owner-scoped, so a retry after a partial
      // delete can safely finish queue and Atlas cleanup before returning 404.
      await deleteArticleEmbeddingState({ userId, articleId: id });
      if (!result) {
        return res.status(404).json({ error: "Article not found or you do not have permission to delete it." });
      }
      res.status(200).json({ message: "Article deleted successfully." });
    } catch (error) {
      console.error("❌ Error deleting article:", error);
      if (error.name === 'CastError') {
        return res.status(400).json({ error: "Invalid article ID format." });
      }
      res.status(500).json({ error: "Failed to delete article.", details: error.message });
    }
  });

  router.patch('/articles/:id/move', authenticateToken, shaped({ body: z.object({ folderId: z.string().nullish() }) }), async (req, res) => {
    try {
      const { id } = req.params;
      const { folderId } = req.body;
      const userId = req.user.id;

      let targetFolder = null;
      if (folderId && folderId !== 'null' && folderId !== 'uncategorized') {
        const folderExists = await Folder.findOne({ _id: folderId, userId: userId });
        if (!folderExists) {
          return res.status(400).json({ error: "Provided folderId does not exist or is not accessible." });
        }
        targetFolder = folderId;
      }

      const updatedArticle = await Article.findOneAndUpdate(
        { _id: id, userId: userId },
        { folder: targetFolder },
        { new: true, populate: 'folder' }
      );

      if (!updatedArticle) {
        return res.status(404).json({ error: "Article not found or you do not have permission to modify it." });
      }
      res.status(200).json(updatedArticle);
    } catch (error) {
      console.error("❌ Error moving article:", error);
      if (error.name === 'CastError') {
        return res.status(400).json({ error: "Invalid article ID format." });
      }
      res.status(500).json({ error: "Failed to move article.", details: error.message });
    }
  });

  /* Evergreen: the reader's own declaration that this source is permanent.
     Everything else in the product is measured against a clock. Some reading
     is not — it is held for life, and it should stay reachable and never be
     counted as neglected. */
  router.get('/articles/:id/evergreen', authenticateToken, async (req, res) => {
    try {
      const article = await Article.findOne({ _id: req.params.id, userId: req.user.id })
        .select('_id evergreen evergreenAt')
        .lean();
      if (!article) {
        return res.status(404).json({ error: 'Article not found or you do not have permission to view it.' });
      }
      return res.status(200).json({
        _id: String(article._id),
        evergreen: Boolean(article.evergreen),
        evergreenAt: article.evergreenAt || null
      });
    } catch (error) {
      if (error.name === 'CastError') {
        return res.status(400).json({ error: 'Invalid article ID format.' });
      }
      console.error('Error reading article evergreen state:', error);
      return res.status(500).json({ error: 'Failed to read this source.' });
    }
  });

  router.patch('/articles/:id/evergreen', authenticateToken, async (req, res) => {
    try {
      if (typeof req.body?.evergreen !== 'boolean') {
        return res.status(400).json({ error: 'evergreen must be true or false.' });
      }
      const evergreen = req.body.evergreen;
      const article = await Article.findOne({ _id: req.params.id, userId: req.user.id });
      if (!article) {
        return res.status(404).json({ error: 'Article not found or you do not have permission to modify it.' });
      }
      article.evergreen = evergreen;
      /* The date is when you first decided, not when you last toggled it, so
         a canon can be read in the order it was built. */
      article.evergreenAt = evergreen ? (article.evergreenAt || new Date()) : null;
      await article.save();
      return res.status(200).json({
        _id: String(article._id),
        evergreen: article.evergreen,
        evergreenAt: article.evergreenAt
      });
    } catch (error) {
      if (error.name === 'CastError') {
        return res.status(400).json({ error: 'Invalid article ID format.' });
      }
      console.error('Error marking article evergreen:', error);
      return res.status(500).json({ error: 'Failed to update this source.' });
    }
  });

  router.get('/articles/:id/placement', authenticateToken, async (req, res) => {
    try {
      const article = await Article.findOne({ _id: req.params.id, userId: req.user.id })
        .select('_id placement placementAt placementReason evergreen evergreenAt')
        .lean();
      if (!article) {
        return res.status(404).json({ error: 'Article not found or you do not have permission to view it.' });
      }
      return res.status(200).json({
        _id: String(article._id),
        placement: normalizeArticlePlacement(article.placement) || 'stream',
        placementAt: article.placementAt || null,
        placementReason: String(article.placementReason || ''),
        evergreen: Boolean(article.evergreen),
        evergreenAt: article.evergreenAt || null
      });
    } catch (error) {
      if (error.name === 'CastError') {
        return res.status(400).json({ error: 'Invalid article ID format.' });
      }
      console.error('Error reading article placement:', error);
      return res.status(500).json({ error: 'Failed to read this source.' });
    }
  });

  // Insert a group in display order. Reassign timestamps in the target pile so
  // every existing reader of placementAt sees the same order.
  router.patch('/api/articles/placement', authenticateToken, async (req, res) => {
    try {
      const { articleIds, placement, position, reason } = req.body || {};
      if (!Array.isArray(articleIds) || !articleIds.length || articleIds.length > 100 ||
          new Set(articleIds.map(String)).size !== articleIds.length ||
          !articleIds.every(id => mongoose.isValidObjectId(id)) ||
          !['stream', 'later', 'setAside'].includes(placement) ||
          (position !== undefined && (!Number.isInteger(position) || position < 0 || placement === 'stream'))) {
        return res.status(400).json({ error: 'Invalid placement, article IDs, or position.' });
      }
      const userId = req.user.id;
      const selected = await Article.find({ userId, _id: { $in: articleIds } });
      if (selected.length !== articleIds.length) return res.status(404).json({ error: 'One or more articles were not found.' });
      const byId = new Map(selected.map(row => [String(row._id), row]));
      const ordered = articleIds.map(id => byId.get(String(id)));
      if (placement === 'stream') {
        await Article.bulkWrite(ordered.map(row => ({ updateOne: { filter: { _id: row._id, userId }, update: { $set: { placement, placementAt: null, placementReason: '', readingClosedAt: new Date() } } } })));
      } else {
        const direction = placement === 'later' ? 1 : -1;
        const existing = await Article.find({ userId, placement, _id: { $nin: articleIds } }).sort({ placementAt: direction, createdAt: direction, _id: direction });
        const index = position === undefined ? (placement === 'later' ? existing.length : 0) : Math.min(position, existing.length);
        existing.splice(index, 0, ...ordered);
        const now = Date.now();
        const selectedIds = new Set(articleIds.map(String));
        await Article.bulkWrite(existing.map((row, i) => {
          const set = { placementAt: new Date(now + (direction === 1 ? i - existing.length : -i)) };
          if (selectedIds.has(String(row._id))) {
            Object.assign(set, { placement, readingClosedAt: null });
            if (reason !== undefined) set.placementReason = String(reason || '').trim().slice(0, 280);
          }
          return { updateOne: { filter: { _id: row._id, userId }, update: { $set: set } } };
        }));
      }
      return res.json({ articleIds: articleIds.map(String), placement });
    } catch (error) {
      console.error('Error placing articles:', error);
      return res.status(500).json({ error: 'Failed to update these sources.' });
    }
  });

  router.patch('/articles/:id/placement', authenticateToken, async (req, res) => {
    try {
      const placement = normalizeArticlePlacement(req.body?.placement);
      if (!placement) {
        return res.status(400).json({ error: 'Unknown article placement.' });
      }
      const article = await Article.findOne({ _id: req.params.id, userId: req.user.id });
      if (!article) {
        return res.status(404).json({ error: 'Article not found or you do not have permission to modify it.' });
      }
      article.placement = placement;
      article.readingClosedAt = placement === 'stream' ? new Date() : null;
      if (placement === 'stream') {
        article.placementAt = null;
        article.placementReason = '';
      } else {
        /* Putting a piece where it already is says "still": its wait starts over. */
        article.placementAt = new Date();
        if (req.body?.reason !== undefined) {
          article.placementReason = String(req.body.reason || '').trim().slice(0, 280);
        }
      }
      await article.save();
      return res.status(200).json({
        _id: String(article._id),
        placement: article.placement,
        placementAt: article.placementAt,
        placementReason: article.placementReason || '',
        evergreen: Boolean(article.evergreen),
        evergreenAt: article.evergreenAt || null
      });
    } catch (error) {
      if (error.name === 'CastError') {
        return res.status(400).json({ error: 'Invalid article ID format.' });
      }
      console.error('Error marking article placement:', error);
      return res.status(500).json({ error: 'Failed to update this source.' });
    }
  });

  router.get('/api/highlights/all', authenticateToken, async (req, res) => {
    try {
      const userId = req.user.id;
      const highlights = await Article.aggregate([
        { $match: { userId: new mongoose.Types.ObjectId(userId) } },
        { $unwind: '$highlights' },
        { $project: {
          _id: '$highlights._id',
          articleId: '$_id',
          articleTitle: '$title',
          text: '$highlights.text',
          note: '$highlights.note',
          tags: '$highlights.tags',
          type: '$highlights.type',
          claimId: '$highlights.claimId',
          createdAt: '$highlights.createdAt'
        } },
        { $sort: { createdAt: -1 } }
      ]);
      res.status(200).json(highlights);
    } catch (error) {
      console.error("❌ Error fetching all highlights:", error);
      res.status(500).json({ error: "Failed to fetch highlights." });
    }
  });

  return router;
};

module.exports = {
  buildLegacyContentRouter,
  __testables: {
    applyDefaultArticleVisibility
  }
};
