const { canonicalSourceUrl, TRACKING_PARAM } = require('./librarySource');
const { publicHttpUrl, publicEditionItemId, publicEditionSnapshot, correctionOf } = require('./editionShape');
const { librarySearchArticleMatch } = require('../utils/articleVisibility');
const { SOURCES, sourceOffer, visible } = require('./museumShape');
const { publicWiki } = require('./wikiProtectedArtifactService');

const DAILY_LIMIT = 10;
const sourceUrl = value => {
  if (typeof value !== 'string' || value.length > 4096) return '';
  const raw = publicHttpUrl(value);
  if (!raw) return '';
  const url = new URL(raw);
  if (url.username || url.password || !url.hostname.includes('.') ||
      /(^\[|^\d+\.|\.(local|localhost|internal|lan)\.?$)/i.test(url.hostname)) return '';
  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING_PARAM.test(key)) url.searchParams.delete(key);
    else if (/token|password|secret|signature|credential|session|^o?auth$|^(api[_-]?)?key$|^sig$/i.test(key)) return '';
  }
  return url.href;
};

// Save an independent source, or a live link that respects withdrawal and
// moderation. A writer may cite one HTTPS address on its own final line.
function librarySource({ id, kind, title, sourceTitle, author, url, why, topic }) {
  const last = kind === 'writing' ? why.slice(why.lastIndexOf('\n') + 1) : '';
  const original = sourceUrl(url || (/^https:\/\/\S+$/.test(last) ? last : ''));
  if (original) {
    return {
      url: original, title: sourceTitle || title || new URL(original).hostname, author: author || '',
      importMeta: { provider: 'forum', sourceType: 'article', sourceUrl: original }
    };
  }
  const sourcePath = '/forum/' + id;
  const sourceUrlForThread = new URL(sourcePath, process.env.NOEIS_APP_URL || process.env.FRONTEND_URL || 'https://www.noeis.io').href;
  return {
    url: sourceUrlForThread, title: title || 'Forum · ' + topic,
    importMeta: { provider: 'forum', sourceType: 'discussion', sourcePath, sourceUrl: sourceUrlForThread }
  };
}

const articleScope = (userId, extra) => librarySearchArticleMatch(userId, {
  ...extra, pencil: null, mergedInto: null, hiddenFromHome: { $ne: true }
});
const articleFields = 'title author siteName url';
const findingFields = 'items.itemId items.title items.url items.finding items.boundary';

// Keep positions in the owner's issue, including gaps left by unavailable
// items. Never load the other reading layers or project the issue itself.
function findingChoices(edition) {
  const items = publicEditionSnapshot({ items: edition?.items || [] }).items;
  return items.map(({ itemId, title, url, finding, boundary }) => {
    const original = sourceUrl(url);
    if (!itemId || !original || !title || !finding || !boundary) return null;
    const shown = { title, url: original, passage: finding, boundary };
    return { shown, record: { ...shown, editionId: edition._id, itemId } };
  });
}

async function sourceChoices(models, userId, kind, sourceId, q) {
  const scope = sourceId ? { _id: sourceId } : {};
  const article = kind === 'article';
  const fields = article ? ['title', 'author', 'siteName'] : ['items.title', 'items.finding'];
  if (q) {
    const literal = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    scope.$or = fields.map(key => ({ [key]: literal }));
  }
  const records = article
    ? await models.Article.find(articleScope(userId, scope)).select(articleFields).sort({ createdAt: -1, _id: -1 }).limit(60).lean()
    : await models.Edition.find({ userId, ...scope }).select(findingFields).sort({ windowEnd: -1, createdAt: -1, _id: 1 }).limit(40).lean();
  const sources = [];
  for (const row of records) {
    const sourceId = String(row._id);
    if (article) {
      const url = sourceUrl(row.url);
      if (url) sources.push({ sourceId, selection: 0, title: row.title, author: row.author || row.siteName || '', url });
    } else {
      findingChoices(row).forEach((choice, selection) => {
        if (!choice) return;
        const { title, passage } = choice.shown;
        if (q && ![title, passage].some(field => field.toLowerCase().includes(q.toLowerCase()))) return;
        sources.push({ sourceId, selection, itemId: row.items[selection].itemId, ...choice.shown });
      });
    }
    if (sources.length >= 40) break;
  }
  return sourceId ? sources : sources.slice(0, 40);
}

// Use the page identity until the first unshare. Legacy Forum posts
// without an explicit grant must never become visible on a later share.
const wikiGrantOf = page => page.forumGrant || page._id;

const finding = (share, item) => {
  if (!item?.finding) return null;
  return {
    title: share.snapshot.headline || share.snapshot.title,
    passage: item.finding, boundary: item.boundary, author: item.sourceLabel || '',
    sourceTitle: item.title, url: sourceUrl(item.url), path: '/share/editions/' + share.slug,
    ...correctionOf(share)
  };
};

