const { editionReferences } = require('../services/editionReferences');
const express = require('express');
const crypto = require('crypto');
const { fetchReadableArticle, fillEmptyArticleBody, paragraphsToHtml, stripTags } = require('../services/readableArticle');
const {
  EditionShapeError,
  answerWatchList,
  collectInbox,
  hashPublicEdition,
  isArrival,
  publicHttpUrl,
  mergeChecks,
  normalizeChecks,
  normalizeEdition,
  normalizeFollowUps,
  normalizeItem,
  profileKeysFor,
  projectPublicEdition,
  publicEditionItemId,
  publicEditionSnapshot,
  correctionOf,
  READER_STATUSES,
  readerLayerOf,
  readingsOf,
  resolveEditionProfile,
  retainHeldItems,
  sectionSilences,
  windowFor
} = require('../services/editionShape');
const { editionIndex, STAND_ORDER } = require('../services/editionIndex');
const { normalizeRuntime } = require('../services/agentRuntime');
const { quotedIn } = require('../services/agentGrounding');
const { rawCosineToAtlasScore } = require('../ai/vectorStore');

/**
 * The newsstand.
 *
 * An agent the reader already has writes the paper; this is where it lands,
 * where they read it, and where a source they liked crosses over into their
 * own library.
 *
 * No review ceremony. A bespoke paper only its reader sees does not need a
 * committee — it needs to be honest about being agent-written, which the
 * masthead does. Approval belongs to publishing something publicly, and
 * nothing here is public.
 */

/* Which runtime a token connected from. Tokens made by hand in Connections
   carry none, and a person writing carries no token: both stay empty so the
   paper can fall back to the label rather than call them "agent". */
const tokenRuntime = (req = {}) => (req.agentToken?.runtime ? normalizeRuntime(req.agentToken.runtime) : '');

/* Who is writing. The token's label is evidence; a non-ObjectId token id used
   to 500 the save. */
const scribe = (req = {}) => ({
  label: String(req.agentToken?.label || req.body?.writtenBy || '').trim().slice(0, 200),
  agentTokenId: String(req.agentToken?.id || req.agentToken?._id || '').trim(),
  runtime: tokenRuntime(req)
});

/* "Looked; nothing met the bar", signed by whoever looked. Only an agent's
   token can sign one: a receipt from nobody in particular says nothing. */
const checksFrom = (req, profile, by, at) => {
  const checks = normalizeChecks(req.body?.checked, profile);
  if (checks.length && !by.agentTokenId) {
    throw new EditionShapeError('checked is an agent\'s receipt and needs an agent token. Leave it out when writing by hand.', { field: 'checked' });
  }
  return checks.map(check => ({ ...check, by, at }));
};

/* A raw cosine of 0.72, in Atlas's 0–1 score: the floor Judgment holds its
   evidence to, so "you already hold this" means the same thing in both rooms. */
const HELD_FLOOR = rawCosineToAtlasScore(0.72);
const HELD_CANDIDATES = 12;

/* Normalized against the same standard as a whole edition — a boundary is
   required here too, or the daily door becomes the way around it.

   A link already held is a second reading when a different agent filed it,
   and a repeat when the same one did. Only two known tokens make two hands:
   a filing without one cannot be told apart from the first. */
const MAX_READINGS = 3;

const addToHeld = (held, incoming, profile, filedBy, filedAt) => {
  const kept = (held || []).map(item => (item.toObject ? item.toObject() : item));
  const keptByUrl = new Map(kept.map(item => [item.url, item]));
  const usedIds = new Set(kept.map(item => item.itemId));
  const added = [];
  const readings = [];
  const whys = [];
  incoming.forEach((raw, index) => {
    const item = normalizeItem(raw, kept.length + index, profile);
    const first = keptByUrl.get(item.url);
    if (first) {
      const hands = [first.filedBy, ...(first.readings || []).map(reading => reading.filedBy)]
        .map(signer => signer?.agentTokenId || '');
      /* The agent that filed it may come back with a better reason. */
      if (item.why && item.why !== first.why && filedBy.agentTokenId && hands[0] === filedBy.agentTokenId) {
        whys.push({ url: item.url, why: item.why });
      }
      const fresh = filedBy.agentTokenId && hands[0] && !hands.includes(filedBy.agentTokenId)
        && hands.length <= MAX_READINGS && !readings.some(reading => reading.url === item.url);
      if (fresh) {
        readings.push({
          url: item.url,
          reading: { filedBy, filedAt, finding: item.finding, boundary: item.boundary, note: item.note }
        });
      }
      return;
    }
    if (added.some(entry => entry.url === item.url)) return;
    if (usedIds.has(item.itemId)) {
      throw new EditionShapeError(`Two items share the id "${item.itemId}".`, { field: 'itemId' });
    }
    usedIds.add(item.itemId);
    added.push({ ...item, filedBy, filedAt });
  });
  return { added, readings, whys, items: [...kept, ...added] };
};

/* Searching the stand. Every word of the query must appear somewhere in the
   edition — its masthead lines or any item — so a hit is a paper that holds
   the whole thought, not one that shares a stray word. The items that carry
   the words come back with it, best first, so a caller can open the finding
   rather than the whole issue. Nothing matches, nothing comes back. */
const EDITION_ITEM_TEXT = ['title', 'sourceLabel', 'finding', 'boundary', 'plain', 'why', 'note', 'passage'];
// Imported acceptance runs keep their direct URLs and receipts. They do
// not occupy a paper slot, a search result or a new arrival.
const acceptanceProfile = /^noeis_acceptance_\d{8}$/;
const readerPapers = { $not: acceptanceProfile };

const searchTermsOf = (query = '') => [...new Set(String(query).toLowerCase().slice(0, 200).split(/\s+/).filter(Boolean))];
const textOf = (row, keys) => keys.map(key => row?.[key] || '').join(' ').toLowerCase();

const matchEdition = (edition = {}, terms = []) => {
  if (!terms.length) return null;
  const masthead = textOf(edition, ['title', 'headline', 'standfirst', 'throughLine']);
  const items = (Array.isArray(edition.items) ? edition.items : []).map(item => ({
    item,
    text: textOf(item, EDITION_ITEM_TEXT)
  }));
  const whole = `${masthead} ${items.map(entry => entry.text).join(' ')}`;
  if (!terms.every(term => whole.includes(term))) return null;
  return items
    .map(({ item, text }) => ({ item, hits: terms.filter(term => text.includes(term)).length }))
    .filter(entry => entry.hits)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 3)
    .map(({ item }) => ({
      itemId: item.itemId,
      title: item.title,
      url: item.url,
      section: item.section || '',
      finding: item.plain || item.finding
    }));
};

