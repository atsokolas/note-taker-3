const express = require('express');
const mongoose = require('mongoose');
const { pencilOf } = require('../services/agentTokenService');
const { askFor, formatFor, MAX_CHARS, MAX_TAKEAWAYS, sourceOf, fingerprint, readResult } = require('../services/secondReading');
const { isTextGenerationConfigured } = require('../ai/hfTextClient');
const { BUILT_IN, runtimeLabel } = require('../services/agentRuntime');
const { pencilled } = require('../services/pencilled');
const { inWork } = require('../models/knowledgeContext');

/* Handing work to an agent. The reader, stepping away, leaves one line and
   where they were; an agent takes it, works in pencil, and finishes with what
   it did, what is still open and what it would do next. An agent may hand
   work on the same way. A handoff's status is read from its dates, and what
   it wrote is the taker's pencil between taking and finishing: neither is
   stored beside it where it could drift. */

const STATUS = {
  waiting: { takenAt: null, cancelledAt: null },
  taken: { takenAt: { $ne: null }, finishedAt: null, cancelledAt: null },
  done: { finishedAt: { $ne: null } },
  cancelled: { cancelledAt: { $ne: null } }
};
const statusOf = h => (h.cancelledAt ? 'cancelled' : h.finishedAt ? 'done' : h.takenAt ? 'taken' : 'waiting');

const text = (value, max) => String(value || '').trim().slice(0, max);
const contextOf = (context = {}) => ({
  kind: text(context.kind, 40),
  id: text(context.id, 40),
  title: text(context.title, 300),
  excerpt: text(context.excerpt, 4000)
});

const shown = h => ({
  kind: 'handoff',
  ...(h.reading && { secondReading: true }),
  id: String(h._id),
  ask: h.ask,
  context: h.context,
  to: h.to,
  from: h.from?.agent || null,
  takenBy: h.takenBy?.agent || null,
  status: statusOf(h),
  did: h.did,
  open: h.open,
  next: h.next,
  createdAt: h.createdAt,
  takenAt: h.takenAt,
  finishedAt: h.finishedAt
});

// An agent sees what was handed to it or to any agent; the reader sees all.
const WORK_CONTEXTS = ['work_note', 'work_task'];
const forWhom = ({ agentToken }) => {
  if (!agentToken) return {};
  const builtIn = agentToken.runtime === BUILT_IN;
  const outsideWork = { 'context.kind': { $nin: WORK_CONTEXTS } };
  return {
    to: { $in: ['', String(agentToken.id), ...(builtIn ? [BUILT_IN] : [])] },
    ...(agentToken.scopes?.includes('work') ? {} : builtIn ? {
      $or: [outsideWork, { to: BUILT_IN, 'context.kind': 'work_task' }]
    } : outsideWork)
  };
};

/* Nothing tells an agent that work is waiting: it finds out when it asks.
   So each asking is written down, and the reader can see whether the agent
   they chose has asked since. */
const checkedIn = (AgentToken, req) => (req.agentToken?.id && AgentToken
  ? AgentToken.updateOne({ _id: req.agentToken.id, userId: req.user.id }, { $set: { checkedHandoffsAt: new Date() } }).catch(() => {})
  : null);

// What is waiting for whoever is asking, oldest first: the brief opens with it.
const waitingFor = async ({ Handoff, AgentToken, req }) => {
  checkedIn(AgentToken, req);
  return (await Handoff.find({ userId: req.user.id, ...STATUS.waiting, ...forWhom(req) }).select('-reading.source').sort({ createdAt: 1 }).limit(10).lean()).map(shown);
};

// For the reader: whether the one connection a handoff waits for has asked since.
const withRecipients = async ({ AgentToken, userId, rows }) => {
  const ids = [...new Set(rows.filter(h => statusOf(h) === 'waiting' && mongoose.isValidObjectId(h.to)).map(h => h.to))];
  if (!ids.length || !AgentToken) return rows.map(shown);
  const tokens = new Map((await AgentToken.find({ _id: { $in: ids }, userId }).select('label status revokedAt checkedHandoffsAt lastUsedAt').lean())
    .map(t => [String(t._id), t]));
  return rows.map(h => {
    const t = statusOf(h) === 'waiting' && tokens.get(String(h.to));
    return { ...shown(h), ...(t && { waitingOn: {
      label: t.label, checkedAt: t.checkedHandoffsAt, usedAt: t.lastUsedAt, gone: t.status !== 'active' || Boolean(t.revokedAt)
    } }) };
  });
};

