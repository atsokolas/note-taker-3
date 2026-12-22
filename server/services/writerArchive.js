/* A writer read through. Given their site, find every piece they put there,
   in the order they wrote it; then read it one piece at a time, with a ribbon
   at your place that moves only when you finish a piece or choose another.

   Finding the pieces, most reliable first:
   - Substack (its own domain or a custom one) lists every post, with dates,
     at /api/v1/archive.
   - Most writers keep an index page: paulgraham.com/articles.html, /archive,
     /essays. The pieces are the biggest family of same-shaped links on it
     (/*.html, /blog/*, /####/##/*), which leaves the navigation behind.
   - The sitemap, when there is no index.
   - The feed last: it only carries the recent pieces. */
const { fetchPublicText } = require('../lib/publicUrlFetch');
const { stripHtml, extractTitle, stripSiteSuffix } = require('./import/urlTextIngest');
const { parseFeedItems } = require('./readingWatcherService');
const { readingMinutes, lengthProjection } = require('./nightstand');

const MOST_PIECES = 2000;
// Fewer same-shaped links than this is a menu, not an archive.
const FEWEST = 5;
const INDEX_PATHS = ['/articles.html', '/essays.html', '/archive', '/essays', '/writing', '/articles', '/posts', '/blog'];
const FEED_PATHS = ['/feed', '/rss.xml', '/feed.xml', '/atom.xml', '/index.xml', '/rss'];
const NOT_A_PIECE = /\/(?:index|bio|faq|colophon|home|now|tags?|categor(?:y|ies)|authors?|about|contact|subscribe|sign[-_]?(?:in|up)|log[-_]?in|feed|rss|atom|search|privacy|terms|page\/\d+|cdn-cgi)(?:[/.]|$)|\.(?:png|jpe?g|gif|svg|webp|css|js|xml|ico|zip|mp3|mp4)$/i;
// The piece you are reading counts as read once you are this far in.
const FINISHED = 0.8;

const clean = value => stripHtml(value).replace(/\s+/g, ' ').trim();
const attrsOf = tag => Object.fromEntries([...String(tag).matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)]
  .map(([, key, a, b, c]) => [key.toLowerCase(), a ?? b ?? c ?? '']));
const metaOf = (html, key) => {
  for (const [tag] of String(html).matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = attrsOf(tag);
    if ((attrs.name || attrs.property || '').toLowerCase() === key) return clean(attrs.content || '');
  }
  return '';
};
const bare = host => host.toLowerCase().replace(/^www\./, '');
const siteOf = value => {
  try { return bare(new URL(value).hostname); } catch { return ''; }
};
const pieceKey = url => url.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/#.*$/, '');

// A site is a binding around existing copies. Keep their anchors and annotations.
const attachSaved = async ({ writer, Article, ArticleReadingState, keepRibbon }) => {
  const { userId, site, pieces } = writer;
  const host = site.replace(/[.*+?^${}()[\]\\]/g, '\\$&');
  const saved = await Article.find({ userId, url: new RegExp('^https?://(?:www\\.)?' + host + '/', 'i'),
    hiddenFromHome: { $ne: true }, archived: { $ne: true }, debugOnly: { $ne: true } })
    .select('url').lean();
  const byUrl = new Map(saved.map(row => [pieceKey(row.url), row._id]));
  for (const piece of pieces) {
    piece.articleId ||= byUrl.get(pieceKey(piece.url)) || null;
  }
  if (keepRibbon || !saved.length) return;
  const reading = await ArticleReadingState.find({ userId, articleId: { $in: pieces.map(p => p.articleId).filter(Boolean) },
    ratio: { $gt: 0, $lt: FINISHED } }).sort({ visitedAt: -1 }).select('articleId').lean();
  if (reading.length) writer.ribbon = pieces.findIndex(piece => String(piece.articleId) === String(reading[0].articleId));
};

const sameSite = (url, base) => bare(url.hostname) === bare(new URL(base).hostname);

/* A link's shape is its path with the last part and every digit let go:
   /greatwork.html and /todo.html share /*.html, /2021/05/x and /2019/11/y
   share /####/##/*. */
const shapeOf = (url) => {
  const parts = new URL(url).pathname.split('/').filter(Boolean);
  const last = parts.pop() || '';
  return `/${[...parts.map(part => part.replace(/\d/g, '#')), `*${last.match(/\.[a-z0-9]+$/i)?.[0] || ''}`].join('/')}`;
};

