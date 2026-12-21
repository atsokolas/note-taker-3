import { buildTextSnapshot } from './highlightMarkup';

export const ARTICLE_PASSAGE_TEXT_LIMIT = 6000;
export const ARTICLE_PASSAGE_CONTEXT_LIMIT = 240;
export const FRAGMENT_PREFIX = '#passage=';
export const ARTICLE_PASSAGE_FRAGMENT_LIMIT = 80000;

const cleanId = (value) => String(value?._id || value?.id || value || '').trim();

export const validAnchor = (anchor) => {
  if (!anchor || typeof anchor !== 'object' || Array.isArray(anchor)) return false;
  if (typeof anchor.text !== 'string' || !anchor.text || anchor.text.length > ARTICLE_PASSAGE_TEXT_LIMIT) return false;
  if (typeof anchor.prefix !== 'string' || anchor.prefix.length > ARTICLE_PASSAGE_CONTEXT_LIMIT) return false;
  if (typeof anchor.suffix !== 'string' || anchor.suffix.length > ARTICLE_PASSAGE_CONTEXT_LIMIT) return false;
  return anchor.startOffsetApprox === null || (Number.isInteger(anchor.startOffsetApprox) && anchor.startOffsetApprox >= 0);
};

export const readArticlePassageFragment = (hash = '', articleId = '') => {
  const raw = String(hash || '');
  if (!raw.startsWith(FRAGMENT_PREFIX)) return { status: 'absent', anchor: null };
  if (raw.length > ARTICLE_PASSAGE_FRAGMENT_LIMIT) return { status: 'oversize', anchor: null };
  try {
    const parsed = JSON.parse(decodeURIComponent(raw.slice(FRAGMENT_PREFIX.length)));
    const parsedArticleId = typeof parsed?.articleId === 'string' ? parsed.articleId.trim() : '';
    if (parsed?.v !== 1 || !parsedArticleId || !validAnchor(parsed)) {
      return { status: 'malformed', anchor: null };
    }
    if (parsedArticleId !== cleanId(articleId)) {
      return { status: 'article-mismatch', anchor: null };
    }
    return {
      status: 'ready',
      anchor: {
        text: parsed.text,
        prefix: parsed.prefix,
        suffix: parsed.suffix,
        startOffsetApprox: parsed.startOffsetApprox
      }
    };
  } catch (_unreadable) {
    return { status: 'malformed', anchor: null };
  }
};

const matchStarts = (text, passage) => {
  const starts = [];
  let index = text.indexOf(passage);
  while (index >= 0) {
    starts.push(index);
    index = text.indexOf(passage, index + 1);
  }
  return starts;
};

const syntheticSpace = () => ({ character: ' ', node: null, start: 0, end: 0 });

// Adjacent source elements have a word boundary. A highlight is transparent
// because its wrapper can split a single word into several text nodes.
const visitSource = (root, emit) => {
  const readable = new Set(buildTextSnapshot(root).nodes.map(({ node }) => node));
  const visit = parent => {
    for (let child = parent.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3) {
        if (readable.has(child)) emit(child);
      } else if (child.nodeType !== 1) {
        emit(null);
      } else if (!child.hasAttribute('data-reader-control')) {
        const mark = child.matches('mark.highlight[data-highlight-id]');
        if (!mark) emit(null);
        visit(child);
        if (!mark) emit(null);
      }
    }
  };
  visit(root);
};

const unitText = (units) => units.map((unit) => unit.character).join('');

const removeUnitMatches = (units, expression) => {
  const text = unitText(units);
  const remove = new Set();
  const flags = expression.flags.includes('g') ? expression.flags : `${expression.flags}g`;
  const regex = new RegExp(expression.source, flags);
  let match;
  while ((match = regex.exec(text))) {
    for (let index = match.index; index < match.index + match[0].length; index += 1) remove.add(index);
    if (!match[0]) regex.lastIndex += 1;
  }
  return units.filter((_unit, index) => !remove.has(index));
};

const unwrapDoubleBrackets = (units) => {
  const text = unitText(units);
  const remove = new Set();
  const regex = /\[\[([^\]]+)\]\]/g;
  let match;
  while ((match = regex.exec(text))) {
    remove.add(match.index);
    remove.add(match.index + 1);
    remove.add(match.index + match[0].length - 2);
    remove.add(match.index + match[0].length - 1);
  }
  return units.filter((_unit, index) => !remove.has(index));
};

const collapseWhitespace = (units) => {
  const collapsed = [];
  let index = 0;
  while (index < units.length) {
    if (!/\s/.test(units[index].character)) {
      collapsed.push(units[index]);
      index += 1;
      continue;
    }
    let mapped = null;
    while (units[index] && /\s/.test(units[index].character)) {
      if (!mapped && units[index].node) mapped = units[index];
      index += 1;
    }
    collapsed.push({ ...(mapped || syntheticSpace()), character: ' ' });
  }
  while (collapsed[0]?.character === ' ') collapsed.shift();
  while (collapsed[collapsed.length - 1]?.character === ' ') collapsed.pop();
  return collapsed;
};

