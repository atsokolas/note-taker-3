import { getEdition, listEditions } from '../../api/editions';
import { getEditionScope } from '../../system/authScopedSnapshotCache';
import { prepareRequest, takePrepared } from '../../utils/cache';
import { readEdition } from './editionReadingState';

const BACK_ISSUES = 30;

export const backIssuesOf = papers => papers
  .flatMap(paper => paper.issues.slice(0, -1).map(issue => ({ paper, issue })))
  .sort((left, right) => Date.parse(right.issue.windowStart) - Date.parse(left.issue.windowStart))
  .slice(0, BACK_ISSUES);

export const standPage = (params, view) => {
  if (params.get('power') === '1' || params.get('paper')) return 'newest';
  return params.get('open') || view === 'stand' ? 'covers' : 'front';
};

const pageKey = (id, open) => `editions:first-page:${getEditionScope()}:${id || ''}:${open || ''}`;
const load = async (id, open) => {
  if (id) return getEdition(id);
  const scope = getEditionScope();
  const list = open => listEditions({ limit: 500, open, backIssues: open === 'covers' ? BACK_ISSUES : undefined });
  const rows = await list(open);
  // One paper opens as its full run, even if this device last used the rack.
  if (open === 'covers' && scope === getEditionScope() && rows.length && rows.every(row => row.profile === rows[0].profile)) {
    return list('newest');
  }
  return rows;
};

// Only prepare the destination. A publisher read belongs to its cancellable reader.
export const prepareEditions = (id, params = new URLSearchParams()) => {
  const open = id ? undefined : standPage(params, readEdition('stand', 'view'));
  prepareRequest(pageKey(id, open), () => load(id, open));
};
export const readEditions = (id, open) => takePrepared(pageKey(id, open)) || load(id, open);