const asPiece = (href, base, title = '') => {
  try {
    const url = new URL(href, base);
    url.hash = '';
    if (!/^https?:$/.test(url.protocol) || !sameSite(url, base)) return null;
    if (url.pathname === '/' || url.pathname === new URL(base).pathname || NOT_A_PIECE.test(url.pathname)) return null;
    return { url: url.toString(), title };
  } catch (_) {
    return null;
  }
};

/* The biggest family of same-shaped links, in the order the page lists them.
   A piece linked twice sits where it is listed last: an index that features
   a few favourites above its dated list (paulgraham.com) still has each one
   in its dated place further down. It keeps the first title it was given. */
const biggestFamily = (pieces) => {
  const families = new Map();
  for (const piece of pieces) {
    const shape = shapeOf(piece.url);
    if (!families.has(shape)) families.set(shape, new Map());
    const family = families.get(shape);
    const earlier = family.get(piece.url);
    family.delete(piece.url);
    family.set(piece.url, earlier || piece);
  }
  const best = [...families.values()].reduce((most, family) => (family.size > most.size ? family : most), new Map());
  return best.size >= FEWEST ? [...best.values()] : [];
};

const piecesOnPage = (html, base) => biggestFamily([...String(html).matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)]
  .map(([, attrs, inner]) => {
    const title = clean(inner);
    return title.length > 2 ? asPiece(attrsOf(attrs).href || '', base, title.slice(0, 300)) : null;
  })
  .filter(Boolean));

const titleFromSlug = (url) => {
  const last = new URL(url).pathname.split('/').filter(Boolean).pop() || '';
  let words = last.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim();
  try { words = decodeURIComponent(words); } catch (_) { /* keep it as typed */ }
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const tagIn = (block, name) => clean(String(block).match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'i'))?.[1] || '');

const fetcher = ({ fetchImpl, lookup }) => async (url, accept = 'text/html,application/xhtml+xml') => {
  const { text, url: landed } = await fetchPublicText({
    url,
    subject: 'That site',
    accept,
    userAgent: 'NoeisBot/1.0 (+https://www.noeis.io)',
    maxBytes: 4 * 1024 * 1024,
    timeoutMs: 12000,
    ...(fetchImpl ? { fetchImpl } : {}),
    ...(lookup ? { lookup } : {})
  });
  return { body: typeof text === 'string' ? text : text.toString('utf8'), url: landed };
};

/* Substack pages its archive by cursor, twenty at a time ({ posts, nextCursor });
   older publications still answer with a bare list by offset. */
