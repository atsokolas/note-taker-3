// What changed in the wiki, where it contradicts itself, a page as Markdown, and the Library's evidence for a page.
const { keepRead } = require('../../utils/keptUntilWrite');
const { Types } = require('mongoose');
const { isPromoted, describeSince, describeHistory } = require('../../services/wikiChangeStory');
const { collectContradictions, contradictionsTouching } = require('../../services/wikiContradictionService');
const { sanitizeFilename, renderWikiPageMarkdown } = require('../../services/wikiMarkdownExportService');
const { findLibraryEvidence } = require('../../services/judgmentEvidenceService');

module.exports = (router, {
  Article,
  VectorItem,
  WikiPage,
  WikiRevision,
  changeSourcesFor,
  findOwnedPage,
  wikiAuth
}) => {
  /* What moved since you last looked: one sentence per page, the net change
     from the page as it stood at `since` to the page now. A page whose
     updatedAt moved without a promoted revision (a visit, a status flag) did
     not change for the reader and is left out. */
  router.get('/api/wiki/changes', wikiAuth, keepRead, async (req, res) => {
    try {
      const sinceTime = new Date(req.query.since || 0);
      const since = Number.isFinite(sinceTime.getTime()) ? sinceTime : new Date(0);
      const userId = new Types.ObjectId(req.user.id);
      const live = { userId, status: { $ne: 'archived' } };
      const [pageCount, pages] = await Promise.all([
        WikiPage.countDocuments(live),
        WikiRevision?.find ? WikiPage.aggregate([
          { $match: { ...live, updatedAt: { $gt: since } } },
          { $sort: { updatedAt: -1 } },
          { $limit: 12 },
          { $project: { title: 1, body: 1, 'sourceRefs.title': 1, 'sourceRefs.url': 1, 'sourceRefs.objectId': 1 } },
          { $lookup: {
            from: WikiRevision.collection.name, localField: '_id', foreignField: 'pageId', as: 'revisions',
            pipeline: [
              { $match: { userId, createdAt: { $gt: since } } },
              { $sort: { createdAt: -1 } },
              { $limit: 20 },
              { $project: { promotionStatus: 1, snapshotUnchanged: 1, sourceEventId: 1, maintenanceRunId: 1 } }
            ]
          } }
        ]) : []
      ]);
      const changed = pages.map(page => {
        const revisions = page.revisions.filter(revision => isPromoted(revision) && !revision.snapshotUnchanged);
        return { page, newest: revisions[0], oldest: revisions.at(-1) };
      }).filter(entry => entry.newest);
      if (!changed.length) return res.status(200).json({ since, pageCount, changes: [] });

      // Only the two ends of each change need a snapshot. The revision model
      // restores compressed snapshots on find, which a raw lookup would miss.
      const ids = changed.flatMap(({ newest, oldest }) => [newest._id, oldest._id]);
      const [snapshots, sources] = await Promise.all([
        WikiRevision.find({ userId, _id: { $in: ids } })
          .select('reason actorType summary before.body before.sourceRefs createdAt')
          .lean(),
        changeSourcesFor(userId, changed.map(entry => entry.newest))
      ]);
      const byId = new Map(snapshots.map(row => [String(row._id), row]));
      const changes = changed.map(({ page, newest, oldest }) => {
        const latest = byId.get(String(newest._id));
        if (!latest) return null;
        return {
          pageId: String(page._id),
          title: page.title,
          at: latest.createdAt,
          by: latest.actorType === 'user' ? 'you' : 'partner',
          sentence: describeSince(byId.get(String(oldest._id)), page) || describeHistory([latest], page)[0],
          changeSource: sources.get(String(latest._id)) || null
        };
      }).filter(Boolean);
      return res.status(200).json({ since, pageCount, changes });
    } catch (error) {
      console.error('Error reading wiki changes:', error);
      return res.status(500).json({ error: 'Could not read what changed.' });
    }
  });

  router.get('/api/wiki/contradictions', wikiAuth, async (req, res) => {
    try {
      const limit = Math.max(1, Math.min(Number(req.query.limit) || 50, 200));
      const pages = await WikiPage.find({ userId: req.user.id, status: { $ne: 'archived' } })
        .select('title slug updatedAt claims citations sourceRefs')
        .sort({ updatedAt: -1 })
        .limit(300)
        .lean();
      const all = collectContradictions(pages);
      const pageId = String(req.query.pageId || '').trim();
      const contradictions = (pageId ? contradictionsTouching(all, pageId) : all).slice(0, limit);
      return res.status(200).json({ contradictions });
    } catch (error) {
      console.error('Error collecting wiki contradictions:', error);
      return res.status(500).json({ error: 'Could not read what disagrees.' });
    }
  });

  router.get('/api/wiki/pages/:id/markdown', wikiAuth, async (req, res) => {
    try {
      const page = await findOwnedPage(req).lean();
      if (!page) return res.status(404).json({ error: 'Wiki page not found.' });
      const filename = `${sanitizeFilename(page.slug || page.title)}.md`;
      res.status(200);
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(renderWikiPageMarkdown(page));
    } catch (_error) {
      res.status(400).json({ error: 'Invalid wiki page id.' });
    }
  });

  /* What the library already holds about the claim on this page.
     The search is the held sentence — currentJudgment — not the page title.
     The agent retrieves and the human files: every candidate comes back with
     the words that matched and the source it came from, and nothing is written
     into the judgment here. Deciding whether a passage supports the claim or
     cuts against it is the reader's, and it is the whole point of the page. */
  router.get('/api/wiki/pages/:id/library-evidence', wikiAuth, async (req, res) => {
    let page;
    try {
      /* A Wiki page can carry a long article, source ledger, and maintenance
         history. Evidence retrieval needs only the held sentence and passages
         already filed beneath it; hydrating the rest made a small sidebar read
         wait behind the entire dossier. */
      const pageQuery = findOwnedPage(req).select({
        'judgment.currentJudgment': 1,
        'judgment.why': 1,
        'judgment.against': 1,
        'judgment.notAboutIds': 1
      });
      if (typeof pageQuery.maxTimeMS === 'function') pageQuery.maxTimeMS(2000);
      page = await pageQuery.lean();
    } catch (error) {
      if (error?.name === 'CastError') {
        return res.status(400).json({ error: 'Invalid wiki page id.' });
      }
      console.error('Error reading judgment for library evidence:', error);
      return res.status(500).json({ error: 'Your library could not be searched right now.' });
    }
    if (!page) return res.status(404).json({ error: 'Wiki page not found.' });
    const claim = String(page?.judgment?.currentJudgment || '').trim();
    if (!claim) {
      return res.status(409).json({ error: 'There is no claim on this page to look for.' });
    }
    if (!Article?.find) {
      return res.status(200).json({ claim, terms: [], candidates: [] });
    }
    try {
      const limit = Math.max(1, Math.min(Number(req.query.limit) || 8, 25));
      const { terms, candidates } = await findLibraryEvidence({
        Article,
        VectorItem,
        userId: req.user.id,
        pageId: page._id,
        claim,
        judgment: page.judgment || {},
        limit
      });
      return res.status(200).json({ claim, terms, candidates });
    } catch (error) {
      console.error('Error retrieving library evidence:', error);
      return res.status(500).json({ error: 'Your library could not be searched right now.' });
    }
  });
};
