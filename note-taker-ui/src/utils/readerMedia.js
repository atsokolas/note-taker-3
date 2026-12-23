const compact = text => text.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
const web = (value, base) => {
  if (!value) return '';
  try {
    const url = new URL(value, base);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
};

// Existing copies own their text nodes. Move whole paragraphs into cards and
// insert only non-text media. Preserve even the whitespace between paragraphs.
function restore(root, items) {
  const doc = root.ownerDocument;
  let text = '';
  const blocks = Array.from(root.children, node => {
    const start = text.length;
    text += compact(node.textContent);
    return { node, start, end: text.length };
  });
  let index = 0;
  for (const { before, after, length, media, post } of items) {
    const match = before + after;
    const pos = text.indexOf(match);
    if (!match || pos < 0 || pos !== text.lastIndexOf(match)) continue;
    const start = pos + before.length;
    while (index < blocks.length && blocks[index].end <= start) index++;
    const first = blocks[index];
    const box = doc.createElement(post ? 'blockquote' : 'figure');
    if (post) {
      box.className = 'reader-post';
      box.setAttribute('cite', post);
    }
    for (const { tag, src, ...attrs } of media) {
      if (!web(src)) continue;
      if (tag === 'a') {
        box.append(original(box, src, 'Open embedded media'));
        continue;
      }
      if (!['img', 'video', 'audio', 'iframe'].includes(tag)) continue;
      const el = doc.createElement(tag);
      el.setAttribute('src', src);
      for (const key of ['width','height','alt','poster','title']) {
        if (attrs[key]) el.setAttribute(key, attrs[key]);
      }
      box.append(el);
    }
    const end = start + length;
    if (first && first.node.parentNode !== root) continue;
    root.insertBefore(box, first?.node || null);
    if (!length || !first || first.start !== start) continue;
    let last = index;
    while (blocks[last]?.end < end) last++;
    if (blocks[last]?.end !== end) continue;
    const group = post ? box : box.appendChild(doc.createElement('figcaption'));
    const stop = blocks[last].node.nextSibling;
    const attachments = post ? [...box.children] : [];
    while (box.nextSibling && box.nextSibling !== stop) group.append(box.nextSibling);
    if (post) box.append(...attachments);
  }
}

const status = /^https?:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com\/(?:\w+|i\/web)\/status\/\d+/i;
function original(el, href, label) {
  const a = el.ownerDocument.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.className = 'media-original';
  a.setAttribute('data-reader-control', '');
  a.setAttribute('aria-label', label);
  return a;
}

export function prepareMedia(root, url, items) {
  if (items?.length) restore(root, items);
  for (const post of root.querySelectorAll('.reader-post, .twitter-embed, .twitter-tweet, [data-testid="tweet"]')) {
    const outer = post.closest('a[href*="/status/"]');
    const href = post.getAttribute('cite') || outer?.getAttribute('href') ||
      post.querySelector('a[href*="/status/"]')?.getAttribute('href');
    if (!status.test(href)) continue;
    post.classList.add('reader-post');
    if (outer) outer.replaceWith(...outer.childNodes);
    post.append(original(post, href, 'View post on X'));
    const avatar = post.querySelector('img');
    if (avatar && ((avatar.width > 0 && avatar.width <= 64) || /avatar|profile_images/i.test(avatar.alt + avatar.src))) {
      avatar.classList.add('reader-avatar');
      if (avatar.parentElement === post) post.prepend(avatar);
    }
  }
  for (const el of root.querySelectorAll('img, video, audio, iframe, source')) {
    const tag = el.localName;
    const lazy = el.getAttribute('data-src') || el.getAttribute('data-original');
    const current = el.getAttribute('src');
    const src = web(lazy, url) || web(current, url);
    if (src) {
      if (src !== current) el.setAttribute('src', src);
    } else if (!/^data:image\//i.test(el.getAttribute('src'))) el.removeAttribute('src');
    if ((tag === 'source' || tag === 'img') && el.hasAttribute('srcset')) {
      const variants = el.getAttribute('srcset').split(/,\s+/).map(part => {
        const [path, size] = part.trim().split(/\s+/);
        const absolute = web(path, url);
        return absolute && (size ? absolute + ' ' + size : absolute);
      }).filter(Boolean);
      if (variants.length) el.setAttribute('srcset', variants.join(', '));
      else el.removeAttribute('srcset');
    }
    if (tag === 'source') continue;
    el.setAttribute('referrerpolicy', 'no-referrer');
    if (tag === 'img' || tag === 'iframe') el.setAttribute('loading', 'lazy');
    if (tag === 'img') {
      el.setAttribute('decoding', 'async');
      if (!el.classList.contains('reader-avatar') && (src || el.hasAttribute('srcset'))) {
        el.setAttribute('tabindex', '0');
        el.setAttribute('role', 'button');
        el.setAttribute('aria-label', 'Enlarge ' + (el.alt || 'image'));
      }
      continue;
    }
    if (tag === 'iframe') {
      if (!/^https:\/\/(?:www\.)?(?:youtube(?:-nocookie)?\.com\/embed\/|player\.vimeo\.com\/video\/|open\.spotify\.com\/embed\/|w\.soundcloud\.com\/player\/)/i.test(src)) {
        if (src) el.replaceWith(original(el, src, 'Open embedded media'));
        else el.remove();
        continue;
      }
      el.title ||= 'Embedded player';
      el.setAttribute('allowfullscreen', '');
    } else {
      el.controls = true;
      el.removeAttribute('autoplay');
      el.preload = 'none';
      const poster = web(el.getAttribute('poster'), url);
      if (poster) el.setAttribute('poster', poster);
    }
    const href = src || web(el.querySelector('source[src]')?.getAttribute('src'), url);
    const label = tag === 'iframe' ? 'Open player' : 'Open ' + tag;
    if (href) el.after(original(el, href, label));
  }
}