// Only the owner's approved source fields reach the chooser. The browser
// selects a position, never sends us the excerpt to publish.
async function selections(models, userId, kind, sourceId) {
  if (kind === 'finding') {
    return findingChoices(await models.Edition.findOne({ userId, _id: sourceId }).select(findingFields).lean());
  }
  if (kind === 'edition') {
    const share = await models.SharedEdition.findOne({ userId, editionId: sourceId }).lean();
    if (!share?.snapshot) return [];
    return publicEditionSnapshot(share.snapshot).items.map(item => ({
      record: { editionSlug: share.slug, itemId: item.itemId }, shown: finding(share, item)
    })).filter(choice => choice.shown);
  }
  if (!['article', 'note', 'wiki'].includes(kind)) return [];
  const scope = { _id: sourceId, pencil: null };
  const query = kind === 'article' ? articleScope(userId, scope)
    : kind === 'wiki' ? { _id: sourceId, userId, ...publicWiki }
      : { ...scope, userId, 'blocks.pencil': { $ne: true } };
  const fields = kind === 'article' ? articleFields + ' highlights.text highlights.pencil'
    : kind === 'wiki' ? 'title +forumGrant' : SOURCES.note.fields;
  const record = await models[SOURCES[kind].model].findOne(query).select(fields).lean();
  if (!record) return [];
  if (kind === 'wiki') {
    return [{ record: { title: record.title, wikiGrant: wikiGrantOf(record) }, shown: { title: record.title, path: '/share/wiki/' + record._id } }];
  }
  if (kind === 'article') record.highlights = (record.highlights || []).filter(mark => !mark.pencil);
  const { title, author, url, passages } = sourceOffer(kind, record);
  const original = sourceUrl(url);
  if (kind === 'article' && !original) return [];
  const options = passages.map(p => p.text);
  if (kind === 'article') options.unshift('');
  return options.map(passage => {
    const shown = { title, author, url: original, passage };
    return { record: shown, shown };
  });
}

// Every surface, including a save and a direct address, resolves the same
// revocable sources. No cached HTML, snippet index or copy of a shared issue.
async function resolvePosts(models, rows, excluded = new Set(), withQuotes = true) {
  rows = rows.filter(row => !excluded.has(String(row.userId)));
  const slugs = rows.map(p => p.editionSlug).filter(Boolean);
  const ids = rows.filter(p => p.kind === 'wiki').map(p => p.sourceId);
  const handles = rows.map(p => p.museum).filter(Boolean);
  const quoted = withQuotes ? rows.filter(p => p.kind === 'quote').map(p => p.sourceId) : [];
  const [issues, pages, walls, originals] = await Promise.all([
    slugs.length ? models.SharedEdition.find({ slug: { $in: slugs } }).lean() : [],
    ids.length ? models.WikiPage.find({ ...publicWiki, _id: { $in: ids } }).select('userId +forumGrant').lean() : [],
    handles.length ? models.Museum.find({ handle: { $in: handles }, open: true }).select('userId handle open pieces.pencil pieces.accession').lean() : [],
    quoted.length ? models.ForumPost.find({ published: true, _id: { $in: quoted } }).select('-replies -voters').lean() : []
  ]);
  // Resolve one level only, without caching text in the quoting post.
  const quotes = new Map(originals.length
    ? (await resolvePosts(models, originals, excluded, false)).map(({ shown }) => [shown.id, shown])
    : []);
  const byOwner = (list, key) => new Map(list.map(item => [item.userId + '/' + item[key], item]));
  const editions = byOwner(issues, 'slug');
  const wiki = byOwner(pages, '_id');
  const museums = byOwner(walls.filter(visible), 'handle');
  return rows.flatMap(post => {
    const { userId, kind, title, author, url, passage, byline, topic, why, museum, createdAt, pick } = post;
    let source = { title, author, url, passage };
    if (kind === 'edition') {
      const share = editions.get(userId + '/' + post.editionSlug);
      const itemId = publicEditionItemId(post.itemId);
      const item = publicEditionSnapshot(share?.snapshot)?.items?.find(row => row.itemId === itemId);
      source = finding(share, item);
      if (!source) return [];
    }
    if (kind === 'wiki') {
      const page = wiki.get(userId + '/' + post.sourceId);
      if (!page || String(wikiGrantOf(page)) !== String(post.wikiGrant)) return [];
      source.path = '/share/wiki/' + page._id;
    }
    const shown = {
      id: String(post._id), kind, byline, topic, why, createdAt, ...source,
      ...(kind === 'finding' ? { boundary: post.boundary, correction: post.correction } : {}),
      ...(kind === 'quote' && withQuotes ? { quote: quotes.get(String(post.sourceId)) || null } : {}),
      museum: museums.has(userId + '/' + museum) ? museum : '',
      reason: pick?.reason, counterclaim: pick?.counterclaim
    };
    return [{ post, shown }];
  });
}

// The editor supplies the priority and reason. Prefer fresh voices and
// domains, then fill spare places in the same order. No engagement score.
function dailySelection(candidates) {
  const chosen = [], repeats = [], sources = new Set(), voices = new Set(), domains = new Set();
  for (const entry of candidates) {
    const { post, shown } = entry;
    const key = canonicalSourceUrl(shown.url) || shown.path || shown.id;
    const domain = key.split('/')[0];
    const person = String(post.userId);
    const claim = key + (shown.counterclaim ? ':counter' : ':original');
    if (sources.has(claim)) continue;
    sources.add(claim);
    if (!shown.counterclaim && (voices.has(person) || (domain && domains.has(domain)))) {
      repeats.push(entry);
      continue;
    }
    voices.add(person);
    domains.add(domain);
    chosen.push(entry);
    if (chosen.length === DAILY_LIMIT) break;
  }
  return chosen.concat(repeats).slice(0, DAILY_LIMIT);
}

module.exports = { dailySelection, librarySource, resolvePosts, selections, sourceChoices, sourceUrl };
