/**
 * What a reader was just told stays true until that reader writes something.
 *
 * Every write a reader makes (any request that is not a read, from any device
 * or agent) moves that reader's generation on, and everything remembered for
 * them under an older generation is forgotten. Writes made without a request
 * (workers, imports running on a timer) are caught by the clock instead: a
 * remembered answer lives a minute at most.
 *
 * One process holds all of it: the API runs as a single instance.
 */
const KEPT_MS = 60_000;
const KEPT_BYTES = 32 * 1024 * 1024;
const READS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** @type {Map<string, number>} */
const generations = new Map();
/** @type {Map<string, { userId: string, generation: number, at: number, value: any, bytes: number }>} */
const kept = new Map();
let keptBytes = 0;

/** @param {string} userId */
const generationOf = userId => generations.get(userId) || 0;

/** @param {string} key */
const forget = (key) => {
  const entry = kept.get(key);
  if (!entry) return;
  keptBytes -= entry.bytes;
  kept.delete(key);
};

/** @param {string} userId */
const wrote = (userId) => { if (userId) generations.set(userId, generationOf(userId) + 1); };

/** @param {string} key @param {string} userId */
const recall = (key, userId) => {
  const entry = kept.get(key);
  if (!entry) return undefined;
  if (entry.generation === generationOf(userId) && Date.now() - entry.at < KEPT_MS) return entry.value;
  forget(key);
  return undefined;
};

/** @param {string} key @param {string} userId @param {number} generation @param {any} value @param {number} bytes */
const keep = (key, userId, generation, value, bytes) => {
  // An answer computed while the reader was writing is already out of date.
  if (generation !== generationOf(userId) || bytes > KEPT_BYTES / 8) return;
  forget(key);
  kept.set(key, { userId, generation, at: Date.now(), value, bytes });
  keptBytes += bytes;
  for (const oldest of kept.keys()) {
    if (keptBytes <= KEPT_BYTES) break;
    forget(oldest);
  }
};

/** @type {Map<string, Promise<any>>} */
const asking = new Map();

/**
 * Reads that ask the same thing at the same moment wait on one answer; the
 * answer itself is not kept. A write by the reader starts a fresh question.
 * @template T @param {string} key @param {string} userId @param {() => Promise<T>} work @returns {Promise<T>}
 */
const together = (key, userId, work) => {
  const question = `${userId} ${generationOf(userId)} ${key}`;
  if (!asking.has(question)) asking.set(question, Promise.resolve().then(work).finally(() => asking.delete(question)));
  return /** @type {Promise<T>} */ (asking.get(question));
};

/** Every finished write moves its reader's generation on, whoever signed it: a session, an agent token or a bridge. Mounted before any route. */
/** @type {import('../types/request').Handler} */
const forgetOnWrite = (req, res, next) => {
  if (!READS.has(req.method)) res.on('finish', () => wrote(req.user?.id || req.bridgeActor?.userId || req.personalAgent?.userId || ''));
  next();
};

/**
 * A read page kept for the reader who asked for it, after authentication.
 * Only a person's own browser session is kept: agents ask with tokens whose
 * answers can differ, and are left to ask afresh.
 * @type {import('../types/request').Handler}
 */
const keepRead = (req, res, next) => {
  const userId = req.user?.id;
  if (!userId || req.method !== 'GET' || req.authInfo?.tokenSource !== 'header' || req.agentToken || req.personalAgent) return next();
  const key = `${userId} ${req.originalUrl}`;
  const page = recall(key, userId);
  if (page) return res.type(page.type).send(page.body);
  const generation = generationOf(userId);
  const send = res.send;
  res.send = function keptSend(/** @type {any} */ body) {
    if (res.statusCode === 200 && typeof body === 'string') {
      keep(key, userId, generation, { type: String(res.get('Content-Type') || 'json'), body }, body.length);
    }
    return send.call(this, body);
  };
  return next();
};

module.exports = { forgetOnWrite, keepRead, together, wrote };
