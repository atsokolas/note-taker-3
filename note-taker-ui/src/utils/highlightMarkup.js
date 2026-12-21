import DOMPurify from 'dompurify';
import { DEFAULT_HIGHLIGHT_COLOR } from '../constants/highlightColors';
import { cleanImportedArticleDocument } from './sourceDisplayText';

const SKIP_TEXT_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT']);

export const normalizeHighlightColor = (value) => (
  /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(value || '').trim())
    ? String(value).trim().toLowerCase()
    : DEFAULT_HIGHLIGHT_COLOR
);

export const buildTextSnapshot = (root) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  // Most saved pages have no controls. Avoid climbing every text node's ancestors.
  const control = '[data-reader-control]';
  const hasControls = root.closest?.(control) || root.querySelector(control);
  const nodes = [];
  let fullText = '';
  let current;

  while ((current = walker.nextNode())) {
    const parentTag = current.parentElement?.tagName?.toUpperCase() || '';
    if (SKIP_TEXT_TAGS.has(parentTag) || (hasControls && current.parentElement?.closest(control))) continue;
    const value = current.nodeValue || '';
    if (!value) continue;
    const start = fullText.length;
    fullText += value;
    nodes.push({ node: current, start, end: fullText.length });
  }

  return { fullText, nodes };
};

const collectMatchStarts = (haystack, needle) => {
  const matches = [];
  let index = haystack.indexOf(needle);
  while (index >= 0) {
    matches.push(index);
    index = haystack.indexOf(needle, index + 1);
  }
  return matches;
};

const scoreBoundary = (actual, expected, mode) => {
  if (!expected) return 0;
  if (actual === expected) return 60;
  if (mode === 'prefix' && expected.startsWith(actual)) return 20;
  if (mode === 'suffix' && expected.endsWith(actual)) return 20;
  return 0;
};

const resolveHighlightOffsets = (fullText, highlight, exact) => {
  const anchor = highlight?.anchor || null;
  const targetText = String(anchor?.text || highlight?.text || '').trim();
  if (!targetText) return null;

  const prefix = String(anchor?.prefix || '');
  const suffix = String(anchor?.suffix || '');
  const approx = Number.isFinite(anchor?.startOffsetApprox) ? anchor.startOffsetApprox : null;

  const matchesContext = start => fullText.endsWith(prefix, start)
    && fullText.startsWith(suffix, start + targetText.length);

  // An exact quote and context at the saved offset already win every tie.
  if (Number.isInteger(approx) && approx >= 0
      && fullText.startsWith(targetText, approx) && matchesContext(approx)) {
    return { start: approx, end: approx + targetText.length };
  }

  const starts = collectMatchStarts(fullText, targetText);
  if (!starts.length) return null;
  if (starts.length === 1) return { start: starts[0], end: starts[0] + targetText.length };
  if (exact) {
    const matches = starts.filter(matchesContext);
    return matches.length === 1 ? { start: matches[0], end: matches[0] + targetText.length } : null;
  }

  let bestScore = -Infinity;
  let bestStart = starts[0];
  for (const start of starts) {
    const end = start + targetText.length;
    const before = fullText.slice(Math.max(0, start - prefix.length), start);
    const after = fullText.slice(end, end + suffix.length);
    const score = scoreBoundary(before, prefix, 'suffix') + scoreBoundary(after, suffix, 'prefix')
      - (approx === null ? 0 : Math.abs(start - approx) / 8);
    if (score > bestScore) {
      bestScore = score;
      bestStart = start;
    }
  }
  return { start: bestStart, end: bestStart + targetText.length };
};

/* A passage you keep coming back to takes the ink a little deeper each
   time: three quiet steps, never a number. */
export const inkDepth = (opens) => {
  const count = Number(opens) || 0;
  if (count >= 6) return 3;
  if (count >= 3) return 2;
  return count >= 1 ? 1 : 0;
};

// Keep ranges in document order. Earlier highlights own the overlap, so
// insert only the uncovered parts of a later selection.
const insertHighlight = (ranges, { start, end }, highlight) => {
  let index = 0;
  let limit = ranges.length;
  while (index < limit) {
    const mid = Math.floor((index + limit) / 2);
    if (ranges[mid].end <= start) index = mid + 1;
    else limit = mid;
  }
  while (index < ranges.length && ranges[index].start < end) {
    const covered = ranges[index];
    if (start < covered.start) {
      ranges.splice(index, 0, { start, end: covered.start, highlight });
      index++;
    }
    start = covered.end;
    index++;
  }
  if (start < end) ranges.splice(index, 0, { start, end, highlight });
};

const wrapTextNodeSegment = (node, start, end, highlight) => {
  if (node.parentNode.nodeName === 'MARK') return;
  const target = start ? node.splitText(start) : node;
  if (end - start < target.length) target.splitText(end - start);

  const mark = target.ownerDocument.createElement('mark');
  const color = normalizeHighlightColor(highlight.color);
  const depth = inkDepth(highlight.opens);
  mark.className = 'highlight';
  mark.dataset.highlightId = `highlight-${highlight._id}`;
  mark.style.setProperty('--highlight-color', color);
  mark.style.backgroundColor = color;
  if (depth) mark.dataset.ink = String(depth);
  target.parentNode.replaceChild(mark, target);
  mark.appendChild(target);
};