const serializeItem = (item) => {
  const row = item || {};
  return {
    itemId: row.itemId,
    title: row.title,
    url: row.url,
    sourceLabel: row.sourceLabel || '',
    sourceDate: row.sourceDate || '',
    section: row.section || '',
    finding: row.finding,
    boundary: row.boundary,
    note: row.note || '',
    ...readerLayerOf(row),
    filedBy: row.filedBy?.label || '',
    filedByRuntime: row.filedBy?.runtime || '',
    filedAt: row.filedAt || null,
    readings: readingsOf(row),
    savedArticleId: row.savedArticleId ? String(row.savedArticleId) : null,
    ...(row.readerState?.wasOpened && { wasOpened: true }),
    readerStatus: row.readerState?.status || 'new'
  };
};

const issueIndex = (edition, profile) => ({
  _id: String(edition._id),
  profile: edition.profile,
  profileLabel: profile?.titleLabel || edition.profile,
  issueLabel: profile?.issueLabel || 'Edition',
  title: edition.title,
  number: edition.number ?? null,
  windowStart: edition.windowStart,
  windowEnd: edition.windowEnd,
  newCount: edition.arrivals
    ? edition.arrivals.filter(publicHttpUrl).length
    : (edition.items || []).filter(isArrival).length,
  createdAt: edition.createdAt,
  updatedAt: edition.updatedAt
});

const serializeEdition = (edition = {}, {
  withItems = true, withFilings = !withItems, references = null, savedLinks = null, profiles = null, receiptsSince = null, now = new Date()
} = {}) => {
  const profile = resolveEditionProfile(edition.profile, { profiles });
  const items = (Array.isArray(edition.items) ? edition.items : []).map(serializeItem);
  if (withItems && references?.size) {
    edition.items.forEach((item, i) => {
      if (references.has(item)) items[i].references = references.get(item);
    });
  }
  if (withItems && savedLinks?.size) {
    for (const item of items) if (savedLinks.has(item.savedArticleId)) item.savedLinkOnly = true;
  }
  const silences = sectionSilences({
    profile: edition.profile,
    items,
    checks: edition.checks,
    receiptsSince,
    windowStart: edition.windowStart,
    windowEnd: edition.windowEnd,
    now,
    profiles
  });
  return {
    ...issueIndex(edition, profile),
    sections: profile?.sections || [],
    headline: edition.headline || '',
    standfirst: edition.standfirst || '',
    throughLine: edition.throughLine || '',
    watchNext: edition.watchNext || [],
    followUps: (edition.followUps || []).map(({ watch, status, note }) => ({ watch, status, note: note || '' })),
    writtenBy: edition.writtenBy?.label || '',
    writtenByRuntime: edition.writtenBy?.runtime || '',
    /* Said on every edition, on the stand and on the page: the sections this
       week never filled, and how many of its sources the reader has taken. */
    unfilled: silences.map(section => section.label),
    /* Which silence each empty section is: looked and found nothing, never
       reported, or an issue from before anyone was asked. */
    silences,
    itemCount: items.length,
    savedCount: items.filter(item => item.savedArticleId).length,
    /* A list row carries who filed into which column, and who read the same
       source after them, and nothing of what any of them said. */
    ...(withItems ? { items } : {}),
    ...(withFilings ? {
      filings: items.map(item => ({
        section: item.section,
        filedBy: item.filedBy,
        filedByRuntime: item.filedByRuntime,
        filedAt: item.filedAt,
        saved: Boolean(item.savedArticleId),
        ...(item.readings.length ? {
          readings: item.readings.map(({ filedBy, filedByRuntime, filedAt }) => ({ filedBy, filedByRuntime, filedAt }))
        } : {})
      }))
    } : {})
  };
};

/* Same length and alphabet as every other share slug here, so one public URL
   does not look guessable next to another. */
const SLUG_BYTES = 9;