const handle = fn => (req, res, next) => fn(req, res).catch(next);

const buildHandoffRouter = ({
  authenticateToken, humanOnly, Handoff, AgentToken, Article, NotebookEntry, Museum = null,
  canRead = isTextGenerationConfigured, onHandedToNoeis = () => {}, onFinished = () => {}
}) => {
  const router = express.Router();
  const valid = id => mongoose.isValidObjectId(id);

  const readingView = h => {
    const { source, ...reading } = h.reading;
    return { ...shown(h), reading };
  };

  const readers = async (userId, to) => {
    const tokens = to === BUILT_IN ? [] : await AgentToken.find({
      ...(to ? { _id: to } : {}),
      userId, status: 'active', revokedAt: null, scopes: 'agent-write', runtime: { $ne: BUILT_IN },
      $nor: [{ runtime: 'chatgpt', oauthFamilyId: { $gt: '' } }],
      $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
      // One that has never called Noeis has nothing listening on the other end.
      lastUsedAt: { $ne: null }
    }).select('label lastUsedAt checkedHandoffsAt scopes').sort({ checkedHandoffsAt: -1, lastUsedAt: -1, _id: -1 }).lean();
    const choices = tokens.map(({ _id, label, lastUsedAt, checkedHandoffsAt, scopes }) => ({
      id: String(_id), label, lastUsedAt, checkedAt: checkedHandoffsAt, work: scopes.includes('work')
    }));
    if ((!to || to === BUILT_IN) && canRead()) choices.unshift({ id: BUILT_IN, label: runtimeLabel(BUILT_IN) });
    return choices;
  };

  router.get('/api/handoffs/readers', authenticateToken, humanOnly, handle(async (req, res) => {
    res.json({ ask: askFor(false), detailedAsk: askFor(true), readers: await readers(req.user.id) });
  }));

  // A second reading belongs to this one piece. Only its owner may invite a reader
  // or keep its notes. Older readings stay reachable when the reader asks again.
  router.post('/api/articles/:id/readings', authenticateToken, humanOnly, handle(async (req, res) => {
    const userId = req.user.id;
    const id = req.params.id;
    const to = String(req.body?.to || '');
    if (!valid(id)) return res.sendStatus(404);
    const { detailed = false } = req.body || {};
    if (typeof detailed !== 'boolean') return res.status(400).json({ error: 'Choose a short or detailed summary.' });
    const [reader] = to === BUILT_IN || valid(to) ? await readers(userId, to) : [];
    if (!reader) return res.status(400).json({ error: 'Choose an active connection with write access.' });
    const article = await Article.findOne({ _id: id, userId }).select('title content readingHandoff').lean();
    if (!article) return res.sendStatus(404);
    const source = sourceOf(article);
    if (!source || source.length > MAX_CHARS) return res.status(422).json({ error: source
      ? 'This article is too long for a complete second reading.' : 'This article has no saved text to read.' });
    const previous = article.readingHandoff || null;
    if (previous && await Handoff.exists({ _id: previous, userId, finishedAt: null, cancelledAt: null })) {
      // A request nobody has taken may be handed to someone else; only once the new reader is known good.
      const replaced = req.body?.replace === true && await Handoff.updateOne({ _id: previous, userId, ...STATUS.waiting }, { $set: { cancelledAt: new Date() } });
      if (!replaced?.modifiedCount) return res.status(409).json({ error: 'An agent already has this article. Reload to see its progress.' });
    }
    const h = await Handoff.create({ userId, ask: askFor(detailed), to, context: { kind: 'article', id, title: article.title },
      reading: { detailed, source: fingerprint(source), previous, recipient: reader.label } });
    // Only the request that wins this comparison can supply the article to a worker.
    const linked = await Article.updateOne({ _id: id, userId, readingHandoff: previous },
      { $set: { readingHandoff: h._id } }, { timestamps: false });
    if (!linked.matchedCount) {
      await Handoff.deleteOne({ _id: h._id, userId });
      return res.status(409).json({ error: 'This reading changed. Reload the article.' });
    }
    if (to === BUILT_IN) onHandedToNoeis(h);
    return res.status(201).json(readingView(h.toObject()));
  }));

  router.post('/api/handoffs/:id/review', authenticateToken, humanOnly, handle(async (req, res) => {
    const { decision, index, kept } = req.body || {};
    const query = { _id: req.params.id, userId: req.user.id, 'reading.summary': { $exists: true } };
    if (!valid(query._id)) return res.sendStatus(404);
    let changes;
    if (Number.isInteger(index) && index >= 0 && index < MAX_TAKEAWAYS && typeof kept === 'boolean') {
      const item = 'reading.takeaways.' + index;
      query[item] = { $exists: true };
      changes = { [item + '.kept']: kept };
    } else if (['ink', 'strike', null].includes(decision)) {
      changes = { 'reading.decision': decision };
    } else return res.status(400).json({ error: 'Choose a takeaway or a reading to review.' });
    const h = await Handoff.findOneAndUpdate(query, { $set: changes }, { new: true }).lean();
    if (!h) return res.sendStatus(404);
    return res.json(readingView(h));
  }));

  // What a handoff wrote: its taker's pencil between taking and finishing.
  const wroteDuring = ({ userId, takenBy, takenAt, finishedAt }) => (takenBy
    ? pencilled({ Article, NotebookEntry, Museum, userId, tokenId: takenBy.tokenId, during: { $gte: takenAt, $lte: finishedAt || new Date() } })
    : []);

  router.post('/api/handoffs', authenticateToken, async (req, res) => {
    const ask = text(req.body?.ask, 2000);
    if (!ask) return res.status(400).json({ error: 'Say what the agent should do.' });
    const to = String(req.body?.to || '');
    if (to && to !== BUILT_IN && !valid(to)) return res.status(400).json({ error: 'Hand it to Noeis, one of your connections, or any agent.' });
    try {
      const context = contextOf(req.body?.context);
      if (WORK_CONTEXTS.includes(context.kind) && req.agentToken && !req.agentToken.scopes?.includes('work')) {
        return res.status(403).json({ error: 'This connection has no Work access.' });
      }
      if (context.kind === 'work_task') {
        const task = valid(context.id) ? await inWork(NotebookEntry.findOne({
          _id: context.id, userId: req.user.id, trashedAt: null, erasedAt: null, 'workItem.kind': { $in: ['task', 'question'] }
        })).lean() : null;
        if (!task) return res.status(404).json({ error: 'That Work task is unavailable.' });
        const origin = task.workItem.origin || {};
        if (text(task.title, 300) !== context.title || text(origin.quote, 4000) !== context.excerpt) {
          return res.status(409).json({ error: 'That task changed. Reopen it and review the current handoff.' });
        }
        const note = origin.noteId || task.workItem.noteId;
        if (note) context.href = `/work?${new URLSearchParams({ note: String(note), ...(origin.blockId ? { block: origin.blockId } : {}), ...(origin.day ? { entry: origin.day } : {}) })}`;
      }
      const handoff = await Handoff.create({ userId: req.user.id, ask, context, to, from: pencilOf(req) });
      if (to === BUILT_IN) onHandedToNoeis(handoff);
      return res.status(201).json(shown(handoff));
    } catch (error) {
      console.error('[handoffs] create failed', error.message);
      return res.status(500).json({ error: 'That could not be handed off.' });
    }
  });

  router.get('/api/handoffs', authenticateToken, async (req, res) => {
    const status = String(req.query.status || '');
    if (status && !STATUS[status]) return res.status(400).json({ error: `status is one of ${Object.keys(STATUS).join(', ')}.` });
    try {
      checkedIn(AgentToken, req);
      const rows = await Handoff.find({ userId: req.user.id, ...(STATUS[status] || {}), ...forWhom(req) }).select(status === 'waiting' ? '-reading.source' : '-reading').sort({ createdAt: -1 }).limit(50).lean();
      return res.json({ handoffs: req.agentToken ? rows.map(shown) : await withRecipients({ AgentToken, userId: req.user.id, rows }) });
    } catch (error) {
      console.error('[handoffs] list failed', error.message);
      return res.status(500).json({ error: 'Your handoffs could not be listed.' });
    }
  });

  router.get('/api/handoffs/:id', authenticateToken, async (req, res) => {
    if (!valid(req.params.id)) return res.status(404).json({ error: 'No handoff of yours has that id.' });
    try {
      const handoff = await Handoff.findOne({ _id: req.params.id, userId: req.user.id, ...forWhom(req) }).lean();
      if (!handoff) return res.status(404).json({ error: 'No handoff of yours has that id.' });
      const [seen] = req.agentToken ? [shown(handoff)] : await withRecipients({ AgentToken, userId: req.user.id, rows: [handoff] });
      if (handoff.reading) return res.json(req.agentToken ? { ...seen, wrote: [] } : { ...readingView(handoff), ...seen, wrote: [] });
      return res.json({ ...seen, wrote: await wroteDuring({ userId: req.user.id, ...handoff }) });
    } catch (error) {
      console.error('[handoffs] read failed', error.message);
      return res.status(500).json({ error: 'That handoff could not be read.' });
    }
  });

  // Taking is one atomic step, so two agents never take the same handoff.
  router.post('/api/handoffs/:id/take', authenticateToken, handle(async (req, res) => {
    const me = pencilOf(req);
    if (!me) return res.status(403).json({ error: 'An agent connection with write access takes a handoff.' });
    if (!valid(req.params.id)) return res.status(404).json({ error: 'No handoff of yours has that id.' });
    const handoff = await Handoff.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id, ...STATUS.waiting, ...forWhom(req) },
      { $set: { takenBy: me, takenAt: me.at } },
      { new: true }
    ).lean();
    if (!handoff) return res.status(409).json({ error: 'That handoff is not waiting for you.' });
    if (handoff.reading) {
      const source = await currentSource(handoff);
      return res.json({ ...shown(handoff), source, ask: source
        ? formatFor(handoff.reading.detailed) + ' If source is absent, read the supplied article ID. Pass that JSON string as did to finish_handoff. Do not write a separate note.'
        : 'The source changed. Call finish_handoff with did set to unavailable.' });
    }
    return res.json(shown(handoff));
  }));

  async function currentSource(h) {
    const article = await Article.findOne({ _id: h.context.id, userId: h.userId, readingHandoff: h._id }).select('content').lean();
    const body = article && sourceOf(article);
    return body && fingerprint(body) === h.reading.source ? body : null;
  }

  router.post('/api/handoffs/:id/finish', authenticateToken, handle(async (req, res) => {
    const me = pencilOf(req);
    if (!me) return res.status(403).json({ error: 'Only the agent that took a handoff finishes it.' });
    const did = text(req.body?.did, 4000);
    if (!did) return res.status(400).json({ error: 'Say what you did.' });
    if (!valid(req.params.id)) return res.status(404).json({ error: 'No handoff of yours has that id.' });
    const filter = { _id: req.params.id, userId: req.user.id, 'takenBy.tokenId': me.tokenId, ...STATUS.taken, ...forWhom(req) };
    const pending = await Handoff.findOne(filter).select('reading context userId').lean();
    const changes = { did, open: text(req.body?.open, 4000), next: text(req.body?.next, 4000), finishedAt: new Date() };
    if (pending?.reading) {
      const source = await currentSource(pending);
      const result = source && readResult(req.body.did, source, pending.reading.detailed);
      if (result) {
        changes['reading.summary'] = result.summary;
        changes['reading.takeaways'] = result.takeaways;
        changes.did = 'Left a summary and takeaways on the article.';
      } else {
        changes.did = source ? 'No verifiable reading came back. Try again.' : 'The article changed. Ask again from the updated article.';
      }
    }
    const handoff = pending && await Handoff.findOneAndUpdate(filter, { $set: changes }, { new: true }).lean();
    if (!handoff) return res.status(409).json({ error: 'You have not taken that handoff, or it is already finished.' });
    if (handoff.reading) return res.json({ ...shown(handoff), wrote: [] });
    const wrote = await wroteDuring({ userId: req.user.id, ...handoff });
    if (wrote.length) onFinished({ handoff, wrote });
    return res.json({ ...shown(handoff), wrote });
  }));

  router.post('/api/handoffs/:id/cancel', authenticateToken, humanOnly, handle(async (req, res) => {
    if (!valid(req.params.id)) return res.status(404).json({ error: 'No handoff of yours has that id.' });
    const handoff = await Handoff.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id, finishedAt: null, cancelledAt: null },
      { $set: { cancelledAt: new Date() } },
      { new: true }
    ).lean();
    if (!handoff) return res.status(409).json({ error: 'That handoff is already finished or called off.' });
    return res.json(shown(handoff));
  }));

  return router;
};

module.exports = { buildHandoffRouter, waitingFor, STATUS };
