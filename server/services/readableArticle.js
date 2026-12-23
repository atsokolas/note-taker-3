const { articleHtml, escapeHtml, statusId } = require('./articleMedia');
const { readStatus } = require('./xArticle');
const { fetchPublicText } = require('../lib/publicUrlFetch');
const { readPdf, pdfParagraphs, PDF_TYPE, PDF_MAX_BYTES } = require('./import/pdfText');

/**
 * Turning a link into something you can actually read.
 *
 * The save door on an edition creates a library row with a title, a source
 * and a date — and no content, because nothing on the server has ever fetched
 * a page. Only the browser extension extracts, so a source taken from a paper
 * an agent wrote arrived as a stub: a row you could file but not read, and
 * certainly not highlight.
 *
 * That is the seam in "seamless". This closes it.
 *
 * It is deliberately not a full readability port. Those are large, and most of
 * their cleverness goes on layouts this never sees. What earns its place is
 * the small set of rules that decide whether a saved page is readable at all:
 * drop the furniture, prefer the element that actually holds the article, and
 * keep paragraph breaks so the reader can highlight a sentence rather than a
 * wall.
 */

const MAX_ARTICLE_BYTES = 2 * 1024 * 1024;
const MAX_CONTENT_LENGTH = 200000;

/* Everything that is on the page but not in the piece. Removed with their
   contents, since a nav's text is worse than useless — it is text that looks
   like prose to everything downstream. */
const FURNITURE_TAGS = 'script|style|noscript|iframe|svg|form|nav|aside|header|footer|template|button|select';
const FURNITURE = new RegExp('<(' + FURNITURE_TAGS + ')\\b[^>]*>[\\s\\S]*?<\\/\\1>', 'gi');
const UNFINISHED = new RegExp('<(?:' + FURNITURE_TAGS + ')\\b', 'i');

// A preview may end mid-tag or before an excluded element's closing tag.
const visibleFragment = html => html.replace(/<[^>]*$/, '')
  .replace(FURNITURE, ' ')
  .split(UNFINISHED, 1)[0]
  .split(/<\w+\b[^>]*\shidden(?:\s|=|>)/i, 1)[0];

/* Self-closing furniture, which the pair above cannot catch. */
const VOID_FURNITURE = /<(link|meta|input|img|source|track)\b[^>]*\/?>/gi;

/* The element that holds the article, in the order worth trying. A page that
   names its own content is telling the truth more often than any heuristic. */
const CONTAINERS = [
  /<article\b[^>]*>([\s\S]*?)<\/article>/i,
  /<main\b[^>]*>([\s\S]*?)<\/main>/i,
  /<[^>]+\brole=["']main["'][^>]*>([\s\S]*?)<\/[a-z]+>/i,
  /<body\b[^>]*>([\s\S]*?)<\/body>/i
];

const ENTITIES = Object.freeze({
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…'
});

const decodeEntities = (value = '') => String(value || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
  .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_m, code) => String.fromCodePoint(Number(code) || 32))
  .replace(/&([a-z]+);/gi, (match, name) => ENTITIES[String(name).toLowerCase()] ?? match);

