const BUILD_KIND = 'company_dossier_build';
const MAX_STAGE_RECEIPTS = 80;
const STALE_ACTIVE_BUILD_MS = 45 * 1000;
const { everyReader } = require('../models/tenant');

const plain = value => (
  value?.toObject ? value.toObject({ virtuals: false }) : { ...(value || {}) }
);

const clean = (value = '', limit = 500) => String(value || '')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, limit);

const isCompanyDossier = page => /^company-dossier:/i.test(String(page?.createdFrom?.label || ''));

const createDossierBuildRun = async ({
  WikiMaintenanceRun,
  page,
  userId,
  resume = false,
  now = new Date()
} = {}) => {
  if (!WikiMaintenanceRun || !page || !isCompanyDossier(page)) return null;
  const leaseKey = `${BUILD_KIND}:${String(page._id || '')}`;
  const priorStage = clean(page.aiState?.build?.lastCompletedStage || page.aiState?.build?.lastStage || '', 80);
  const run = new WikiMaintenanceRun({
    userId,
    pageId: page._id,
    leaseKey,
    status: 'running',
    trigger: 'manual',
    summary: resume ? 'Resuming an interrupted company dossier build.' : 'Building a company dossier.',
    startedAt: now,
    metadata: {
      kind: BUILD_KIND,
      resume,
      resumedFromStage: resume ? priorStage : '',
      lastStage: 'starting',
      lastHeartbeatAt: now,
      stages: [{
        stage: 'starting',
        summary: resume ? 'Resuming from saved SEC evidence.' : 'Company dossier build started.',
        attempt: 1,
        at: now,
        elapsedMs: 0
      }]
    }
  });
  try {
    await run.save();
    // From here every save of this run checks it is still running, so a worker
    // whose build was declared dead cannot carry on writing or mark it done.
    run.$where = { status: 'running' };
    return { run, acquired: true };
  } catch (error) {
    if (Number(error?.code) !== 11000 || !WikiMaintenanceRun.findOne) throw error;
    const existingQuery = WikiMaintenanceRun.findOne({ userId, leaseKey, status: 'running' });
    const existing = await (existingQuery?.sort
      ? existingQuery.sort({ createdAt: -1 })
      : existingQuery);
    if (!existing) throw error;
    const heartbeatAt = new Date(
      existing.metadata?.lastHeartbeatAt
      || existing.updatedAt
      || existing.startedAt
      || 0
    );
    const staleCutoff = new Date(now.getTime() - STALE_ACTIVE_BUILD_MS);
    if (Number.isFinite(heartbeatAt.getTime())
      && heartbeatAt <= staleCutoff
      && typeof WikiMaintenanceRun.updateOne === 'function') {
      const claimed = await WikiMaintenanceRun.updateOne(
        {
          _id: existing._id,
          userId,
          status: 'running',
          leaseKey,
          updatedAt: { $lte: staleCutoff }
        },
        {
          $set: {
            status: 'failed',
            summary: 'The company dossier build was interrupted and can be resumed.',
            errorMessage: 'The prior worker stopped sending heartbeats.',
            completedAt: now,
            'metadata.interrupted': true,
            'metadata.interruptedAt': now,
            'metadata.lastHeartbeatAt': now
          },
          $unset: { leaseKey: 1 }
        }
      );
      const changed = Number(claimed?.modifiedCount ?? claimed?.nModified ?? claimed?.matchedCount ?? claimed?.n ?? 0) > 0;
      if (changed) {
        return createDossierBuildRun({
          WikiMaintenanceRun,
          page,
          userId,
          resume: true,
          now: new Date(now.getTime() + 1)
        });
      }
    }
    return { run: existing, acquired: false };
  }
};

