const { pruneWikiRevisionHistory } = require('./wikiRevisionRetentionService');
const { assertVerifiedBackup } = require('./mongoBackupService');
const { archiveEligibleRevisionHistories } = require('./wikiRevisionHistoryArchivalService');
const { everyReader } = require('../models/tenant');

const TERMINAL_RUN_STATUSES = ['completed', 'failed', 'needs_review'];
const TERMINAL_EVENT_STATUSES = ['processed', 'failed', 'ignored'];
const DEFAULT_RETENTION_DAYS = 45;
const PRESSURE_RETENTION_DAYS = 14;
const DEFAULT_RECENT_REVISION_LIMIT = 20;
const PRESSURE_RECENT_REVISION_LIMIT = 5;
const DEFAULT_HIGH_WATER_BYTES = 420 * 1024 * 1024;
const SYSTEM_DATABASES = new Set(['admin', 'config', 'local']);

const cleanId = value => String(value?._id || value || '').trim();

const collectObjectIds = (value, found = new Set()) => {
  if (typeof value === 'string') {
    (value.match(/[a-f0-9]{24}/gi) || []).forEach(match => found.add(match.toLowerCase()));
  } else if (Array.isArray(value)) {
    value.forEach(item => collectObjectIds(item, found));
  } else if (value && typeof value === 'object') {
    Object.values(value).forEach(item => collectObjectIds(item, found));
  }
  return found;
};

// The governor weighs the whole database, every reader at once.
const loadRows = async ({ Model, query = {}, select = '', sort = null, limit = 0 } = {}) => {
  if (!Model || typeof Model.find !== 'function') return [];
  let request = everyReader(Model.find(query));
  if (select && typeof request.select === 'function') request = request.select(select);
  if (sort && typeof request.sort === 'function') request = request.sort(sort);
  if (limit && typeof request.limit === 'function') request = request.limit(limit);
  return typeof request.lean === 'function' ? request.lean() : request;
};

const metricFromStats = (name, stats = {}) => {
  const dataBytes = Number(stats.dataSize || 0);
  const indexBytes = Number(stats.indexSize || 0);
  return { name, dataBytes, indexBytes, logicalBytes: dataBytes + indexBytes };
};

/* How much of the ceiling wiki history may occupy. The rest is the reading the
   product is actually for, plus room to work in. */
const REVISION_BUDGET_SHARE = 0.5;
const MIN_RECENT_REVISIONS = 3;

/**
 * How many recent revisions a page may keep, worked out from the disk.
 *
 * The old answer was 20, or 5 once the cluster was already in trouble. Neither
 * number knew how many pages there were or how big a revision is, so 279 pages
 * at 20 apiece licensed about 730MB of history on a 512MB cluster — the policy
 * could not hold the line however it was tuned, because it was denominated in
 * revisions and the constraint is bytes.
 *
 * So: take the share of the ceiling history may have, divide it by the pages
 * that must share it, and see how many revisions of the size this wiki actually
 * writes will fit. Cheap history is allowed to be long — which is the point,
 * because a pass that changes nothing now costs almost nothing to record, and a
 * budget in bytes notices that on its own where a budget in counts never could.
 *
 * The floor is there because a page with no recent history is not a page whose
 * history is small; it is a page you cannot see the work on.
 */
const revisionKeepLimit = ({
  highWaterBytes = DEFAULT_HIGH_WATER_BYTES,
  pageCount = 0,
  averageRevisionBytes = 0,
  ceiling = DEFAULT_RECENT_REVISION_LIMIT,
  floor = MIN_RECENT_REVISIONS
} = {}) => {
  const pages = Math.max(1, Number(pageCount) || 0);
  const perRevision = Number(averageRevisionBytes) || 0;
  const top = Math.max(1, Number(ceiling) || DEFAULT_RECENT_REVISION_LIMIT);
  /* Nothing measured is not permission to keep everything, but it is no reason
     to start deleting either: fall back to the ceiling and say so upstream. */
  if (perRevision <= 0) return top;
  const budget = Math.max(0, Number(highWaterBytes) || 0) * REVISION_BUDGET_SHARE;
  const affordable = Math.floor(budget / pages / perRevision);
  return Math.max(Math.max(1, Number(floor) || 1), Math.min(top, affordable));
};