const applyStoredHighlights = (root, highlights, focusedHighlightId) => {
  if (!highlights.length) return;
  const { fullText, nodes } = buildTextSnapshot(root);
  const ranges = [];
  for (const highlight of highlights) {
    const focused = focusedHighlightId && String(highlight?._id) === String(focusedHighlightId);
    const offsets = resolveHighlightOffsets(fullText, highlight, focused);
    if (offsets) insertHighlight(ranges, offsets, highlight);
  }

  // Split from the end so earlier offsets still refer to the original nodes.
  let index = nodes.length - 1;
  for (let i = ranges.length - 1; i >= 0; i--) {
    const { start, end, highlight } = ranges[i];
    while (index >= 0 && nodes[index].start >= end) index--;
    for (let j = index; j >= 0 && nodes[j].end > start; j--) {
      const { node, start: offset } = nodes[j];
      wrapTextNodeSegment(node, Math.max(0, start - offset), Math.min(node.length, end - offset), highlight);
    }
  }
};

/* Pasted text is stored as written: blocks separated by blank lines, no markup.
   Parsed as HTML it would collapse into one run, so each block becomes its own
   paragraph. A first block that only repeats the title is the title, already
   set above the body by the reader. */
const plainTextToHtml = (text, title = '') => {
  const escape = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const blocks = text.split(/\n\s*\n/).map(block => block.trim()).filter(Boolean);
  if (blocks.length > 1 && blocks[0].replace(/\s+/g, ' ') === String(title).trim()) blocks.shift();
  return blocks.map(block => `<p>${escape(block).replace(/\n/g, '<br/>')}</p>`).join('\n');
};

// Markup closes its elements; prose that merely mentions <this> does not.
const isPlainText = (content) => !/<\/[a-z][a-z0-9]*\s*>|<br\s*\/?>/i.test(content);

/* A saved page is someone else's HTML: keep its prose, pictures and embedded
   video, never its scripts, handlers or javascript: links. */
const SAVED_PAGE = {
  ADD_TAGS: ['iframe'],
  ADD_ATTR: ['allow', 'allowfullscreen', 'frameborder'],
  FORBID_TAGS: ['style', 'noscript', 'form'],
  FORBID_ATTR: ['srcdoc']
};

export const renderArticleContentWithHighlights = (article, highlights = [], focusedHighlightId = '') => {
  if (!article?.content) return '';
  const parser = new DOMParser();
  const markup = isPlainText(article.content)
    ? plainTextToHtml(article.content, article.title)
    : article.content;
  const doc = parser.parseFromString(DOMPurify.sanitize(markup, SAVED_PAGE), 'text/html');
  cleanImportedArticleDocument(doc);

  // The reader header owns the page h1; demote imported article titles in the body.
  doc.querySelectorAll('h1').forEach((heading) => {
    const replacement = doc.createElement('h2');
    Array.from(heading.attributes).forEach((attr) => {
      replacement.setAttribute(attr.name, attr.value);
    });
    replacement.innerHTML = heading.innerHTML;
    heading.replaceWith(replacement);
  });

  doc.querySelectorAll('[style]').forEach((node) => {
    const raw = node.getAttribute('style');
    if (!raw) return;
    const cleaned = raw
      .replace(/(?:^|;)\s*color\s*:[^;]*/gi, '')
      .replace(/(?:^|;)\s*background(?:-color)?\s*:[^;]*/gi, '')
      .replace(/(?:^|;)\s*font-family\s*:[^;]*/gi, '')
      .replace(/^\s*;+\s*|\s*;+\s*$/g, '')
      .trim();
    if (cleaned) {
      node.setAttribute('style', cleaned);
    } else {
      node.removeAttribute('style');
    }
  });

  const origin = article.url ? new URL(article.url).origin : '';
  doc.querySelectorAll('img').forEach(img => {
    const src = img.getAttribute('src');
    if (src && src.startsWith('/') && origin) {
      img.src = `${origin}${src}`;
    }
    img.setAttribute('loading', 'lazy');
    img.setAttribute('decoding', 'async');
    img.style.maxWidth = '100%';
    img.style.height = 'auto';
    img.style.display = 'block';
  });

  doc.querySelectorAll('video, iframe').forEach(media => {
    if (media.tagName.toLowerCase() === 'iframe') {
      media.setAttribute('loading', 'lazy');
    }
    media.style.maxWidth = '100%';
    media.style.width = '100%';
    media.style.height = media.style.height || 'auto';
    media.style.display = 'block';
  });

  applyStoredHighlights(doc.body, highlights, focusedHighlightId);

  return doc.body.innerHTML;
};