// A dossier build reads every filing with the writer model, so an account gets
// a few a week (DOSSIER_WEEKLY_BUILD_LIMIT, 0 for none). An interrupted build
// and its resume count once, and rejoining a page's running build is free.
// Asked again with the run just started, it says whether that run is one of
// the week's first few: builds started at the same moment all exist by then,
// so they cannot all fit under the cap.
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const dossierBuildAllowance = async ({ WikiMaintenanceRun = null, userId = null, pageId = null, run = null, now = new Date() } = {}) => {
  const limit = Number(process.env.DOSSIER_WEEKLY_BUILD_LIMIT ?? 3);
  if (!(limit > 0) || !WikiMaintenanceRun?.find) return { allowed: true };
  if (pageId && await WikiMaintenanceRun.exists({ userId, pageId, 'metadata.kind': BUILD_KIND, status: 'running' })) {
    return { allowed: true };
  }
  const runs = await WikiMaintenanceRun.find({
    userId,
    'metadata.kind': BUILD_KIND,
    'metadata.interrupted': { $ne: true },
    startedAt: { $gte: new Date(now.getTime() - WEEK_MS) }
  }).sort({ startedAt: 1, _id: 1 }).limit(limit).select('startedAt').lean();
  if (run ? runs.some(row => String(row._id) === String(run._id)) : runs.length < limit) return { allowed: true };
  const opensAt = new Date(new Date(runs[0].startedAt).getTime() + WEEK_MS);
  return {
    allowed: false,
    opensAt,
    error: `You have built ${limit} dossiers this week. The next one opens ${opensAt.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })}.`
  };
};

const recordDossierBuildStage = async ({
  run,
  stage = '',
  summary = '',
  attempt = 1,
  details = {},
  now = new Date()
} = {}) => {
  if (!run) return null;
  const metadata = plain(run.metadata);
  const stages = Array.isArray(metadata.stages) ? metadata.stages.slice() : [];
  const startedAt = new Date(run.startedAt || now).getTime();
  const previousAt = stages.length ? new Date(stages.at(-1)?.at || run.startedAt || now).getTime() : startedAt;
  const safeStage = clean(stage || 'working', 80);
  stages.push({
    stage: safeStage,
    summary: clean(summary || 'Build stage updated.'),
    attempt: Math.max(1, Number(attempt) || 1),
    at: now,
    elapsedMs: Math.max(0, now.getTime() - startedAt),
    durationMs: Math.max(0, now.getTime() - previousAt),
    ...details
  });
  run.metadata = {
    ...metadata,
    lastStage: safeStage,
    lastHeartbeatAt: now,
    stages: stages.slice(-MAX_STAGE_RECEIPTS)
  };
  run.markModified?.('metadata');
  await run.save();
  return run;
};

const finishDossierBuildRun = async ({
  run,
  status = 'completed',
  summary = '',
  errorMessage = '',
  now = new Date()
} = {}) => {
  if (!run) return null;
  run.status = status;
  run.summary = clean(summary || (status === 'completed' ? 'Company dossier build completed.' : 'Company dossier build stopped.'));
  run.errorMessage = clean(errorMessage);
  run.completedAt = now;
  run.leaseKey = undefined;
  const metadata = plain(run.metadata);
  run.metadata = { ...metadata, lastHeartbeatAt: now };
  run.markModified?.('metadata');
  await run.save();
  return run;
};

const touchDossierBuildRun = async ({ run, now = new Date() } = {}) => {
  if (!run || run.status !== 'running') return run || null;
  if (typeof run.updateOne === 'function') {
    await run.updateOne({ $set: { 'metadata.lastHeartbeatAt': now, updatedAt: now } });
    return run;
  }
  const metadata = plain(run.metadata);
  run.metadata = { ...metadata, lastHeartbeatAt: now };
  run.markModified?.('metadata');
  await run.save();
  return run;
};