const replacePipes = (units) => units.flatMap((unit) => (
  unit.character === '|'
    ? [syntheticSpace(), { ...unit, character: '·' }, syntheticSpace()]
    : [unit]
));

const canonicalizeUnits = (initial) => {
  let units = initial;
  units = removeUnitMatches(units, /\(\s*attr\(href\)\s*\)/gi);
  units = unwrapDoubleBrackets(units);
  units = removeUnitMatches(units, /\|\s*Reading Time:\s*\d+\s*minutes?\.?/gi);
  units = removeUnitMatches(units, /\bReading Time:\s*\d+\s*minutes?\.?/gi);
  units = collapseWhitespace(units);
  units = removeUnitMatches(units, /\bURL:\s*https?:\/\/\S+/gi);
  units = removeUnitMatches(units, /\bName:\s*/gi);
  units = replacePipes(units);
  units = collapseWhitespace(units);
  units = removeUnitMatches(units, /(?:^|(?:[.]|\s+·)\s*)Thought and Opinion\s*$/i);
  units = removeUnitMatches(units, /\s+·\s*$/g);
  return collapseWhitespace(units);
};

// Import cleanup and exact citation markup need individual source offsets.
const detailedSnapshot = root => {
  const source = [];
  visitSource(root, node => {
    if (!node) return source.push(syntheticSpace());
    const text = node.nodeValue;
    for (let i = 0; i < text.length; i++) {
      source.push({ character: text[i], node, start: i, end: i + 1 });
    }
  });
  const units = canonicalizeUnits(source);
  return { fullText: unitText(units), units };
};

export const canonicalArticleSnapshot = root => {
  const runs = [];
  let fullText = '';
  let space = false;
  let owner = null;

  // A collapsed space belongs to the first real whitespace in the gap.
  // Synthetic gaps count toward the ratio but never anchor a paragraph.
  visitSource(root, node => {
    if (!node) {
      space = true;
      return;
    }
    const text = node.nodeValue.replace(/\s+/g, ' ');
    if (text.startsWith(' ')) {
      space = true;
      owner ||= node;
    }
    const value = text.trim();
    if (!value) return;
    if (space && fullText) {
      if (owner) runs.push({ node: owner, start: fullText.length, end: fullText.length + 1 });
      fullText += ' ';
    }
    const start = fullText.length;
    fullText += value;
    runs.push({ node, start, end: fullText.length });
    space = text.endsWith(' ');
    owner = space ? node : null;
  });

  // Keep the importer's order of operations for sources with cleanup syntax.
  if (/attr\(href\)|\[\[|reading time:|url:|name:|\||thought and opinion|·$/i.test(fullText)) {
    const detailed = detailedSnapshot(root);
    runs.length = 0;
    detailed.units.forEach(({ node }, index) => {
      if (!node) return;
      const last = runs[runs.length - 1];
      if (last?.node === node && last.end === index) last.end++;
      else runs.push({ node, start: index, end: index + 1 });
    });
    fullText = detailed.fullText;
  }
  return { fullText, runs };
};

export const resolveExactArticlePassage = (fullText = '', anchor = null) => {
  if (!validAnchor(anchor)) return { status: 'malformed' };
  const source = String(fullText || '');
  const candidates = matchStarts(source, anchor.text).filter((start) => {
    const end = start + anchor.text.length;
    const prefix = anchor.prefix
      ? source.slice(Math.max(0, start - anchor.prefix.length), start)
      : '';
    const suffix = anchor.suffix ? source.slice(end, end + anchor.suffix.length) : '';
    return (!anchor.prefix || prefix === anchor.prefix)
      && (!anchor.suffix || suffix === anchor.suffix);
  });
  if (candidates.length === 1) {
    return { status: 'found', start: candidates[0], end: candidates[0] + anchor.text.length };
  }
  if (candidates.length > 1) {
    const exactOffset = candidates.filter((start) => start === anchor.startOffsetApprox);
    if (exactOffset.length === 1) {
      return { status: 'found', start: exactOffset[0], end: exactOffset[0] + anchor.text.length };
    }
    return { status: 'ambiguous' };
  }
  return { status: 'missing' };
};

export const markExactArticlePassage = (root, anchor) => {
  if (!root) return { status: 'missing' };
  const snapshot = detailedSnapshot(root);
  const resolved = resolveExactArticlePassage(snapshot.fullText, anchor);
  if (resolved.status !== 'found') return resolved;
  const segments = [];
  snapshot.units.slice(resolved.start, resolved.end).forEach((unit) => {
    if (!unit.node) return;
    const previous = segments[segments.length - 1];
    if (previous?.node === unit.node && previous.end === unit.start) {
      previous.end = unit.end;
    } else {
      segments.push({ node: unit.node, start: unit.start, end: unit.end });
    }
  });
  segments.reverse().forEach(({ node, start, end }) => {
    let target = node;
    if (start > 0) target = target.splitText(start);
    if (end - start < target.nodeValue.length) target.splitText(end - start);
    if (!target.parentNode) return;
    const span = target.ownerDocument.createElement('span');
    span.className = 'article-passage-return is-cited-passage';
    span.dataset.transientPassage = 'true';
    target.parentNode.replaceChild(span, target);
    span.appendChild(target);
  });
  return resolved;
};
