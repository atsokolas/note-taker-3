// Where you are in an Edition and what you were writing beside it, the same on every device.
import { currentAccountId, scopedKey } from '../../utils/browserScope';
import { keep, readKept, useReaderState } from '../../utils/readerState';
const kept = (issueId, kind) => [`edition.${issueId}.${kind}`, null, scopedKey(`noeis:edition:${issueId}:${kind}`)];
export const readEdition = (issueId, kind) => currentAccountId() ? readKept(...kept(issueId, kind)) : null;
export const keepEdition = (issueId, kind, value) => { if (currentAccountId()) keep(kept(issueId, kind)[0], value); };
export const useEdition = (issueId, kind) => useReaderState(...kept(issueId, kind));
export const findingAnchor = (id) => `edition-item-${id}`;
export const findingSourceAnchor = (id) => `${findingAnchor(id)}-source`;
export const findingHash = (id) => `#${encodeURIComponent(findingAnchor(id))}`;
export const editionIssuePath = (id) => `/editions/${encodeURIComponent(id)}`;
export const editionFindingPath = (issueId, itemId) => `${editionIssuePath(issueId)}${findingHash(itemId)}`;
export const FINDING_LIMIT = 'What it doesn’t show';
export const editionClip = (item, issueId, credit, excerpt) => {
  const text = (excerpt ?? item.finding)?.trim();
  if (!text || !issueId) return '';
  const limit = excerpt == null && item.boundary?.trim();
  const href = `${window.location.origin}${editionFindingPath(issueId, item.itemId)}`;
  return [item.plain || item.title, text, limit && `${FINDING_LIMIT}\n${limit}`, [credit, href].filter(Boolean).join('\n')]
    .filter(Boolean).join('\n\n');
};
// Findings are stacked in document order. Locate the first one still
// crossing the reading line, clamping to the last one below the article.
export const readingPosition = root => {
  const rows = root?.querySelectorAll('[data-reading-item]');
  if (!rows?.length) return undefined;
  let first = 0;
  let last = rows.length - 1;
  while (first < last) {
    const middle = Math.floor((first + last) / 2);
    if (rows[middle].getBoundingClientRect().bottom > 160) last = middle;
    else first = middle + 1;
  }
  return rows[first];
};