const stripTags = (html = '') => decodeEntities(
  String(html || '')
    .replace(FURNITURE, ' ')
    .replace(VOID_FURNITURE, ' ')
    /* Block ends become paragraph breaks before the tags go, or the whole
       piece collapses into one unhighlightable line. */
    .replace(/<\/(p|div|section|article|h[1-6]|li|blockquote|tr|pre)\s*>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
)
  .replace(/[ \t ]+/g, ' ')
  .replace(/ ?\n ?/g, '\n')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

/** The page's own title, preferring what it tells sharers over its tab name. */
const titleFrom = (html = '') => {
  const og = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  const tag = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return decodeEntities(og?.[1] || tag?.[1] || '').replace(/\s+/g, ' ').trim().slice(0, 300);
};

/**
 * The article body, or the whole page if it does not say where its body is.
 *
 * The longest candidate wins rather than the first: a page can carry an empty
 * `<article>` wrapper around the real content, and length is a blunt but
 * honest proxy for which one is the piece.
 */
const bodyFrom = (html = '') => {
  const found = CONTAINERS
    .map(pattern => html.match(pattern)?.[1] || '')
    .map(stripTags)
    .filter(Boolean);
  if (!found.length) return stripTags(html);
  return found.sort((left, right) => right.length - left.length)[0];
};

/**
 * The article as the reader's page will render it.
 *
 * `content` above is text with blank lines between blocks, and the reader
 * renders a body as HTML — so stored raw it collapses into one unbroken run,
 * technically saved and unreadable in practice. Page text is not markup, and a
 * fetched page is not trusted to claim otherwise.
 */
const paragraphsToHtml = (text = '') => String(text || '')
  .split(/\n{2,}/)
  .map(block => block.trim())
  .filter(Boolean)
  .map(block => `<p>${escapeHtml(block).replace(/\n/g, '<br/>')}</p>`)
  .join('\n');

const fetchReadableArticle = async ({ url, fetchImpl, lookup } = {}) => {
  try {
    const fromPost = async href => {
      const post = await readStatus({ url: href, fetchImpl, lookup });
      return { ...post, ok: true, content: stripTags(post.html), error: '' };
    };
    if (statusId(url)) return await fromPost(url);
    const { text: rawHtml, url: finalUrl, contentType } = await fetchPublicText({
      url,
      subject: 'That source',
      accept: 'text/html,application/xhtml+xml,application/pdf;q=0.9',
      userAgent: 'Noeis (+https://www.noeis.io)',
      contentTypePattern: /(text\/html|application\/xhtml|application\/pdf)/,
      contentTypeMessage: 'That source is not a readable web page.',
      maxBytes: type => (PDF_TYPE.test(type) ? PDF_MAX_BYTES : MAX_ARTICLE_BYTES),
      binaryContentType: PDF_TYPE,
      fetchImpl,
      lookup
    });
    if (statusId(finalUrl)) return await fromPost(finalUrl);
    // A linked paper is kept as its words, like any page.
    if (PDF_TYPE.test(contentType)) {
      const pdf = await readPdf(rawHtml);
      if (!pdf) throw new Error('That PDF has no text to read.');
      return { ok: true, url: finalUrl, title: pdf.title, content: pdfParagraphs(pdf).slice(0, MAX_CONTENT_LENGTH), error: '' };
    }
    const html = typeof rawHtml === 'string' ? rawHtml : rawHtml.toString('utf8');
    const content = bodyFrom(html).slice(0, MAX_CONTENT_LENGTH);
    return { ok: true, url: finalUrl, title: titleFrom(html), content, html: articleHtml(html, finalUrl), error: '' };
  } catch (error) {
    return {
      ok: false,
      url: '',
      title: '',
      content: '',
      error: String(error?.message || 'Could not read that source.'),
      status: Number(error?.status) || 0
    };
  }
};

/* A body shorter than this is a cookie wall, a paywall stub or a JavaScript
   shell — not the piece. Saving it would be worse than saving nothing, because
   the reader would stop offering the highlight edition and show the stub instead. */
const MIN_FETCHED_BODY_LENGTH = 400;

/**
 * The body to store for a link saved without one: reader-ready HTML, or ''
 * when the page could not be read or read as a stub.
 */
const fetchArticleBody = async ({ url, fetchReadable = fetchReadableArticle } = {}) => {
  const readable = await fetchReadable({ url });
  if (!readable.ok) {
    console.warn(`Could not fetch a body for ${url}:`, readable.error);
    return '';
  }
  if (readable.html && (statusId(url) || readable.content.length >= MIN_FETCHED_BODY_LENGTH)) return readable.html;
  const html = paragraphsToHtml(readable.content);
  return html.replace(/<[^>]*>/g, '').trim().length >= MIN_FETCHED_BODY_LENGTH ? html : '';
};

/* A slow page can hold a worker long after its last hop's timer cleared, so
   each fetch also gets a ceiling of its own. */
const FILL_TIMEOUT_MS = 20000;

const withinTime = (work, ms) => {
  let timer;
  const ceiling = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${ms}ms`)), ms);
  });
  return Promise.race([work, ceiling]).finally(() => clearTimeout(timer));
};

const fillEmptyArticleBody = ({ Article, userId, url, content }) => Article.findOneAndUpdate(
  { userId, url, content: { $in: [null, ''] } },
  { $set: { content } },
  { new: true }
);

/**
 * Fill in the bodies of links that arrived bare, a few at a time, after the
 * response that brought them has gone. Only an empty body is ever written, so
 * a piece the reader saved properly in the meantime is left as they have it.
 * A link that will not read stays a link, and nobody is told about it.
 */
const fillArticleBodies = async ({
  Article,
  userId,
  urls = [],
  fetchBody = url => fetchArticleBody({ url }),
  onFilled = null,
  concurrency = 3,
  timeoutMs = FILL_TIMEOUT_MS
} = {}) => {
  const queue = [...urls];
  const worker = async () => {
    while (queue.length) {
      const url = queue.shift();
      try {
        const content = await withinTime(Promise.resolve().then(() => fetchBody(url)), timeoutMs);
        if (!content) continue;
        const article = await fillEmptyArticleBody({ Article, userId, url, content });
        if (article && onFilled) await onFilled(article);
      } catch (error) {
        console.warn(`Could not fetch a body for ${url}:`, error?.message || error);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
};

module.exports = {
  MAX_ARTICLE_BYTES,
  MAX_CONTENT_LENGTH,
  bodyFrom,
  fetchArticleBody,
  fetchReadableArticle,
  fillArticleBodies,
  fillEmptyArticleBody,
  paragraphsToHtml,
  stripTags,
  visibleFragment,
  titleFrom
};
