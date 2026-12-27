const { canonicalSourceUrl, TRACKING_PARAM } = require('./librarySource');
const { publicHttpUrl, publicEditionItemId, publicEditionSnapshot, correctionOf } = require('./editionShape');
const { librarySearchArticleMatch } = require('../utils/articleVisibility');
const { SOURCES, sourceOffer, visible } = require('./museumShape');
const { publicWiki } = require('./wikiProtectedArtifactService');

const DAILY_LIMIT = 10;
const sourceUrl = value => {
  const raw = publicHttpUrl(value);
  if (!raw) return '';
  const url = new URL(raw);
  if (url.username || url.password || /(^localhost$|\.local$|^\[|^\d+\.)/i.test(url.hostname)) return '';
  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING_PARAM.test(key)) url.searchParams.delete(key);
    else if (/token|password|secret|signature|credential|^key$/i.test(key)) return '';
  }
  return url.href;
};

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
  if (kind === 'edition') {
    const share = await models.SharedEdition.findOne({ userId, editionId: sourceId }).lean();
    if (!share?.snapshot) return [];
    return publicEditionSnapshot(share.snapshot).items.map(item => ({
      record: { editionSlug: share.slug, itemId: item.itemId }, shown: finding(share, item)
    })).filter(choice => choice.shown);
  }
  if (!['article', 'note', 'wiki'].includes(kind)) return [];
  const scope = { _id: sourceId, pencil: null };
  const query = kind === 'article' ? librarySearchArticleMatch(userId, scope)
    : kind === 'wiki' ? { _id: sourceId, userId, ...publicWiki }
      : { ...scope, userId, 'blocks.pencil': { $ne: true } };
  const fields = kind === 'article' ? 'title author siteName url highlights.text highlights.pencil'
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
async function resolvePosts(models, rows) {
  const slugs = rows.map(p => p.editionSlug).filter(Boolean);
  const ids = rows.filter(p => p.kind === 'wiki').map(p => p.sourceId);
  const handles = rows.map(p => p.museum).filter(Boolean);
  const [issues, pages, walls] = await Promise.all([
    slugs.length ? models.SharedEdition.find({ slug: { $in: slugs } }).lean() : [],
    ids.length ? models.WikiPage.find({ ...publicWiki, _id: { $in: ids } }).select('userId +forumGrant').lean() : [],
    handles.length ? models.Museum.find({ handle: { $in: handles }, open: true }).select('userId handle open pieces.pencil pieces.accession').lean() : []
  ]);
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

module.exports = { dailySelection, resolvePosts, selections, sourceUrl };
