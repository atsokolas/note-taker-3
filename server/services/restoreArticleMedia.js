const { parseHTML } = require('linkedom');
const { fetchReadableArticle, stripTags } = require('./readableArticle');
const { xError } = require('./xArticle');

const compact = text => text.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

// Match the entire article body once, ignoring typography and surrounding site
// navigation. Never guess at offsets in a different revision or paywall.
const mediaLayer = (saved, html) => {
  const root = parseHTML('<main>' + html + '</main>').document.querySelector('main');
  const text = compact(root.textContent);
  const original = compact(stripTags(saved));
  if (!text || !original.includes(text) || original.indexOf(text) !== original.lastIndexOf(text)) return [];

  const items = [];
  let offset = 0;
  const visit = node => {
    if (node.nodeType === 3) {
      offset += compact(node.textContent).length;
      return;
    }
    if (node.nodeType !== 1) return;
    const post = node.matches('.reader-post');
    if (!post && !node.matches('figure,img,video,audio,iframe,a.media-original')) {
      for (const child of node.childNodes) visit(child);
      return;
    }
    const sources = post || node.localName === 'figure' ? [...node.querySelectorAll('img,video,audio,iframe,a.media-original')] : [node];
    const media = sources.map(el => ({
      tag: el.localName, src: el.getAttribute(el.localName === 'a' ? 'href' : 'src'),
      ...Object.fromEntries([...el.attributes].filter(a => ['width','height','alt','poster','title'].includes(a.name)).map(a => [a.name,a.value]))
    }));
    const length = compact(node.textContent).length;
    const before = text.slice(Math.max(0, offset - 48), offset);
    const after = text.slice(offset, offset + 48);
    if (post || media.length) items.push({ before, after, length, media, post: post ? node.getAttribute('cite') : '' });
    offset += length;
  };
  visit(root);
  return items;
};

const restoreArticleMedia = async ({ Article, ArticleReadingState, userId, articleId, read = fetchReadableArticle }) => {
  const owner = { _id: articleId, userId };
  const saved = await Article.findOne(owner).select('url content +readerMedia').lean();
  if (!saved) return { status: 404, error: 'Article not found.' };
  if (saved.readerMedia) return { readerMedia: saved.readerMedia };
  const { url, content } = saved;
  if (!/^https?:\/\//i.test(url) || /<(?:img|video|audio|iframe)\b/i.test(content)) {
    return { status: 422, error: 'This copy is not eligible for media recovery.' };
  }
  const source = await read({ url });
  if (!source.ok || !source.html) return { status: 422, error: 'No media could be recovered from the original.' };
  const filter = { ...owner, url, content, readerMedia: null };
  let readerMedia;
  if (xError(url, content)) {
    // Keep the original error body. Never replace a passage someone marked or visited.
    if (await ArticleReadingState.exists({ userId, articleId })) {
      return { status: 409, error: 'This copy has a saved reading position. It was left unchanged.' };
    }
    filter['highlights.0'] = { $exists: false };
    readerMedia = { article: source.html, title: source.title };
  } else {
    const items = mediaLayer(content, source.html);
    if (!items.length) return { status: 409, error: 'The original no longer matches this copy. Nothing changed.' };
    readerMedia = { items };
  }
  // Compare against the exact source we read. No document save, timestamp,
  // placement change, highlight rewrite or reading-state write.
  const result = await Article.updateOne(filter, { $set: { readerMedia } }, { timestamps: false });
  if (!result.matchedCount) return { status: 409, error: 'This copy changed or has marks. Reopen it to check.' };
  return { readerMedia };
};
module.exports = { restoreArticleMedia, mediaLayer };
