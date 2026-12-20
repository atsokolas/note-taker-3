const crypto = require('crypto');
const { CHATGPT_ACCESS_PROFILE, isChatgptRequestAllowed } = require('./chatgptAccessPolicy');
const { runtimeLabel } = require('./agentRuntime');
const { onBehalfOf } = require('../ai/modelBudget');
const { everyReader } = require('../models/tenant');

const AGENT_TOKEN_PREFIX = 'ntk_at_';
/* What each scope lets a token do. `capture` is a person's own desktop: it
   brings links, files, text and passages in, sees the nightstand, keeps
   the place they stopped reading, and inks or strikes what a source added;
   it writes nothing else. `work` opens Work and is never implied by another scope:
   it is asked for by name, on top of read or agent-write. `admin-read` likewise
   grants only site-wide admin reads and is never implied by another scope. */
const SCOPE_GRANTS = {
  read: ['read'],
  capture: ['capture'],
  'agent-write': ['read', 'capture', 'agent-write'],
  work: ['work'],
  'admin-read': ['admin-read']
};
const AGENT_TOKEN_SCOPES = Object.keys(SCOPE_GRANTS);
const AGENT_TOKEN_SCOPE_SET = new Set(AGENT_TOKEN_SCOPES);

const createAgentTokenSecret = () => (
  `${AGENT_TOKEN_PREFIX}${crypto.randomBytes(24).toString('hex')}`
);

const hashAgentTokenSecret = (value) => (
  crypto.createHash('sha256').update(String(value || '')).digest('hex')
);

const normalizeAgentTokenScopes = (input = []) => {
  const raw = Array.isArray(input) ? input : [input];
  const scopes = raw
    .map(scope => String(scope || '').trim())
    .filter(scope => AGENT_TOKEN_SCOPE_SET.has(scope));
  const unique = Array.from(new Set(scopes));
  return unique.length > 0 ? unique : ['read'];
};

const sanitizeAgentToken = (doc = {}) => {
  const object = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  return {
    _id: object?._id,
    id: object?._id,
    userId: object?.userId,
    label: object?.label || '',
    runtime: object?.runtime || '',
    // Only ChatGPT's reviewed app keeps the short list; the OAuth route sets runtime from the verified client.
    accessProfile: object?.oauthFamilyId && object?.runtime === 'chatgpt' ? CHATGPT_ACCESS_PROFILE : null,
    connectionSessionId: object?.connectionSessionId || '',
    scopes: normalizeAgentTokenScopes(object?.scopes || []),
    dailyQuota: object?.dailyQuota ?? null,
    callsToday: Number(object?.callsToday || 0),
    quotaWindowStartedAt: object?.quotaWindowStartedAt || null,
    expiresAt: object?.expiresAt || null,
    lastUsedAt: object?.lastUsedAt || null,
    revokedAt: object?.revokedAt || null,
    status: object?.status || 'active',
    secretPrefix: object?.secretPrefix || '',
    createdAt: object?.createdAt || null,
    updatedAt: object?.updatedAt || null
  };
};

const getBearerToken = (req = {}) => {
  const header = req.headers?.authorization || req.headers?.Authorization || '';
  const match = String(header).match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
};

const getUtcDayStart = (date = new Date()) => (
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
);

const getSecondsUntilNextUtcDay = (date = new Date()) => {
  const next = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1));
  return Math.max(1, Math.ceil((next.getTime() - date.getTime()) / 1000));
};

const requiredScopeForRequest = (req = {}) => {
  const method = String(req.method || 'GET').toUpperCase();
  return ['GET', 'HEAD', 'OPTIONS'].includes(method) ? 'read' : 'agent-write';
};

const hasRequiredScope = (token = {}, scope = 'read') => {
  return normalizeAgentTokenScopes(token.scopes || []).some(held => SCOPE_GRANTS[held].includes(scope));
};

/* What an agent writes is in pencil until the reader inks it: the
   connection that wrote it, and when. The reader, and their own desktop
   bringing things in with `capture` alone, write in ink (null). */
const pencilOf = (req = {}) => {
  const token = req.agentToken;
  if (!token || !hasRequiredScope(token, 'agent-write')) return null;
  return { agent: token.label || runtimeLabel(token.runtime), tokenId: token.id, at: new Date() };
};

/* An agent writes the paper; only its reader takes from it or throws it out. */
const requireHumanReader = (req, res, next) => {
  if (req.agentToken || req.authInfo?.tokenSource === 'agent-token') {
    return res.status(403).json({ error: 'Only you can do that, not an agent.' });
  }
  return next();
};

/* Your own desktop is a token approved for `capture` that cannot write as an
   agent: it writes in ink, as you do. It may see the Library's lists (the
   nightstand), keep your place in a piece, and ink or strike what a source
   added. */
const isOwnDesktop = (token) => Boolean(token)
  && normalizeAgentTokenScopes(token.scopes || []).includes('capture')
  && !hasRequiredScope(token, 'agent-write');
const requireHumanOrDesktop = (req, res, next) => (
  isOwnDesktop(req.agentToken) ? next() : requireHumanReader(req, res, next)
);