const shareSlug = () => crypto.randomBytes(SLUG_BYTES)
  .toString('base64')
  .replace(/\+/g, '-')
  .replace(/\//g, '_')
  .replace(/=+$/g, '');

const isDuplicateKey = (error) => Number(error?.code) === 11000;

const PREVIEW_STALE = 'The issue changed since you previewed it. Refresh the preview before sharing.';

const noStore = (res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Pragma', 'no-cache');
};

const shareState = (share, { preview = null, currentHash = '', discussion = null } = {}) => {
  if (!share) {
    return {
      shared: false,
      ownerDisplayName: preview?.ownerDisplayName || '',
      preview,
      currentHash
    };
  }
  const snapshot = publicEditionSnapshot(share.snapshot);
  // A historical hash may include a private reason. Only a change to the
  // visible paper should prompt the owner to publish a correction.
  const contentHash = snapshot && share.contentHash !== currentHash
    ? hashPublicEdition(snapshot) : share.contentHash || '';
  return {
    shared: true,
    ...(discussion && { discussion: String(discussion._id) }),
    slug: share.slug,
    ownerDisplayName: share.ownerDisplayName || preview?.ownerDisplayName || '',
    publishedAt: share.publishedAt || null,
    contentHash,
    currentHash,
    stale: Boolean(contentHash && currentHash && contentHash !== currentHash),
    preview,
    snapshot: snapshot || null
  };
};

/* A column's keeper as it is stored and shown: a runtime the paper can mark,
   a label for the tooltip. Neither means nobody keeps it. */
const keeperOf = (raw) => {
  const runtime = raw?.runtime ? normalizeRuntime(raw.runtime) : '';
  const label = String(raw?.label || '').trim().slice(0, 60);
  return runtime || label ? { runtime, label } : null;
};

const sectionOf = section => ({
  key: section.key,
  label: section.label,
  ...(keeperOf(section.keeper) ? { keeper: keeperOf(section.keeper) } : {})
});

const serializeProfile = (profile = {}) => ({
  key: profile.key,
  title: profile.title,
  issueLabel: profile.issueLabel || 'Issue',
  cadence: profile.cadence || 'weekly',
  sections: (profile.sections || [])
    .filter(section => section && section.key && section.label)
    .map(sectionOf),
  minItems: profile.minItems ?? 1,
  maxItems: profile.maxItems ?? 15,
  configuredBy: profile.configuredBy?.label || '',
  configuredByRuntime: profile.configuredBy?.runtime || ''
});

const buildEditionRouter = ({
  auth,
  humanOnly = (_req, _res, next) => next(),
  Edition,
  EditionProfile = null,
  Article,
  /* Optional: without it, editions simply cannot be shared. */
  SharedEdition = null,
  ForumPost = null,
  User = null,
  /* Source reads and saves share the same guarded fetcher. */
  readArticle = fetchReadableArticle,
  /* Injected for the same reason: the reader's library is searched by meaning. */
  relatedHighlights = (...args) => require('../ai/semanticSearch').relatedHighlights(...args),
  onArticleSaved = () => {}
} = {}) => {
  const router = express.Router();

  const discussionOf = async share => {
    if (!share || !ForumPost) return null;
    return ForumPost.findOne({ userId: share.userId, editionSlug: share.slug, published: true }).select('itemId').lean();
  };

  /* The reader's own topics, shaped like the two Noeis ships with so that
     everything downstream — validation, sections, the empty-section sentence —
     cannot tell the difference. */
  const loadProfiles = async (userId, fields = null) => {
    if (!EditionProfile) return null;
    const rows = await EditionProfile.find({ userId }, fields).lean();
    if (!rows.length) return null;
    return Object.fromEntries(rows.map(row => [row.key, {
      key: row.key,
      titleLabel: row.title,
      issueLabel: row.issueLabel || 'Issue',
      cadence: row.cadence || 'weekly',
      sections: (row.sections || [])
        .filter(section => section && section.key && section.label)
        .map(sectionOf),
      minItems: Number.isFinite(row.minItems) ? row.minItems : 1,
      maxItems: Number.isFinite(row.maxItems) ? row.maxItems : 15
    }]));
  };

  /* When this reader's paper started taking "nothing met the bar" receipts:
     the window of its oldest issue holding one. An empty section in an issue
     from before then is never called unreported. */
  const receiptsSinceFor = async (userId, profileKey) => {
    const [first] = await Edition.find({ userId, profile: profileKey, 'checks.0': { $exists: true } }, 'windowStart')
      .sort({ windowStart: 1 })
      .limit(1)
      .lean();
    return first?.windowStart || null;
  };

  // A complete history already includes each paper's first check. Use the
  // unfiltered rows, since the earliest check need not match a search.
  const firstChecks = history => {
    const starts = new Map();
    for (const { profile, checks, windowStart } of history) {
      if (!checks?.length) continue;
      const first = starts.get(profile);
      if (!first || windowStart < first) starts.set(profile, windowStart);
    }
    return starts;
  };

  // A limited history can miss earlier checks. Look up just the papers shown.
  const earlierChecks = async (userId, editions) => {
    const keys = [...new Set(editions.map(edition => edition.profile))];
    if (!keys.length) return new Map();
    const starts = await Edition.aggregate([
      { $match: {
        userId: Edition.castObject({ userId }).userId,
        profile: { $in: keys },
        'checks.0': { $exists: true }
      } },
      { $group: { _id: '$profile', since: { $min: '$windowStart' } } }
    ]);
    return new Map(starts.map(row => [row._id, row.since]));
  };

  const present = async (edition, userId, profiles) => serializeEdition(edition, {
    profiles,
    receiptsSince: await receiptsSinceFor(userId, edition.profile)
  });

  // Reading an issue isn't a visit to each saved article. Only the owner
  // needs to know which links lack text, and only for issues returned in full.
  const savedLinksFor = async (req, editions) => {
    if (req.agentToken) return undefined;
    const ids = editions.flatMap(edition => (edition.items || []).map(item => item.savedArticleId)).filter(Boolean);
    if (!ids.length) return undefined;
    try {
      const links = await Article.distinct('_id', {
        userId: req.user.id, _id: { $in: ids }, content: { $not: /\S/ }
      });
      return new Set(links.map(String));
    } catch (_) {
      // A missing Library receipt must not prevent the paper from opening.
      return undefined;
    }
  };

  const ownerNameOf = async (userId) => {
    if (!User) return '';
    const owner = await User.findById(userId).select('name displayName').lean().catch(() => null);
    return String(owner?.displayName || owner?.name || '').trim();
  };

  const livePreviewOf = async (edition, userId) => {
    const profiles = await loadProfiles(userId);
    const ownerDisplayName = await ownerNameOf(userId);
    const preview = projectPublicEdition(edition, ownerDisplayName, {
      profiles,
      receiptsSince: await receiptsSinceFor(userId, edition.profile)
    });
    return { preview, currentHash: hashPublicEdition(preview), ownerDisplayName };
  };

  /* The issue before this window, whose watch list a follow-up answers. */
  const watchListBefore = async (userId, profileKey, windowStart) => {
    const previous = await Edition.findOne({ userId, profile: profileKey, windowEnd: { $lt: windowStart } })
      .sort({ windowEnd: -1 })
      .select('watchNext')
      .lean();
    return previous?.watchNext || [];
  };

  const checkPassage = (passage, text) => {
    if (!passage || !text) return '';
    return quotedIn(passage, [text]) ? 'found' : 'missing';
  };

  /* Only saving records the passage check on the issue. */
  const takeSource = async (item, userId) => {
    const key = { userId, url: item.url };
    const saved = await Article.findOne(key).lean();
    const source = saved?.content ? null : await readArticle({ url: item.url });
    const content = source?.ok ? source.html || paragraphsToHtml(source.content) : '';
    let article = saved || await Article.findOneAndUpdate(
      key,
      {
        $setOnInsert: {
          ...key,
          title: source.title || item.title,
          content,
          siteName: item.sourceLabel || '',
          publicationDate: item.sourceDate || '',
          highlights: []
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    if (!article.content && content) {
      // A different tab may already have filled the link while we fetched it.
      article = await fillEmptyArticleBody({ Article, ...key, content }) || await Article.findOne(key).lean();
      if (!article) throw new Error('The saved link was removed.');
    }
    const text = stripTags(article.content);
    item.passageCheck = checkPassage(item.passage, text);
    return { article, readable: Boolean(text), readError: text ? '' : source?.error || '' };
  };

  /* Up next says why it is there: the agent's reason for filing it, unless
     the reader already wrote one of their own. */
  const placeLater = async (article, userId, why = '') => {
    if (article.placement === 'later') return article;
    const now = new Date();
    const reason = article.placementReason || String(why || '').trim();
    const updated = await Article.findOneAndUpdate(
      { _id: article._id, userId },
      { $set: { placement: 'later', placementAt: now, placementReason: reason } },
      { new: true }
    );
    if (updated) return updated;
    Object.assign(article, { placement: 'later', placementAt: now, placementReason: reason });
    return article;
  };

  const ownedItem = async (req, res) => {
    const key = { _id: req.params.id, userId: req.user.id };
    // A read needs one filing. Only mutations need a document they can save.
    const edition = req.method === 'GET'
      ? await Edition.findOne(key, { items: { $elemMatch: { itemId: req.params.itemId } } }).lean()
      : await Edition.findOne(key);
    if (!edition) {
      res.status(404).json({ error: 'No such edition.' });
      return null;
    }
    const item = (edition.items || []).find(entry => entry.itemId === req.params.itemId);
    if (!item) {
      res.status(404).json({ error: 'No such item in this edition.' });
      return null;
    }
    return { edition, item };
  };

  const refuse = (res, error, fallback) => {
    if (error instanceof EditionShapeError) {
      return res.status(400).json({ error: error.message, field: error.field || '' });
    }
    /* A profile key or "undefined" used as an edition id is not an edition.
       Mongoose throws CastError; the in-memory tests never saw it, and OpenClaw
       reported HTTP 500 on the required read. */
    if (error?.name === 'CastError' && (error.path === '_id' || error.path === 'id')) {
      return res.status(404).json({ error: 'No such edition.' });
    }
    if (error?.name === 'ValidationError') {
      const first = Object.values(error.errors || {})[0];
      return res.status(400).json({
        error: first?.message || 'That edition could not be saved.',
        field: first?.path || ''
      });
    }
    console.error(`❌ ${fallback}`, error);
    return res.status(500).json({ error: fallback });
  };

  /* Whole-issue rewrite. Filing does not use this: replacing `items` after a
     duplicate-key miss lets a later loser discard an earlier loser's item. */
  const putIssue = async ({ existing, userId, doc }) => {
    if (existing) {
      return {
        saved: await Edition.findOneAndUpdate({ _id: existing._id, userId }, doc, { new: true }),
        created: false
      };
    }
    return { saved: await Edition.create({ ...doc, userId }), created: true };
  };

  /* Atomic unique append. Filter + $push so concurrent filers cannot overwrite
     each other; a miss reloads and retries with only what is still absent. */
  const appendUniqueItems = async ({ existing, userId, incoming, profile, filedBy, filedAt, writtenBy }) => {
    let held = existing;
    let merged = addToHeld(held?.items, incoming, profile, filedBy, filedAt);

    for (let attempt = 0; attempt < 8; attempt += 1) {
      if (merged.items.length > profile.maxItems) {
        throw new EditionShapeError(
          `${profile.titleLabel} holds at most ${profile.maxItems} items; this issue would have ${merged.items.length}. An edition that lists everything has chosen nothing.`
        );
      }
      const remaining = merged.added;
      if (!remaining.length) return { saved: held, added: [], readings: merged.readings, whys: merged.whys };

      const saved = await Edition.findOneAndUpdate(
        {
          _id: held._id,
          userId,
          'items.url': { $nin: remaining.map(item => item.url) },
          'items.itemId': { $nin: remaining.map(item => item.itemId) },
          $expr: {
            $lte: [
              { $add: [{ $size: { $ifNull: ['$items', []] } }, remaining.length] },
              profile.maxItems
            ]
          }
        },
        {
          $push: { items: { $each: remaining } },
          $set: { writtenBy, updatedAt: new Date() }
        },
        { new: true }
      );
      if (saved) return { saved, added: remaining, readings: merged.readings, whys: merged.whys };

      held = await Edition.findOne({ _id: held._id, userId });
      if (!held) throw new Error('No such edition.');
      merged = addToHeld(held.items, incoming, profile, filedBy, filedAt);
    }
    throw new Error('Could not file into this edition.');
  };

  /* Each reading lands only while its item still has room and no reading from
     this token: two simultaneous filings from one agent cannot leave two.
     Readings never count toward the paper's item limit. */
  const appendReadings = async ({ existing, userId, readings }) => {
    let saved = existing;
    let added = 0;
    let missed = false;
    for (const { url, reading } of readings) {
      const id = reading.filedBy.agentTokenId;
      const next = await Edition.findOneAndUpdate(
        {
          _id: saved._id,
          userId,
          items: {
            $elemMatch: {
              url,
              'filedBy.agentTokenId': { $ne: id },
              'readings.filedBy.agentTokenId': { $ne: id },
              [`readings.${MAX_READINGS - 1}`]: { $exists: false }
            }
          }
        },
        {
          $push: { 'items.$.readings': { $each: [reading], $slice: MAX_READINGS } },
          $set: { updatedAt: new Date() }
        },
        { new: true }
      );
      if (next) {
        saved = next;
        added += 1;
      } else {
        missed = true;
      }
    }
    /* A reading that lost its race may have landed from the winner: answer
       with the issue as it now stands, not as this request first read it. */
    if (missed) saved = (await Edition.findOne({ _id: saved._id, userId })) || saved;
    return { saved, added };
  };

  /* A why is rewritten only on the item its own agent filed. */
  const rewriteWhys = async ({ existing, userId, whys, filedBy }) => {
    let saved = existing;
    for (const { url, why } of whys) {
      saved = await Edition.findOneAndUpdate(
        { _id: existing._id, userId, items: { $elemMatch: { url, 'filedBy.agentTokenId': filedBy.agentTokenId } } },
        { $set: { 'items.$.why': why, updatedAt: new Date() } },
        { new: true }
      ) || saved;
    }
    return saved;
  };

  /* One line at a time, so two agents answering different lines of the same
     watch list cannot erase each other: a line is pushed only while it is
     absent, and a held one is replaced where it stands. */
  const answerFollowUps = async ({ existing, userId, followUps }) => {
    let saved = existing;
    for (const entry of followUps) {
      saved = await Edition.findOneAndUpdate(
        { _id: existing._id, userId, 'followUps.watch': { $ne: entry.watch } },
        { $push: { followUps: entry } },
        { new: true }
      ) || await Edition.findOneAndUpdate(
        { _id: existing._id, userId, 'followUps.watch': entry.watch },
        { $set: { 'followUps.$': entry } },
        { new: true }
      ) || saved;
    }
    return saved;
  };

  /* The same discipline for receipts: one per section per token, pushed only
     while none is held, so two retries cannot leave two. */
  const appendChecks = async ({ existing, userId, checks }) => {
    let held = existing;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const heldCount = (held.checks || []).length;
      const remaining = mergeChecks(held.checks, checks).slice(heldCount);
      if (!remaining.length) return { saved: held, added: [] };
      const saved = await Edition.findOneAndUpdate(
        {
          _id: held._id,
          userId,
          checks: {
            $not: {
              $elemMatch: {
                'by.agentTokenId': remaining[0].by.agentTokenId,
                section: { $in: remaining.map(check => check.section) }
              }
            }
          }
        },
        { $push: { checks: { $each: remaining } }, $set: { updatedAt: new Date() } },
        { new: true }
      );
      if (saved) return { saved, added: remaining };
      held = await Edition.findOne({ _id: held._id, userId });
      if (!held) throw new Error('No such edition.');
    }
    throw new Error('Could not file into this edition.');
  };

  /**
   * An agent hands over a week.
   *
   * Asked twice for the same window, it replaces its own edition rather than
   * printing Tuesday twice — a maintained paper is a thing an agent keeps
   * current, not a pile of drafts. Saves the reader already made survive the
   * rewrite, because those are the reader's, not the agent's.
   */
  /* The reader's standing instruction: this topic, these sections, this often.

     Written by the agent, because the reader tells their agent what they are
     interested in rather than filling in a form. Configuring a topic twice
     edits it — a reader who says "make the biotech one monthly" is changing
     their mind, not opening a second paper. */
  router.post('/api/edition-profiles', auth, async (req, res) => {
    try {
      if (!EditionProfile) return res.status(503).json({ error: 'Edition topics are not available.' });
      const key = String(req.body?.key || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      if (!key) return res.status(400).json({ error: 'key is required: a short slug for the topic, like "biotech".' });
      const title = String(req.body?.title || '').trim().slice(0, 300);
      if (!title) return res.status(400).json({ error: 'title is required: what this paper is called on its masthead.' });
      const cadence = ['daily', 'weekly', 'monthly'].includes(String(req.body?.cadence || '').trim())
        ? String(req.body.cadence).trim()
        : 'weekly';
      const hasSectionsField = Array.isArray(req.body?.sections);
      const existing = await EditionProfile.findOne({ userId: req.user.id, key });
      const standing = (existing?.sections || []).map(sectionOf);
      /* A section that does not name a keeper keeps the one it had (an empty
         `keeper: {}` names no one); only `keeper: null` lets it go. */
      const sections = (hasSectionsField ? req.body.sections : [])
        .map((section) => {
          const sectionKey = String(section?.key || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
          const keeper = section?.keeper === null
            ? null
            : keeperOf(section?.keeper) || standing.find(held => held.key === sectionKey)?.keeper || null;
          return {
            key: sectionKey,
            label: String(section?.label || '').trim().slice(0, 120),
            ...(keeper ? { keeper } : {})
          };
        })
        .filter(section => section.key && section.label)
        .slice(0, 8);
      /* Omitted sections keep the standing shape, keepers included. An
         explicit empty list is silence — not an invented evidence /
         counter-evidence layout. */
      const nextSections = hasSectionsField ? sections : standing;
      const maxItems = Math.min(Math.max(Number(req.body?.maxItems) || 15, 1), 40);
      const minItems = Math.min(Math.max(Number(req.body?.minItems) || 1, 1), maxItems);
      const configuredBy = {
        label: String(req.body?.configuredBy || req.agentToken?.label || '').trim().slice(0, 200),
        agentTokenId: String(req.agentToken?.id || req.agentToken?._id || '').trim(),
        runtime: tokenRuntime(req)
      };
      const doc = { key, title, issueLabel: String(req.body?.issueLabel || 'Issue').trim().slice(0, 60) || 'Issue', cadence, sections: nextSections, minItems, maxItems, configuredBy };
      const saved = existing
        ? await EditionProfile.findOneAndUpdate({ _id: existing._id, userId: req.user.id }, doc, { new: true })
        : await EditionProfile.create({ ...doc, userId: req.user.id });
      return res.status(existing ? 200 : 201).json(serializeProfile(saved));
    } catch (error) {
      return refuse(res, error, 'Failed to configure that edition topic.');
    }
  });

  router.get('/api/edition-profiles', auth, async (req, res) => {
    try {
      const rows = EditionProfile ? await EditionProfile.find({ userId: req.user.id }).sort({ createdAt: 1 }).lean() : [];
      return res.status(200).json({
        profiles: rows.filter(row => !acceptanceProfile.test(row.key)).map(serializeProfile),
        builtIn: profileKeysFor(null).filter(key => !rows.some(row => row.key === key))
      });
    } catch (error) {
      return refuse(res, error, 'Failed to list edition topics.');
    }
  });

  router.delete('/api/edition-profiles/:key', auth, humanOnly, async (req, res) => {
    try {
      if (!EditionProfile) return res.status(503).json({ error: 'Edition topics are not available.' });
      const removed = await EditionProfile.findOneAndDelete({ userId: req.user.id, key: String(req.params.key || '').trim() });
      if (!removed) return res.status(404).json({ error: 'No such edition topic.' });
      return res.status(200).json({ key: removed.key, removed: true });
    } catch (error) {
      return refuse(res, error, 'Failed to remove that edition topic.');
    }
  });

  /* Add to the issue this moment belongs to.

     The whole point of a maintained paper: an agent files what it found this
     morning without having to know, or resend, what it filed on Monday. The
     window comes from the topic's cadence rather than from the caller, so two
     agents filing the same day file into the same issue. */
  router.post('/api/editions/file', auth, async (req, res) => {
    try {
      const userId = req.user.id;
      const profiles = await loadProfiles(userId);
      const profile = resolveEditionProfile(req.body?.profile, { profiles });
      if (!profile) {
        return res.status(400).json({
          error: `Unknown edition topic "${req.body?.profile || ''}". Known topics: ${profileKeysFor(profiles).join(', ')}. Configure a new one before filing into it.`
        });
      }
      const filedBy = scribe(req);
      const filedAt = new Date();
      const incoming = Array.isArray(req.body?.items) ? req.body.items : [];
      const checks = checksFrom(req, profile, filedBy, filedAt);
      const followUps = normalizeFollowUps(req.body?.followUps);
      const headline = String(req.body?.headline || '').trim().slice(0, 200);
      if (!incoming.length && !checks.length && !followUps.length && !headline) {
        return res.status(400).json({
          error: 'Send items (what you found, with a boundary on each), checked (the sections you looked at where nothing met your bar), followUps (what became of the last issue\'s watch list), or a headline.'
        });
      }

      const { windowStart, windowEnd } = windowFor(profile.cadence || 'weekly', req.body?.now ? new Date(req.body.now) : new Date());
      const title = String(req.body?.title || '').trim().slice(0, 300) || profile.titleLabel;
      const standfirst = String(req.body?.standfirst || '').trim().slice(0, 2400);
      const watchList = followUps.length ? await watchListBefore(userId, profile.key, windowStart) : [];
      const answered = answerWatchList(followUps, watchList);

      let existing = await Edition.findOne({ userId, profile: profile.key, windowStart, windowEnd });
      let saved;
      let created = false;
      let added = [];
      let readingsAdded = 0;
      let whysRewritten = 0;
      let checksAdded = [];
      if (!existing) {
        const prepared = addToHeld([], incoming, profile, filedBy, filedAt);
        if (prepared.items.length > profile.maxItems) {
          return res.status(400).json({
            error: `${profile.titleLabel} holds at most ${profile.maxItems} items; this issue would have ${prepared.items.length}. An edition that lists everything has chosen nothing.`
          });
        }
        try {
          saved = await Edition.create({
            userId,
            profile: profile.key,
            title,
            windowStart,
            windowEnd,
            headline,
            standfirst,
            ...(answered.length ? { followUps: answered } : {}),
            items: prepared.items,
            checks,
            writtenBy: filedBy
          });
          created = true;
          added = prepared.added;
          checksAdded = checks;
        } catch (error) {
          if (!isDuplicateKey(error)) throw error;
          existing = await Edition.findOne({ userId, profile: profile.key, windowStart, windowEnd });
          if (!existing) throw error;
        }
      }
      if (!created) {
        const writtenBy = filedBy.label ? filedBy : (existing.writtenBy || filedBy);
        const appended = await appendUniqueItems({
          existing,
          userId,
          incoming,
          profile,
          filedBy,
          filedAt,
          writtenBy
        });
        const reasoned = await rewriteWhys({ existing: appended.saved, userId, whys: appended.whys, filedBy });
        const read = await appendReadings({ existing: reasoned, userId, readings: appended.readings });
        const checked = await appendChecks({ existing: read.saved, userId, checks });
        saved = checked.saved;
        /* The newest headline is the one that has seen the most of the week. */
        if (headline) saved = await Edition.findOneAndUpdate({ _id: saved._id, userId }, { $set: { headline } }, { new: true });
        if (answered.length) saved = await answerFollowUps({ existing: saved, userId, followUps: answered });
        added = appended.added;
        whysRewritten = appended.whys.length;
        readingsAdded = read.added;
        checksAdded = checked.added;
      }

      return res.status(created ? 201 : 200).json({
        ...await present(saved, req.user.id, profiles),
        added: added.length,
        readingsAdded,
        alreadyHeld: incoming.length - added.length - readingsAdded,
        whysRewritten,
        checksAdded: checksAdded.length,
        /* The reader sees the finding's first line where a why is missing. */
        withoutWhy: added.filter(item => !item.why).map(item => item.title)
      });
    } catch (error) {
      return refuse(res, error, 'Failed to file into that edition.');
    }
  });

  router.post('/api/editions', auth, async (req, res) => {
    try {
      const userId = req.user.id;
      const profiles = await loadProfiles(userId);
      const built = normalizeEdition(req.body, { profiles });
      if (built.followUps.length) {
        built.followUps = answerWatchList(built.followUps, await watchListBefore(userId, built.profile, built.windowStart));
      }
      const existing = await Edition.findOne({
        userId,
        profile: built.profile,
        windowStart: built.windowStart,
        windowEnd: built.windowEnd
      });

      /* A rewrite keeps what the reader did and who did the work: a save they
         made, a reading choice, and the byline an earlier filing earned.
         Identity follows the source URL, so a reorder does not mint a new item. */
      const writtenBy = scribe(req);
      const now = new Date();
      const checks = checksFrom(req, resolveEditionProfile(built.profile, { profiles }), writtenBy, now);
      let held = existing;
      let saved;
      let created = false;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const items = retainHeldItems(built.items, held?.items || [], writtenBy, now);
        try {
          const put = await putIssue({
            existing: held,
            userId,
            /* Receipts are never part of the replacement: a rewrite that read
               the issue before another agent's receipt landed would drop it. */
            doc: { ...built, items, writtenBy, ...(held ? {} : { checks }) }
          });
          saved = put.saved;
          created = put.created;
          break;
        } catch (error) {
          if (!isDuplicateKey(error) || held || attempt === 1) throw error;
          held = await Edition.findOne({
            userId,
            profile: built.profile,
            windowStart: built.windowStart,
            windowEnd: built.windowEnd
          });
          if (!held) throw error;
        }
      }

      if (!created && checks.length) saved = (await appendChecks({ existing: saved, userId, checks })).saved;

      return res.status(created ? 201 : 200).json(await present(saved, req.user.id, profiles));
    } catch (error) {
      return refuse(res, error, 'Failed to file the edition.');
    }
  });

  /* The stand. Newest window first, and each row carries the two sentences
     that matter: what the week left empty, and how much of it you took. */
  router.get('/api/editions', auth, async (req, res) => {
    try {
      const terms = searchTermsOf(req.query?.q);
      const open = terms.length && req.query?.open !== 'newest' ? '' : req.query?.open;
      const indexOnly = open === 'covers' || open === 'directory';
      const topics = loadProfiles(req.user.id, indexOnly ? 'key title issueLabel' : null);
      const profile = req.query?.profile && resolveEditionProfile(req.query.profile, { profiles: await topics });
      const query = { userId: req.user.id, profile: profile?.key || readerPapers };
      /* Inbox already loads 200. The stand can be asked for 500, never more. */
      const limit = Math.min(Math.abs(Math.trunc(Number(req.query?.limit))) || 40, 500);
      /* A search reads the same 500 the stand can show, then keeps the hits. */
      const fetchLimit = terms.length ? 500 : limit;
      const [profiles, found] = await Promise.all([
        topics,
        indexOnly
          ? editionIndex(Edition, query, fetchLimit, open, Number(req.query.backIssues))
          : Edition.find(query, null, { batchSize: fetchLimit })
            .sort(STAND_ORDER).limit(fetchLimit).lean()
      ]);
      const indexOfIssue = row => issueIndex(row, resolveEditionProfile(row.profile, { profiles }));
      if (indexOnly) {
        return res.json({ editions: found.map(row => ({
          ...indexOfIssue(row), headline: row.headline, cover: row.cover,
          ...(row.watchNext?.length && { watchNext: row.watchNext })
        })) });
      }

      const matched = terms.length
        ? found.map(edition => ({ edition, matches: matchEdition(edition, terms) }))
          .filter(entry => entry.matches).slice(0, limit)
        : found.map(edition => ({ edition }));
      const editions = matched.map(entry => entry.edition);
      // Newest follows the run's window start, even when windows overlap.
      const newest = new Map();
      if (['newest', 'front'].includes(open)) {
        for (const edition of editions) {
          const held = newest.get(edition.profile);
          if (!held || new Date(edition.windowStart) >= new Date(held.windowStart)) newest.set(edition.profile, edition);
        }
      }
      const opened = new Set(newest.values());
      const [receipts, savedLinks, references] = await Promise.all([
        found.length < fetchLimit ? firstChecks(found) : earlierChecks(req.user.id, editions),
        savedLinksFor(req, [...opened]),
        editionReferences(Article, req, opened)
      ]);
      return res.status(200).json({
        editions: matched.map(({ edition, matches }) => {
          if (open === 'front' && newest.size > 1 && !opened.has(edition)) {
            return {
              ...indexOfIssue(edition),
              headline: edition.headline,
              standfirst: edition.standfirst,
              watchNext: edition.watchNext,
              followUps: edition.followUps
            };
          }
          const row = serializeEdition(edition, {
            withItems: opened.has(edition),
            withFilings: open !== 'front' || !opened.has(edition),
            savedLinks,
            references,
            profiles,
            receiptsSince: receipts.get(edition.profile)
          });
          return matches ? { ...row, matches } : row;
        })
      });
    } catch (error) {
      return refuse(res, error, 'Failed to open the newsstand.');
    }
  });

  /* New arrivals across every paper. Bounded, newest filing first. Missing
     reader state means new, so a legacy item still shows up. */
  router.get('/api/editions/inbox', auth, async (req, res) => {
    try {
      const userId = req.user.id;
      const profiles = await loadProfiles(userId);
      const editions = await Edition.find({ userId, profile: readerPapers })
        .sort({ windowEnd: -1, createdAt: -1 })
        .limit(200)
        .lean();
      return res.status(200).json(collectInbox(editions, {
        cursor: String(req.query?.cursor || ''),
        limit: Number(req.query?.limit) || 20,
        profiles,
        withContent: req.query?.view === 'power',
        profile: String(req.query?.profile || ''),
        by: String(req.query?.by || '')
      }));
    } catch (error) {
      return refuse(res, error, 'Failed to open new items.');
    }
  });

  router.get('/api/editions/:id', auth, async (req, res) => {
    try {
      const edition = await Edition.findOne({ _id: req.params.id, userId: req.user.id }).lean();
      if (!edition) return res.status(404).json({ error: 'No such edition.' });
      const [profiles, receiptsSince, savedLinks, references] = await Promise.all([
        loadProfiles(req.user.id),
        receiptsSinceFor(req.user.id, edition.profile),
        savedLinksFor(req, [edition]),
        editionReferences(Article, req, [edition])
      ]);
      return res.status(200).json(serializeEdition(edition, { profiles, receiptsSince, savedLinks, references }));
    } catch (error) {
      return refuse(res, error, 'Failed to open the edition.');
    }
  });

  /**
   * What the reader already holds that a finding touches.
   *
   * Eligibility: the reader's own highlights, never the source this finding
   * saved. Quality: a strong match by meaning, the same floor Judgment uses
   * for evidence, and only the best one. Silence: nothing qualifies, and the
   * page says nothing. A search that could not run says so as `unknown`, so
   * an empty answer is never mistaken for a library with nothing in it.
   */
  router.get('/api/editions/:id/items/:itemId/held', auth, humanOnly, async (req, res) => {
    try {
      const found = await ownedItem(req, res);
      if (!found) return undefined;
      const { item } = found;
      let rows;
      try {
        /* Wide enough that highlights from the finding's own source, which never
           count, cannot crowd out the best one that does. */
        rows = await relatedHighlights({ text: [item.title, item.finding].join('. '), limit: HELD_CANDIDATES, userId: String(req.user.id) });
      } catch (_error) {
        return res.status(200).json({ held: null, unknown: true });
      }
      const best = (rows || []).find(row => (
        Number(row.score) >= HELD_FLOOR && String(row.articleId || '') !== String(item.savedArticleId || '')
      ));
      return res.status(200).json({
        held: best
          ? { highlightId: String(best.objectId), text: best.title, articleId: String(best.articleId || ''), articleTitle: best.articleTitle || '' }
          : null
      });
    } catch (error) {
      return refuse(res, error, 'Failed to look through your library.');
    }
  });

  /* Prefer the same owner and URL as a save. A bare link can still be read
     online, but only an actual saved body can supply a Library passage. */
  router.get('/api/editions/:id/items/:itemId/read', auth, humanOnly, async (req, res) => {
    noStore(res);
    try {
      const found = await ownedItem(req, res);
      if (!found) return undefined;
      const { item } = found;
      const saved = await Article.findOne({ userId: req.user.id, url: item.url }, 'content').lean();
      const savedText = stripTags(saved?.content);
      let text = savedText;
      if (!text) {
        const readable = await readArticle({ url: item.url });
        if (!readable.ok || !readable.content?.trim()) {
          return res.status(422).json({ error: 'This source is unavailable here. Open the original instead.' });
        }
        text = readable.content;
      }
      return res.json({
        content: paragraphsToHtml(text),
        passageCheck: checkPassage(item.passage, text),
        savedArticleId: savedText ? String(saved._id) : null
      });
    } catch (error) {
      return refuse(res, error, 'Failed to read that source.');
    }
  });

  /**
   * The save door.
   *
   * Every other surface in this product reads library to wiki: a page cites
   * what you already own. An edition runs the other way — it cites what an
   * agent found and you have not taken. This is the one crossing, and it is
   * what makes the paper an intake surface rather than something you read and
   * close.
   *
   * The row it makes is the same row the extension makes, keyed on the URL,
   * so saving a source you already own adopts your copy instead of forking it.
   */
  router.post('/api/editions/:id/items/:itemId/save', auth, humanOnly, async (req, res) => {
    try {
      const found = await ownedItem(req, res);
      if (!found) return undefined;
      const { edition, item } = found;
      const userId = req.user.id;
      const profiles = await loadProfiles(userId);

      const taken = await takeSource(item, userId);
      item.savedArticleId = taken.article._id;
      await edition.save();
      onArticleSaved(taken.article, { userId });

      return res.status(200).json({
        articleId: String(taken.article._id),
        readable: taken.readable,
        readError: taken.readError,
        edition: await present(edition, req.user.id, profiles)
      });
    } catch (error) {
      return refuse(res, error, 'Failed to save that source.');
    }
  });

  /* Save, move to Later, and take the arrival out of New — in that order.
     The arrival is not acknowledged until both the row and the placement hold. */
  router.post('/api/editions/:id/items/:itemId/later', auth, humanOnly, async (req, res) => {
    try {
      const found = await ownedItem(req, res);
      if (!found) return undefined;
      const { edition, item } = found;
      const userId = req.user.id;
      const profiles = await loadProfiles(userId);

      const taken = await takeSource(item, userId);
      item.savedArticleId = taken.article._id;
      onArticleSaved(taken.article, { userId });

      const previous = taken.article.placement || 'stream';
      let placed = true;
      try {
        await placeLater(taken.article, userId, item.why);
      } catch (_placeError) {
        placed = false;
      }

      if (placed) {
        const wasOpened = item.readerState?.status === 'opened' || item.readerState?.wasOpened;
        item.readerState = { status: 'later', at: new Date(), ...(wasOpened && { wasOpened: true }) };
      }
      await edition.save();

      return res.status(200).json({
        articleId: String(taken.article._id),
        readable: taken.readable,
        readError: taken.readError,
        placed,
        fromSetAside: previous === 'setAside',
        edition: await present(edition, req.user.id, profiles),
        error: placed ? '' : 'Saved to Library; could not add it to Up next — Retry'
      });
    } catch (error) {
      return refuse(res, error, 'Failed to save that source for later.');
    }
  });

  router.post('/api/editions/:id/items/:itemId/state', auth, humanOnly, async (req, res) => {
    try {
      const status = String(req.body?.status || '').trim();
      if (status === 'later') {
        return res.status(400).json({ error: 'Use the later door to save and place the source.' });
      }
      if (status !== 'new' && !READER_STATUSES.includes(status)) {
        return res.status(400).json({ error: 'status must be opened, dismissed, or new.' });
      }
      const found = await ownedItem(req, res);
      if (!found) return undefined;
      const { edition, item } = found;
      if (status === 'opened' && item.readerState?.status === 'later') {
        item.readerState.wasOpened = true;
      } else {
        item.readerState = status === 'new' ? undefined : { status, at: new Date() };
      }
      await edition.save();
      const profiles = await loadProfiles(req.user.id);
      return res.status(200).json({
        itemId: item.itemId,
        readerStatus: item.readerState?.status || 'new',
        edition: await present(edition, req.user.id, profiles)
      });
    } catch (error) {
      return refuse(res, error, 'Failed to remember that choice.');
    }
  });

  /**
   * Share a paper.
   *
   * Human only, and idempotent — asking twice hands back the same link rather
   * than minting a second one, because a reader who has already sent the
   * first would then have two live URLs for one paper. The snapshot is frozen
   * at create; asking twice does not quietly republish later private edits.
   */
  router.post('/api/editions/:id/share', auth, humanOnly, async (req, res) => {
    if (!SharedEdition) return res.status(503).json({ error: 'Sharing is not available.' });
    try {
      const userId = req.user.id;
      const edition = await Edition.findOne({ _id: req.params.id, userId }).lean();
      if (!edition) return res.status(404).json({ error: 'No such edition.' });

      const { preview, currentHash, ownerDisplayName } = await livePreviewOf(edition, userId);
      const previewHash = String(req.body?.previewHash || '').trim();
      if (previewHash && previewHash !== currentHash) {
        return res.status(409).json({ error: PREVIEW_STALE, field: 'previewHash' });
      }

      const existing = await SharedEdition.findOne({ userId, editionId: edition._id }).lean();
      if (existing) {
        return res.status(200).json(shareState(existing, { preview, currentHash }));
      }

      const now = new Date();
      try {
        const created = await SharedEdition.create({
          userId,
          editionId: edition._id,
          slug: shareSlug(),
          ownerDisplayName,
          snapshot: preview,
          contentHash: currentHash,
          publishedAt: now
        });
        return res.status(201).json(shareState(created, { preview, currentHash }));
      } catch (error) {
        if (!isDuplicateKey(error)) throw error;
        const raced = await SharedEdition.findOne({ userId, editionId: edition._id }).lean();
        if (!raced) throw error;
        return res.status(200).json(shareState(raced, { preview, currentHash }));
      }
    } catch (error) {
      return refuse(res, error, 'Failed to share that edition.');
    }
  });

  router.get('/api/editions/:id/share', auth, async (req, res) => {
    if (!SharedEdition) return res.status(503).json({ error: 'Sharing is not available.' });
    try {
      const userId = req.user.id;
      const edition = await Edition.findOne({ _id: req.params.id, userId }).lean();
      if (!edition) return res.status(404).json({ error: 'No such edition.' });
      const { preview, currentHash } = await livePreviewOf(edition, userId);
      const found = await SharedEdition.findOne({ userId, editionId: edition._id }).lean();
      const discussion = await discussionOf(found);
      return res.status(200).json(shareState(found, { preview, currentHash, discussion }));
    } catch (error) {
      return refuse(res, error, 'Failed to read that share.');
    }
  });

  /* Replace the published version under the same URL. Bound to the preview
     the owner just approved, so a rewrite that landed while the panel was
     open cannot publish unseen changes. */
  router.put('/api/editions/:id/share', auth, humanOnly, async (req, res) => {
    if (!SharedEdition) return res.status(503).json({ error: 'Sharing is not available.' });
    try {
      const userId = req.user.id;
      const edition = await Edition.findOne({ _id: req.params.id, userId }).lean();
      if (!edition) return res.status(404).json({ error: 'No such edition.' });

      const { preview, currentHash, ownerDisplayName } = await livePreviewOf(edition, userId);
      const previewHash = String(req.body?.previewHash || '').trim();
      if (!previewHash || previewHash !== currentHash) {
        return res.status(409).json({ error: PREVIEW_STALE, field: 'previewHash' });
      }

      const existing = await SharedEdition.findOne({ userId, editionId: edition._id }).lean();
      if (!existing) return res.status(404).json({ error: 'This paper is not shared.' });

      const discussion = await discussionOf(existing);
      const correction = String(req.body?.correction || '').trim();
      if (correction.length > 300 || (discussion && !correction)) {
        return res.status(400).json({ error: 'Add a public correction of up to 300 characters.' });
      }
      const discussedId = discussion && publicEditionItemId(discussion.itemId);
      if (discussion && !preview.items.some(item => item.itemId === discussedId && item.finding)) {
        return res.status(409).json({ error: 'Keep the discussed finding or withdraw the shared issue first.' });
      }
      const now = new Date();
      const updated = await SharedEdition.findOneAndUpdate(
        { userId, editionId: edition._id },
        {
          $set: {
            snapshot: preview,
            correction,
            contentHash: currentHash,
            publishedAt: now,
            ownerDisplayName: ownerDisplayName || existing.ownerDisplayName || ''
          }
        },
        { new: true }
      );
      const row = updated && typeof updated.toObject === 'function' ? updated.toObject() : updated;
      return res.status(200).json(shareState(row, { preview, currentHash, discussion }));
    } catch (error) {
      return refuse(res, error, 'Failed to update that share.');
    }
  });

  /* Revoking removes the row, so the link stops resolving rather than
     resolving to a refusal that confirms the paper exists. Sharing again
     mints a new slug; the old URL stays dead. */
  router.delete('/api/editions/:id/share', auth, humanOnly, async (req, res) => {
    if (!SharedEdition) return res.status(200).json({ revoked: true });
    try {
      await SharedEdition.deleteOne({ userId: req.user.id, editionId: req.params.id });
      return res.status(200).json({ revoked: true });
    } catch (error) {
      return refuse(res, error, 'Failed to revoke that share.');
    }
  });

  /* The public read. The snapshot, and nothing live. A revoked or never-
     minted slug is the same unanswered link. */
  router.get('/api/public/editions/:slug', async (req, res) => {
    noStore(res);
    if (!SharedEdition) return res.status(404).json({ error: 'No such edition.' });
    try {
      const share = await SharedEdition.findOne({ slug: String(req.params.slug || '').trim() }).lean();
      if (!share?.snapshot) return res.status(404).json({ error: 'No such edition.' });
      return res.status(200).json({ ...publicEditionSnapshot(share.snapshot), ...correctionOf(share) });
    } catch (error) {
      return refuse(res, error, 'Failed to open that edition.');
    }
  });

  /* A paper you did not want. Human only: an agent that could delete its own
     back issues could quietly rewrite what it told you last week. */
  router.delete('/api/editions/:id', auth, humanOnly, async (req, res) => {
    try {
      const removed = await Edition.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
      if (!removed) return res.status(404).json({ error: 'No such edition.' });
      // A paper you threw away is not still lying open for anyone with the link.
      await SharedEdition?.deleteOne({ userId: req.user.id, editionId: removed._id });
      return res.status(200).json({ removed: true });
    } catch (error) {
      return refuse(res, error, 'Failed to remove the edition.');
    }
  });

  return router;
};

module.exports = { buildEditionRouter, serializeEdition, serializeItem, matchEdition, searchTermsOf };