const recoverInterruptedDossierBuilds = async ({
  WikiMaintenanceRun,
  WikiPage,
  now = new Date(),
  graceMs = 30 * 1000
} = {}) => {
  if (!WikiMaintenanceRun?.find || !WikiPage?.updateOne) return { recovered: 0 };
  const cutoff = new Date(now.getTime() - Math.max(0, Number(graceMs) || 0));
  const query = everyReader(WikiMaintenanceRun.find({
    status: 'running',
    trigger: 'manual',
    'metadata.kind': BUILD_KIND,
    updatedAt: { $lte: cutoff }
  }));
  const runs = await (query.lean?.() || query);
  let recovered = 0;
  for (const raw of (Array.isArray(runs) ? runs : [])) {
    const claimed = await WikiMaintenanceRun.updateOne(
      { _id: raw._id, userId: raw.userId, status: 'running' },
      {
        $set: {
          status: 'failed',
          summary: 'The company dossier build was interrupted and can be resumed.',
          errorMessage: 'The server restarted before the build completed.',
          completedAt: now,
          'metadata.interrupted': true,
          'metadata.interruptedAt': now,
          'metadata.lastHeartbeatAt': now
        },
        $unset: { leaseKey: 1 }
      }
    );
    if (claimed && Number(claimed.matchedCount ?? claimed.n ?? 1) === 0) continue;
    await WikiPage.updateOne(
      { _id: raw.pageId, userId: raw.userId, 'aiState.draftStatus': 'maintaining' },
      {
        $set: {
          'aiState.draftStatus': 'error',
          'aiState.errorCode': 'WIKI_BUILD_INTERRUPTED',
          'aiState.lastError': 'The build was interrupted partway. Resume it to continue from saved SEC evidence.',
          'aiState.build': {
            resumable: true,
            interruptedAt: now,
            lastStage: raw.metadata?.lastStage || '',
            runId: String(raw._id || '')
          }
        }
      }
    );
    recovered += 1;
  }
  return { recovered };
};

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

const waitForDossierBuildRun = async ({
  WikiMaintenanceRun,
  runId,
  userId = null,
  timeoutMs = 4 * 60 * 1000,
  pollMs = 2500,
  onPoll = null
} = {}) => {
  if (!WikiMaintenanceRun?.findOne || !runId) return null;
  const deadline = Date.now() + Math.max(1000, Number(timeoutMs) || 0);
  while (Date.now() < deadline) {
    const query = WikiMaintenanceRun.findOne({ _id: runId, userId });
    const current = await (query?.lean ? query.lean() : query);
    if (!current || current.status !== 'running') return current || null;
    await onPoll?.(current);
    await wait(Math.max(250, Number(pollMs) || 0));
  }
  return { _id: runId, status: 'timed_out' };
};

const isTransientDossierError = (error = {}) => {
  const status = Number(error.statusCode || error.status || error.response?.status || 0);
  if (status) return [408, 425, 429].includes(status) || status >= 500;
  const code = clean(error.code, 80).toUpperCase();
  if (['ABORT_ERR', 'ECONNABORTED', 'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT'].includes(code)) {
    return true;
  }
  return true;
};

const withTransientRetries = async ({
  operation,
  attempts = 3,
  delaysMs = [750, 2000],
  onAttempt = null,
  shouldRetry = isTransientDossierError
} = {}) => {
  let lastError;
  const total = Math.max(1, Number(attempts) || 1);
  for (let attempt = 1; attempt <= total; attempt += 1) {
    try {
      await onAttempt?.({ attempt, total });
      return await operation({ attempt, total });
    } catch (error) {
      lastError = error;
      if (attempt >= total || !shouldRetry(error)) break;
      await wait(delaysMs[Math.min(attempt - 1, delaysMs.length - 1)] || 0);
    }
  }
  throw lastError;
};

module.exports = {
  BUILD_KIND,
  STALE_ACTIVE_BUILD_MS,
  createDossierBuildRun,
  dossierBuildAllowance,
  finishDossierBuildRun,
  isTransientDossierError,
  isCompanyDossier,
  recordDossierBuildStage,
  recoverInterruptedDossierBuilds,
  touchDossierBuildRun,
  waitForDossierBuildRun,
  withTransientRetries
};