const buildAuthenticateAgentToken = ({
  AgentToken,
  isAccountActive,
  now = () => new Date(),
  requiredScope: configuredScope = null,
  consume = true,
  OAuthGrant = null,
  oauthResource = null,
  resourceMetadataUrl = null,
  // What an OAuth client should ask for on a 401. MCP clients ask for exactly
  // this, and the reader can still allow reading only on the consent page.
  challengeScope = configuredScope || 'read'
}) => {
  if (!AgentToken) {
    throw new Error('AgentToken model is required.');
  }
  if (typeof isAccountActive !== 'function') throw new Error('Account access check is required.');

  return async function authenticateAgentToken(req, res, next) {
    try {
      if (resourceMetadataUrl) {
        res.set('WWW-Authenticate', `Bearer resource_metadata="${resourceMetadataUrl}", scope="${challengeScope}"`);
      }
      const rawSecret = getBearerToken(req);
      if (!rawSecret || !rawSecret.startsWith(AGENT_TOKEN_PREFIX)) {
        return res.status(401).json({ error: 'Agent token required.' });
      }

      const hashedSecret = hashAgentTokenSecret(rawSecret);
      const token = await everyReader(AgentToken.findOne({ hashedSecret }));
      const current = now();
      if (!token || token.status === 'revoked' || token.revokedAt) {
        return res.status(401).json({ error: 'Agent token is invalid or revoked.' });
      }
      if (token.expiresAt && new Date(token.expiresAt).getTime() <= current.getTime()) {
        return res.status(401).json({ error: 'Agent token has expired.' });
      }
      let accountActive;
      try { accountActive = await isAccountActive(String(token.userId || '')); }
      catch (_error) { return res.status(503).json({ error: 'AUTH_UNAVAILABLE' }); }
      if (!accountActive) {
        return res.status(401).json({ error: 'Agent token is invalid or revoked.' });
      }

      let oauthGrant = null;
      if (token.oauthFamilyId) {
        // OAuth access is also checked on inner REST calls: never treat it as a legacy token.
        const grant = OAuthGrant && await OAuthGrant.findOne({
          familyId: token.oauthFamilyId, userId: token.userId, clientId: token.oauthClientId,
          resource: token.oauthResource, revokedAt: null, expiresAt: { $gt: current }
        });
        oauthGrant = grant;
        if (!grant || !oauthResource || token.oauthResource !== oauthResource) {
          return res.status(401).json({ error: 'OAuth access token audience or grant is invalid.' });
        }
      }

      if (sanitizeAgentToken(token).accessProfile === CHATGPT_ACCESS_PROFILE && !isChatgptRequestAllowed(req)) {
        return res.status(403).json({ error: 'This connected app cannot perform this action. Wiki changes require review; use NOEIS to accept or publish them.', code: 'CHATGPT_ACTION_NOT_ALLOWED' });
      }

      const requiredScope = configuredScope || requiredScopeForRequest(req);
      if (!hasRequiredScope(token, requiredScope) || (oauthGrant && !hasRequiredScope(oauthGrant, requiredScope))) {
        return res.status(403).json({ error: `Agent token requires ${requiredScope} scope.` });
      }

      if (consume) {
        const dayStart = getUtcDayStart(current);
        // A new day starts the count again; only the first request of the day can reset it.
        await AgentToken.updateOne(
          { _id: token._id, userId: token.userId, $or: [{ quotaWindowStartedAt: null }, { quotaWindowStartedAt: { $lt: dayStart } }] },
          { $set: { callsToday: 0, quotaWindowStartedAt: dayStart } }
        );
        // Checking and counting are one step, so parallel calls cannot all slip under the quota.
        const quota = Number(token.dailyQuota || 0);
        const counted = await AgentToken.findOneAndUpdate(
          { _id: token._id, userId: token.userId, quotaWindowStartedAt: dayStart, ...(quota > 0 ? { callsToday: { $lt: quota } } : {}) },
          { $inc: { callsToday: 1 }, $set: { lastUsedAt: current } },
          { new: true }
        );
        if (!counted) {
          res.set('Retry-After', String(getSecondsUntilNextUtcDay(current)));
          return res.status(429).json({ error: 'Agent token daily quota exceeded.' });
        }
        Object.assign(token, { callsToday: counted.callsToday, quotaWindowStartedAt: dayStart, lastUsedAt: current });
      }

      req.user = { id: String(token.userId || '') };
      req.agentToken = sanitizeAgentToken(token);
      req.authInfo = {
        ...(req.authInfo || {}),
        tokenSource: 'agent-token',
        scopes: req.agentToken.scopes
      };
      return onBehalfOf(req.user.id, next);
    } catch (error) {
      return next(error);
    }
  };
};

module.exports = {
  AGENT_TOKEN_PREFIX,
  AGENT_TOKEN_SCOPES,
  AGENT_TOKEN_SCOPE_SET,
  getBearerToken,
  createAgentTokenSecret,
  hashAgentTokenSecret,
  normalizeAgentTokenScopes,
  pencilOf,
  requireHumanReader,
  requireHumanOrDesktop,
  sanitizeAgentToken,
  buildAuthenticateAgentToken,
  requiredScopeForRequest,
  hasRequiredScope
};