const readStorageMetrics = async (db) => {
  if (!db || typeof db.command !== 'function') return null;
  const canReadCluster = typeof db.admin === 'function' && typeof db.client?.db === 'function';
  if (canReadCluster) {
    let listing;
    try {
      listing = await db.admin().listDatabases({ nameOnly: true });
    } catch (error) {
      const database = metricFromStats(db.databaseName || 'current', await db.command({ dbStats: 1 }));
      return {
        dataBytes: database.dataBytes,
        indexBytes: database.indexBytes,
        logicalBytes: database.logicalBytes,
        scope: 'database',
        complete: false,
        measurementError: error?.message || 'Cluster database inventory unavailable',
        databases: [database]
      };
    }
    const names = (listing.databases || []).map(row => row.name).filter(name => !SYSTEM_DATABASES.has(name));
    const databases = await Promise.all(names.map(async name => metricFromStats(
      name,
      await db.client.db(name).command({ dbStats: 1 })
    )));
    const totals = databases.reduce((sum, item) => ({
      dataBytes: sum.dataBytes + item.dataBytes,
      indexBytes: sum.indexBytes + item.indexBytes,
      logicalBytes: sum.logicalBytes + item.logicalBytes
    }), { dataBytes: 0, indexBytes: 0, logicalBytes: 0 });
    return { ...totals, scope: 'cluster', complete: true, databases };
  }
  const database = metricFromStats(db.databaseName || 'current', await db.command({ dbStats: 1 }));
  return {
    dataBytes: database.dataBytes,
    indexBytes: database.indexBytes,
    logicalBytes: database.logicalBytes,
    scope: 'database',
    complete: false,
    databases: [database]
  };
};

const buildOperationalRetentionPlan = ({ candidates = [], referencedIds = [] } = {}) => {
  const referenced = new Set((referencedIds || []).map(cleanId).filter(Boolean));
  const protectedIds = [];
  const deleteIds = [];
  candidates.forEach((candidate) => {
    const candidateId = cleanId(candidate);
    if (!candidateId) return;
    if (referenced.has(candidateId)) protectedIds.push(candidateId);
    else deleteIds.push(candidateId);
  });
  return { protectedIds, deleteIds };
};

const referencedFieldIds = (rows = [], field) => rows.map(row => cleanId(row?.[field])).filter(Boolean);

const pruneHeavyRevisionPages = async ({
  WikiRevision,
  WikiPage,
  pageLimit = 10,
  recentLimit = 20,
  snapshotByteThreshold = 12 * 1024 * 1024,
  dryRun = false,
  backupDryRun = false,
  beforeCompactSnapshots = null
} = {}) => {
  if (!WikiRevision || !WikiPage || typeof WikiRevision.aggregate !== 'function') return [];
  const groups = await everyReader(WikiRevision.aggregate([
    { $match: { snapshotPrunedAt: null } },
    {
      $group: {
        _id: { userId: '$userId', pageId: '$pageId' },
        count: { $sum: 1 },
        bytes: { $sum: { $bsonSize: '$$ROOT' } }
      }
    },
    {
      $match: {
        $or: [
          { count: { $gt: Math.max(1, Number(recentLimit) || 20) } },
          { bytes: { $gt: snapshotByteThreshold } }
        ]
      }
    },
    { $sort: { bytes: -1 } },
    { $limit: Math.max(1, Math.min(Number(pageLimit) || 10, 50)) }
  ]));
  const results = [];
  for (const group of groups) {
    /* A Wiki page can carry a large rendered body and source inventory. The
       retention decision needs only durable identity references; loading the
       whole page made a read-only governor spend a minute transferring pages
       it would never inspect. */
    const pageQuery = WikiPage.findOne({ _id: group._id.pageId, userId: group._id.userId });
    const page = typeof pageQuery?.select === 'function'
      ? await pageQuery.select('externalWatches freshness publicProof judgment aiState.firstHeadCandidateRevisionId aiState.maintenanceCandidateRevisionId')
      : await pageQuery;
    if (!page) continue;
    const result = await pruneWikiRevisionHistory({
      WikiRevision,
      userId: group._id.userId,
      pageId: group._id.pageId,
      page,
      recentLimit,
      pruneThreshold: 0,
      snapshotByteThreshold: 0,
      dryRun,
      backupDryRun,
      beforeCompactSnapshots
    });
    results.push({
      pageId: cleanId(group._id.pageId),
      beforeCount: Number(group.count || 0),
      beforeBytes: Number(group.bytes || 0),
      compactableSnapshots: result?.compactableSnapshotIds?.length || 0,
      compactableSnapshotBytes: Number(result?.compactableSnapshotBytes || 0),
      backup: result?.backup || null
    });
  }
  return results;
};