const fromSubstack = async (origin, get) => {
  const pieces = [];
  let cursor = '';
  while (pieces.length < MOST_PIECES) {
    const { body } = await get(`${origin}/api/v1/archive?sort=new&limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, 'application/json');
    const page = JSON.parse(body);
    const posts = Array.isArray(page) ? page : page?.posts || [];
    // An empty page, or one that only repeats, is the end of the archive.
    if (!posts.some(post => !pieces.some(piece => piece.url === post.canonical_url))) break;
    pieces.push(...posts.map(post => ({
      url: post.canonical_url,
      title: clean(post.title || ''),
      publishedAt: post.post_date || null,
      author: post.publishedBylines?.[0]?.name || ''
    })));
    cursor = Array.isArray(page) ? '' : page?.nextCursor || '';
    if (!cursor) break;
  }
  return pieces.filter(piece => piece.url && piece.title);
};

const fromSitemap = async (origin, get) => {
  const { body } = await get(`${origin}/sitemap.xml`, 'application/xml,text/xml');
  let xml = body;
  if (/<sitemapindex/i.test(body)) {
    const maps = [...body.matchAll(/<sitemap>[\s\S]*?<loc>([^<]+)<\/loc>/gi)].map(([, loc]) => loc.trim());
    const writing = maps.filter(loc => /post|article|essay|blog|writing/i.test(loc));
    const pages = await Promise.all((writing.length ? writing : maps).slice(0, 5).map(loc => get(loc, 'application/xml,text/xml').then(page => page.body, () => '')));
    xml = pages.join('\n');
  }
  const urls = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/gi)]
    .map(([, block]) => ({ ...asPiece(tagIn(block, 'loc'), origin), lastmod: tagIn(block, 'lastmod') }))
    .filter(piece => piece.url);
  return biggestFamily(urls)
    .sort((a, b) => (a.lastmod && b.lastmod ? a.lastmod.localeCompare(b.lastmod) : 0))
    .map(({ url }) => ({ url, title: titleFromSlug(url) }));
};

const fromFeed = async (page, get) => {
  const link = [...page.body.matchAll(/<link\b[^>]*>/gi)].map(([tag]) => attrsOf(tag))
    .find(attrs => /alternate/i.test(attrs.rel || '') && /(rss|atom)\+xml/i.test(attrs.type || ''));
  const origin = new URL(page.url).origin;
  for (const path of link?.href ? [new URL(link.href, page.url).toString()] : FEED_PATHS.map(feed => `${origin}${feed}`)) {
    const feed = await get(path, 'application/rss+xml, application/atom+xml, application/xml, text/xml').catch(() => null);
    const items = feed ? parseFeedItems({ xml: feed.body, feedUrl: feed.url }) : [];
    if (items.length) return items.map(item => ({ url: item.url, title: item.title, publishedAt: item.publishedAt || null }));
  }
  return [];
};

const dated = piece => (piece.publishedAt && !Number.isNaN(new Date(piece.publishedAt).getTime()) ? new Date(piece.publishedAt) : null);
const timeOf = piece => dated(piece)?.getTime() || 0;

/* Oldest first. Dates when every piece has one; otherwise an index lists
   newest first, as nearly every one does, and a sitemap is already in order. */
const oldestFirst = (pieces, foundIn) => {
  if (pieces.length && pieces.every(dated)) return [...pieces].sort((a, b) => timeOf(a) - timeOf(b));
  return foundIn === 'index' ? [...pieces].reverse() : pieces;
};

const nameOf = (home, page, pieces) => {
  const bylines = pieces.map(piece => piece.author).filter(Boolean);
  return bylines[0]
    || metaOf(page.body, 'author')
    || metaOf(home.body, 'author')
    || metaOf(home.body, 'og:site_name')
    || stripSiteSuffix(extractTitle(home.body, new URL(home.url).hostname), { hostname: new URL(home.url).hostname })
    || bare(new URL(home.url).hostname);
};

/* Everything a site has to read: who wrote it, where they were found, and
   the pieces oldest first. Throws when the site cannot be read; an empty list
   means it was read and holds no archive we can see. */
/** @param {{ url: string, fetchImpl?: Function, lookup?: Function }} site */
const findArchive = async ({ url: typed, fetchImpl, lookup }) => {
  const get = fetcher({ fetchImpl, lookup });
  const page = await get(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`);
  const { origin } = new URL(page.url);
  const home = new URL(page.url).pathname === '/' ? page : await get(origin).catch(() => page);
  let found;
  if (/\.substack\.com$/i.test(new URL(page.url).hostname) || /substackcdn\.com/i.test(page.body)) {
    found = { foundIn: 'substack', pieces: await fromSubstack(origin, get) };
  } else {
    const indexes = await Promise.all([
      piecesOnPage(page.body, page.url),
      ...INDEX_PATHS.map(path => get(`${origin}${path}`).then(index => piecesOnPage(index.body, index.url), () => []))
    ]);
    const index = indexes.reduce((most, pieces) => (pieces.length > most.length ? pieces : most), []);
    const sitemap = await fromSitemap(origin, get).catch(() => []);
    found = index.length >= sitemap.length && index.length
      ? { foundIn: 'index', pieces: index }
      : sitemap.length ? { foundIn: 'sitemap', pieces: sitemap } : { foundIn: 'feed', pieces: await fromFeed(page, get) };
  }
  return {
    site: bare(new URL(origin).hostname),
    name: nameOf(home, page, found.pieces).slice(0, 200),
    foundIn: found.foundIn,
    pieces: oldestFirst(found.pieces, found.foundIn).slice(0, MOST_PIECES)
      .map(({ url, title, publishedAt }) => ({ url, title: title || titleFromSlug(url), publishedAt: dated({ publishedAt }) }))
  };
};

/* A site found again keeps every piece you read, in place, and adds the new ones. */
const bindIn = (writer, found) => {
  const held = new Map(writer.pieces.map(piece => [piece.url, piece]));
  const current = writer.pieces[writer.ribbon]?.url;
  writer.name = found.name || writer.name;
  writer.foundIn = found.foundIn;
  writer.pieces = [
    ...found.pieces.map(piece => {
      const kept = held.get(piece.url);
      held.delete(piece.url);
      return kept ? { ...piece, articleId: kept.articleId, readAt: kept.readAt } : piece;
    }),
    // A piece the site no longer lists stays where you have it, at the end.
    ...[...held.values()].filter(piece => piece.articleId || piece.readAt)
  ];
  // Your piece gone from the site and never opened: the first unread one instead.
  // A finished volume that gained pieces moves on to the first new one.
  const kept = writer.pieces.findIndex(piece => piece.url === current);
  writer.ribbon = kept >= 0 ? kept : 0;
  if (kept < 0 || writer.pieces[kept].readAt) {
    writer.ribbon = (kept >= 0 ? afterRibbon(writer) : readingOrder(writer).find(index => !writer.pieces[index].readAt)) ?? writer.ribbon;
  }
  return writer;
};

// The pieces in the order you read them: by index, oldest first unless you turned it.
const readingOrder = writer => (writer.newestFirst ? [...writer.pieces.keys()].reverse() : [...writer.pieces.keys()]);
const afterRibbon = (writer) => {
  const order = readingOrder(writer);
  const from = order.indexOf(writer.ribbon);
  return [...order.slice(from + 1), ...order.slice(0, from)].find(index => !writer.pieces[index].readAt);
};

/* The ribbon moves past a piece once you finish it, and only then. */
const finish = (writer, index, at = new Date()) => {
  writer.pieces[index].readAt ||= at;
  if (index === writer.ribbon) writer.ribbon = afterRibbon(writer) ?? writer.ribbon;
};

const howFar = ratio => (ratio < 0.25 ? 'just started' : ratio < 0.42 ? 'a third of the way in' : ratio < 0.58 ? 'halfway through' : 'two-thirds of the way in');

/* Your writers as you left them. A piece read to its last pages counts as
   read here, and the ribbon moves on; that is the only way it moves on its own. */
const readWriters = async ({ Writer, Article, ArticleReadingState, userId, id = null, positions = null, saveProgress = true }) => {
  const writers = await Writer.find({ userId, ...(id ? { _id: id } : {}) }).sort({ updatedAt: -1 });
  const opened = writers.flatMap(writer => writer.pieces.map(piece => piece.articleId).filter(Boolean));
  const current = writers.map(writer => writer.pieces[writer.ribbon]?.articleId).filter(Boolean);
  const [readings, articles] = await Promise.all([
    positions || (opened.length ? ArticleReadingState.find({ userId, articleId: { $in: opened } }).select('articleId ratio').lean() : []),
    current.length ? Article.aggregate([
      { $match: { _id: { $in: current }, userId: writers[0].userId } },
      { $project: { length: lengthProjection } }
    ]) : []
  ]);
  const places = new Map(readings.map(place => [String(place.articleId), place.ratio]));
  const lengths = new Map(articles.map(row => [String(row._id), row.length]));
  return Promise.all(writers.map(async (writer) => {
    const finishedNow = writer.pieces.map((piece, index) => index)
      .filter(index => !writer.pieces[index].readAt && (places.get(String(writer.pieces[index].articleId)) || 0) >= FINISHED);
    if (finishedNow.length) {
      // Finish the others first, so the ribbon passes over them too.
      finishedNow.sort((a, b) => Number(a === writer.ribbon) - Number(b === writer.ribbon)).forEach(index => finish(writer, index));
      if (saveProgress) await writer.save();
    }
    return { writer, places, lengths };
  }));
};

const pieceView = (writer, index, { places, lengths = null }) => {
  const piece = writer.pieces[index];
  const ratio = places.get(String(piece.articleId));
  const length = lengths?.get(String(piece.articleId));
  return {
    index,
    number: index + 1,
    url: piece.url,
    title: piece.title,
    publishedAt: piece.publishedAt,
    articleId: piece.articleId,
    read: Boolean(piece.readAt),
    stopped: !piece.readAt && ratio > 0.05 ? howFar(ratio) : '',
    minutes: length ? readingMinutes(length) : null
  };
};

const writerView = ({ writer, places, lengths }, { pieces = false } = {}) => {
  const read = writer.pieces.filter(piece => piece.readAt).length;
  return {
    _id: writer._id,
    name: writer.name,
    site: writer.site,
    foundIn: writer.foundIn,
    newestFirst: writer.newestFirst,
    count: writer.pieces.length,
    read,
    done: read === writer.pieces.length,
    foundAt: writer.createdAt,
    current: writer.pieces.length ? pieceView(writer, writer.ribbon, { places, lengths }) : null,
    ...(pieces ? { pieces: writer.pieces.map((_, index) => pieceView(writer, index, { places })) } : {})
  };
};

module.exports = {
  FINISHED,
  siteOf,
  attachSaved,
  findArchive,
  bindIn,
  finish,
  readingOrder,
  readWriters,
  writerView,
  __testables: { shapeOf, piecesOnPage, oldestFirst, titleFromSlug, howFar }
};
