const { parseHTML } = require('linkedom');

const escapeHtml = (value = '') => String(value).replace(/&/g, '&amp;')
  .replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const webUrl = (value, base) => {
  if (typeof value !== 'string' || !value.trim() || !URL.canParse(value, base)) return '';
  const url = new URL(value, base);
  return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : '';
};

const link = (href, label) => href ? `<a href="${escapeHtml(href)}">${label}</a>` : label;
const statusId = url => /^https?:\/\/(?:(?:www|mobile)\.)?(?:twitter|x)\.com\/(?:\w+|i\/web)\/status\/(\d+)(?:[/?#]|$)/i.exec(url)?.[1];
const image = (src, alt = '', width, height) => {
  const size = Number(width) > 0 && Number(height) > 0 ? ` width="${Math.round(width)}" height="${Math.round(height)}"` : '';
  return src ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}"${size}>` : '';
};
const postCard = (url, body) => `<blockquote class="reader-post" cite="${escapeHtml(url)}">${body}</blockquote>`;

const tags = new Set('article section div p br h1 h2 h3 h4 h5 h6 ul ol li pre code b i em strong sup sub blockquote figure figcaption table thead tbody tr th td hr time'.split(' '));
const skip = 'script,style,noscript,template,form,button,nav,svg,footer,[hidden],.post-header,.subscribe-widget';
const postSelector = '.twitter-embed, .twitter-tweet, [data-testid="tweet"]';
const player = /^https:\/\/(?:www\.)?(?:youtube(?:-nocookie)?\.com\/embed\/|player\.vimeo\.com\/video\/|open\.spotify\.com\/embed\/|w\.soundcloud\.com\/player\/)/i;

// Rebuild only the article vocabulary. No author scripts, event handlers,
// styles or arbitrary frames are copied into the Library.
const articleHtml = (html, base) => {
  if (!/<(?:img|picture|video|audio|iframe|blockquote|figure)\b|twitter-embed|data-testid=["']tweet/i.test(html)) return '';
  const { document } = parseHTML(html);
  const markup = document.querySelector('article .body.markup, .available-content .body');
  const article = markup || document.querySelector('article');
  const main = !article || article.textContent.trim().length < 100 ? document.querySelector('main') : null;
  const root = markup || (main && main.textContent.length > 400 ? main : article || main)
    || document.querySelector('body') || document;
  root.querySelectorAll(skip).forEach(el => el.remove());
  const children = (el, depth) => Array.from(el.childNodes, child => write(child, depth + 1)).join('');
  const write = (node, depth) => {
    if (node.nodeType === 3) return escapeHtml(node.textContent);
    if (node.nodeType !== 1) return '';
    if (depth > 90) return escapeHtml(node.textContent);
    const tag = node.localName;
    const attr = key => node.getAttribute(key) || '';
    const url = value => webUrl(value, base);
    if (tag === 'img') {
      const set = attr('data-srcset') || attr('srcset') || node.closest('picture')?.querySelector('source[srcset]')?.getAttribute('srcset') || '';
      const variants = set.split(/,\s+/)
        .map(part => part.trim().split(/\s+/)).sort((a, b) => parseFloat(b[1]) - parseFloat(a[1]));
      const src = url(attr('data-src') || attr('data-original')) || url(variants[0][0]) || url(attr('src'));
      if (attr('width') === '1' || attr('height') === '1') return '';
      return image(src, attr('alt'), attr('width'), attr('height'));
    }
    if (tag === 'video' || tag === 'audio' || tag === 'iframe') {
      const src = url(attr('src') || attr('data-src') || node.querySelector('source[src]')?.getAttribute('src'));
      if (!src) return '';
      if (tag === 'iframe') return player.test(src)
        ? `<iframe src="${escapeHtml(src)}" title="${escapeHtml(attr('title') || 'Embedded player')}"></iframe>`
        : `<a class="media-original" href="${escapeHtml(src)}" aria-label="Open embedded media" target="_blank" rel="noreferrer"></a>`;
      const poster = url(attr('poster'));
      return `<${tag} controls preload="none" src="${escapeHtml(src)}"${poster ? ' poster="' + escapeHtml(poster) + '"' : ''}></${tag}>`;
    }
    if (tag === 'br' || tag === 'hr') return '<' + tag + '>';
    const body = children(node, depth);
    if (node.matches(postSelector)) {
      const href = url(node.closest('a[href]')?.getAttribute('href') ||
        node.querySelector('a[href*="/status/"]')?.getAttribute('href'));
      if (statusId(href)) {
        // Substack puts the name and handle in adjacent spans without a space.
        const credit = body.replace(/([^\s>])(@[a-z0-9_]+<\/div>)/i, '$1 $2');
        return postCard(href, credit);
      }
    }
    if (tag === 'a') return body.includes('<blockquote class="reader-post"') ? body : link(url(attr('href')), body);
    if (!body.trim() || !tags.has(tag)) return body;
    return `<${tag}>${body}</${tag}>`;
  };
  const body = children(root, 0).trim();
  // Never splice a cut-off HTML tag into the stored text.
  if (body.length > 500000) return '';
  return /<(?:img|video|audio|iframe)\b|class="reader-post"|Open embedded media/.test(body) ? body : '';
};

module.exports = { articleHtml, escapeHtml, webUrl, link, image, statusId, postCard };
