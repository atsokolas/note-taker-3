import React from 'react';
import { Link } from 'react-router-dom';
import { issueLine, WATCH_STATUS, windowLine } from '../../pages/editionModel';
import { isQuestion } from './ClosingQuestion';
import { editionIssuePath } from './editionReadingState';

const keyed = line => line.trim().toLowerCase();

// The run is oldest first. Only link to an issue that actually printed the watch.
export function Revisit({ issue, paper }) {
  const updates = issue.followUps || [];
  const questions = (issue.watchNext || []).filter(isQuestion);
  if (!updates.length && !questions.length) return null;
  const printed = new Map();
  const run = paper?.issues || [];
  const place = run.findIndex(row => row._id === issue._id);
  for (let index = 0; index < place; index++) {
    const row = run[index];
    if (!row._id || row.profile !== issue.profile) continue;
    for (const line of row.watchNext || []) printed.set(keyed(line), row);
  }
  const lines = new Map(updates.map(update => [keyed(update.watch), update]));
  for (const watch of questions) {
    const key = keyed(watch);
    if (printed.has(key) && !lines.has(key)) lines.set(key, { watch });
  }
  if (!lines.size) return null;
  const groups = new Map();
  lines.forEach((line, key) => {
    const source = printed.get(key);
    if (!groups.has(source)) groups.set(source, []);
    groups.get(source).push(line);
  });
  return (
    <aside className="edition-since" aria-label="Revisiting an idea">
      <div className="press-label">Revisiting an idea</div>
      {[...groups].map(([source, entries]) => (
        <div key={source?._id || 'unlinked'}>
          {source && (
            <h2>
              <Link to={editionIssuePath(source._id)}>
                Since {issueLine({ ...source, issueLabel: paper.issueLabel }) || windowLine(source) || 'an earlier issue'}
              </Link>
            </h2>
          )}
          <ul>
            {entries.map(({ watch, status, note }) => (
              <li key={watch}>
                {status && <span className={`reading-status reading-status--${status}`}>{WATCH_STATUS[status]}</span>}
                {watch}
                {note ? <small>{note}</small> : null}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </aside>
  );
}