const runWikiStorageGovernor = async ({
  models = {},
  db = null,
  now = new Date(),
  retentionDays = DEFAULT_RETENTION_DAYS,
  pressureRetentionDays = PRESSURE_RETENTION_DAYS,
  recentRevisionLimit = DEFAULT_RECENT_REVISION_LIMIT,
  pressureRecentRevisionLimit = PRESSURE_RECENT_REVISION_LIMIT,
  highWaterBytes = DEFAULT_HIGH_WATER_BYTES,
  batchSize = 2500,
  revisionPageLimit = 10,
  historyArchiveApply = false,
  historyArchiveLimit = 3,
  dryRun = false,
  backupDryRun = false,
  backupRevisionSnapshots = null,
  backupOperationalRows = null
} = {}) => {
  const {
    WikiRevision,
    WikiPage,
    WikiMaintenanceRun,
    WikiSourceEvent,
    NoeisReceipt
  } = models;
  const database = db || WikiRevision?.db?.db || WikiRevision?.db;
  const before = await readStorageMetrics(database);
  // A partial measurement must never be interpreted as proof that the shared
  // Atlas cluster is below its limit.
  const underPressure = before?.complete === false
    || Number(before?.logicalBytes || 0) >= Number(highWaterBytes || DEFAULT_HIGH_WATER_BYTES);
  const effectiveRetentionDays = underPressure
    ? Math.min(Number(retentionDays) || DEFAULT_RETENTION_DAYS, Number(pressureRetentionDays) || PRESSURE_RETENTION_DAYS)
    : Number(retentionDays) || DEFAULT_RETENTION_DAYS;
  /* What the wiki actually costs per revision, measured rather than assumed, so
     the budget below is denominated in the same unit as the limit that broke. */
  const revisionCensus = typeof WikiRevision?.aggregate === 'function'
    ? await everyReader(WikiRevision.aggregate([
      { $match: { snapshotPrunedAt: null } },
      { $group: { _id: null, count: { $sum: 1 }, bytes: { $sum: { $bsonSize: '$$ROOT' } } } }
    ])).catch(() => [])
    : [];
  const revisionCount = Number(revisionCensus?.[0]?.count || 0);
  const averageRevisionBytes = revisionCount ? Number(revisionCensus[0].bytes || 0) / revisionCount : 0;
  const pageCount = typeof WikiPage?.countDocuments === 'function'
    ? await everyReader(WikiPage.countDocuments({})).catch(() => 0)
    : 0;
  const budgetedRecentRevisionLimit = revisionKeepLimit({
    highWaterBytes,
    pageCount,
    averageRevisionBytes,
    ceiling: Math.max(1, Number(recentRevisionLimit) || DEFAULT_RECENT_REVISION_LIMIT)
  });
  /* Pressure still tightens things, but it is now a floor on urgency rather
     than the only time the disk is consulted. */
  const effectiveRecentRevisionLimit = underPressure
    ? Math.min(
      budgetedRecentRevisionLimit,
      Math.max(1, Number(pressureRecentRevisionLimit) || PRESSURE_RECENT_REVISION_LIMIT)
    )
    : budgetedRecentRevisionLimit;
  const cutoff = new Date(now.getTime() - Math.max(7, effectiveRetentionDays) * 24 * 60 * 60 * 1000);
  const limit = Math.max(1, Math.min(Number(batchSize) || 2500, 10000));

  const historyArchive = underPressure
    ? await archiveEligibleRevisionHistories({
      WikiRevision,
      now,
      recentLimit: effectiveRecentRevisionLimit,
      limit: historyArchiveLimit,
      dryRun: !historyArchiveApply
    })
    : { dryRun: !historyArchiveApply, candidates: 0, selected: 0, archived: 0, savedBytes: 0, rows: [] };

  const revisionPages = await pruneHeavyRevisionPages({
    WikiRevision,
    WikiPage,
    pageLimit: revisionPageLimit,
    recentLimit: effectiveRecentRevisionLimit,
    dryRun,
    backupDryRun,
    beforeCompactSnapshots: backupRevisionSnapshots
  });
  const [receipts, pages] = await Promise.all([
    loadRows({ Model: NoeisReceipt, select: 'provenance' }),
    loadRows({ Model: WikiPage, select: 'freshness.acceptedThrough publicProof.acceptedClocks publicProof.acceptanceSnapshot' })
  ]);
  const durableIds = new Set();
  receipts.forEach(receipt => collectObjectIds(receipt.provenance, durableIds));
  pages.forEach(page => {
    collectObjectIds(page.freshness?.acceptedThrough, durableIds);
    collectObjectIds(page.publicProof?.acceptedClocks, durableIds);
    collectObjectIds(page.publicProof?.acceptanceSnapshot, durableIds);
  });

  const runCandidates = await loadRows({
    Model: WikiMaintenanceRun,
    query: { status: { $in: TERMINAL_RUN_STATUSES }, createdAt: { $lt: cutoff } },
    select: '_id sourceEventId',
    // ObjectId order is stable, creation-ordered, and index-backed. Sorting on
    // the unindexed createdAt field can exceed Atlas' in-memory sort budget.
    sort: { _id: 1 },
    limit
  });
  const runIds = runCandidates.map(cleanId).filter(Boolean);
  const revisionRunRefs = runIds.length ? await loadRows({
    Model: WikiRevision,
    query: { maintenanceRunId: { $in: runCandidates.map(row => row._id) } },
    select: 'maintenanceRunId'
  }) : [];
  const runPlan = buildOperationalRetentionPlan({
    candidates: runCandidates,
    referencedIds: [...durableIds, ...referencedFieldIds(revisionRunRefs, 'maintenanceRunId')]
  });
  let runBackup = null;
  if (runPlan.deleteIds.length && (!dryRun || backupDryRun)) {
    if (typeof backupOperationalRows !== 'function') {
      throw new Error('Verified backup required before Wiki maintenance-run deletion.');
    }
    runBackup = assertVerifiedBackup(await backupOperationalRows({
      kind: 'wiki-maintenance-runs',
      Model: WikiMaintenanceRun,
      ids: runPlan.deleteIds,
      cutoff
    }), runPlan.deleteIds.length);
  }
  if (!dryRun && runPlan.deleteIds.length && WikiMaintenanceRun?.deleteMany) {
    await everyReader(WikiMaintenanceRun.deleteMany({ _id: { $in: runPlan.deleteIds } }));
  }

  const eventCandidates = await loadRows({
    Model: WikiSourceEvent,
    query: { status: { $in: TERMINAL_EVENT_STATUSES }, createdAt: { $lt: cutoff } },
    select: '_id',
    sort: { _id: 1 },
    limit
  });
  const eventIds = eventCandidates.map(row => row._id);
  const [revisionEventRefs, runEventRefs] = eventIds.length ? await Promise.all([
    loadRows({
      Model: WikiRevision,
      query: { sourceEventId: { $in: eventIds } },
      select: 'sourceEventId'
    }),
    loadRows({
      Model: WikiMaintenanceRun,
      query: {
        sourceEventId: { $in: eventIds },
        ...(runPlan.deleteIds.length ? { _id: { $nin: runPlan.deleteIds } } : {})
      },
      select: 'sourceEventId'
    })
  ]) : [[], []];
  const eventPlan = buildOperationalRetentionPlan({
    candidates: eventCandidates,
    referencedIds: [
      ...durableIds,
      ...referencedFieldIds(revisionEventRefs, 'sourceEventId'),
      ...referencedFieldIds(runEventRefs, 'sourceEventId')
    ]
  });
  let eventBackup = null;
  if (eventPlan.deleteIds.length && (!dryRun || backupDryRun)) {
    if (typeof backupOperationalRows !== 'function') {
      throw new Error('Verified backup required before Wiki source-event deletion.');
    }
    eventBackup = assertVerifiedBackup(await backupOperationalRows({
      kind: 'wiki-source-events',
      Model: WikiSourceEvent,
      ids: eventPlan.deleteIds,
      cutoff
    }), eventPlan.deleteIds.length);
  }
  if (!dryRun && eventPlan.deleteIds.length && WikiSourceEvent?.deleteMany) {
    await everyReader(WikiSourceEvent.deleteMany({ _id: { $in: eventPlan.deleteIds } }));
  }

  const after = dryRun && !historyArchive.archived ? before : await readStorageMetrics(database);
  return {
    dryRun,
    backupDryRun,
    underPressure,
    effectiveRetentionDays,
    effectiveRecentRevisionLimit,
    cutoff,
    historyArchive,
    revisionPages,
    maintenanceRuns: {
      candidates: runCandidates.length,
      protected: runPlan.protectedIds.length,
      deleted: dryRun ? 0 : runPlan.deleteIds.length,
      deletable: runPlan.deleteIds.length,
      backup: runBackup
    },
    sourceEvents: {
      candidates: eventCandidates.length,
      protected: eventPlan.protectedIds.length,
      deleted: dryRun ? 0 : eventPlan.deleteIds.length,
      deletable: eventPlan.deleteIds.length,
      backup: eventBackup
    },
    storage: { before, after }
  };
};

module.exports = {
  DEFAULT_HIGH_WATER_BYTES,
  DEFAULT_RECENT_REVISION_LIMIT,
  DEFAULT_RETENTION_DAYS,
  PRESSURE_RECENT_REVISION_LIMIT,
  PRESSURE_RETENTION_DAYS,
  buildOperationalRetentionPlan,
  collectObjectIds,
  pruneHeavyRevisionPages,
  readStorageMetrics,
  revisionKeepLimit,
  runWikiStorageGovernor
};
