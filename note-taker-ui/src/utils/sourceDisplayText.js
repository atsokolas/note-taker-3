const clean = (value = '') => String(value || '').trim();

const decodeBasicEntities = (value = '') => String(value || '')
  .replace(/&lt;/gi, '<')
  .replace(/&gt;/gi, '>')
  .replace(/&nbsp;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&quot;/gi, '"')
  .replace(/&#39;/gi, "'");

const removeArtifacts = value => decodeBasicEntities(value)
  .replace(/\(\s*attr\(href\)\s*\)/gi, '')
  .replace(/\[\[([^\]]+)\]\]/g, '$1')
  .replace(/\|\s*Reading Time:\s*\d+\s*minutes?\.?/gi, '')
  .replace(/\bReading Time:\s*\d+\s*minutes?\.?/gi, '')
  .replace(/[ \t]{2,}/g, ' ');

export const cleanImportedText = value => removeArtifacts(value).replace(/\s+/g, ' ').trim();

export const cleanSourceTextForDisplay = (value = '') => {
  const withoutTemplateArtifacts = cleanImportedText(
    String(value || '')
      .replace(/<\/(p|div|li|br)>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\bURL:\s*https?:\/\/\S+/gi, '')
    .replace(/\bName:\s*/gi, '')
    .replace(/\s*\|\s*/g, ' · ')
    .replace(/\s+/g, ' ')
    .trim();

  return clean(withoutTemplateArtifacts)
    .replace(/(?:^|(?:[.]|\s+·)\s*)Thought and Opinion\s*$/i, '')
    .replace(/\s+·\s*$/g, '')
    .trim();
};

const IMPORT_SCAFFOLD_LINE = /^(?:URL:\s*https?:\/\/\S+|Reading Time:\s*\d+\s*minutes?\.?|Thought and Opinion|Read Caption)$/i;

export const cleanImportedArticleDocument = root => {
  // Most pages have neither import labels nor double-escaped entities.
  const text = root.textContent;
  if (/URL:|Reading Time:|Thought and Opinion|Read Caption/i.test(text)) {
    for (const node of root.querySelectorAll('p, div, li')) {
      if (IMPORT_SCAFFOLD_LINE.test(clean(node.textContent))) node.remove();
    }
  }
  const artifacts = /&|\[\[|attr\(href\)|Reading Time:|[ \t]{2}/i;
  if (!artifacts.test(text)) return;
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (artifacts.test(node.nodeValue)) node.nodeValue = removeArtifacts(node.nodeValue);
  }
};

/**
 * What to call a source that never said its name: the site it came from, or
 * plainly "Untitled". The old fallback, "Untitled source", was the database
 * talking.
 */
export const sourceTitle = (source) => {
  const title = String(source?.title || '').replace(/\s+/g, ' ').trim();
  if (title) return title;
  const url = String(source?.url || '').trim();
  if (!/^https?:\/\//i.test(url)) return 'Untitled';
  try {
    return new URL(url).hostname.replace(/^www\./, '') || 'Untitled';
  } catch (_error) {
    return 'Untitled';
  }
};
