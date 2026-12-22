const { connect, apiFor } = require('./handoffWorker');
const { windowFor } = require('./editionShape');
const { stripHtmlToLines } = require('./import/evernoteTransform');
const { everyReader } = require('../models/tenant');

// File a finished week's agent reading through Editions, without inking it for the reader.
const PROFILE = 'agents_reading';
const ITEMS = 12;
const LINE_CHARS = 400;
const DAY_MS = 24 * 60 * 60 * 1000;

const lastWeek = now => windowFor('weekly', new Date(now - 7 * DAY_MS));
const day = date => date.toISOString().slice(0, 10);
const opening = html => stripHtmlToLines(html || '').join(' ').replace(/\s+/g, ' ').trim().slice(0, LINE_CHARS);

const itemFor = article => {
  const saver = article.pencil.agent;
  const passage = (article.highlights || []).find(mark => mark.pencil?.agent && String(mark.text || '').trim());
  const highlighter = passage?.pencil.agent;
  const credit = highlighter === saver
    ? `${saver} saved this and highlighted the passage for you.`
    : `${saver} saved this for you.${highlighter ? ` ${highlighter} highlighted this passage.` : ''}`;

  return {
    itemId: String(article._id),
    title: article.title,
    url: article.url,
    sourceLabel: saver,
    finding: (passage ? passage.text.slice(0, LINE_CHARS) : opening(article.content)) || article.title,
    // The agent's own reason, when it gave one on saving, is the why.
    why: String(article.placementReason || '').trim().slice(0, 280),
    boundary: `${credit} You have not read it yourself yet.`
  };
};

const onTheWeb = article => /^https?:\/\//i.test(String(article.url || ''));

const fileAgentsReading = async ({ userId, models: { Article, Edition, AgentToken }, apiUrl, now = Date.now() }) => {
  const { windowStart, windowEnd } = lastWeek(now);
  if (await Edition.exists({ userId, profile: PROFILE, windowStart })) return null;
  const read = (await Article.find({
    userId,
    'pencil.agent': { $nin: ['', null] },
    'pencil.at': { $gte: windowStart, $lt: new Date(windowEnd.getTime() + DAY_MS) }
  }).sort({ 'pencil.at': -1 }).limit(ITEMS).select('_id title url content highlights pencil placementReason').lean()).filter(onTheWeb);
  if (!read.length) return null;

  const { token, secret } = await connect({ AgentToken, userId });
  try {
    return await apiFor(apiUrl, secret)('/api/editions', {
      method: 'POST',
      body: {
        profile: PROFILE,
        windowStart: day(windowStart),
        windowEnd: day(windowEnd),
        headline: `${read.length} page${read.length === 1 ? '' : 's'} your agents read`,
        items: read.map(itemFor)
      }
    });
  } finally {
    await AgentToken.deleteOne({ _id: token._id, userId: token.userId });
  }
};

// Everyone whose agents read something last week gets last week's issue, once.
const fileAgentsReadingEditions = async ({ models, apiUrl, now = Date.now() }) => {
  const { windowStart, windowEnd } = lastWeek(now);
  const readers = await everyReader(models.Article.distinct('userId', {
    'pencil.agent': { $nin: ['', null] },
    'pencil.at': { $gte: windowStart, $lt: new Date(windowEnd.getTime() + DAY_MS) }
  }));
  for (const userId of readers) {
    await fileAgentsReading({ userId, models, apiUrl, now })
      .catch(error => console.error('[agents-reading] edition failed', error.message));
  }
};

module.exports = { fileAgentsReading, fileAgentsReadingEditions, PROFILE };
