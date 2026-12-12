import React, { useState } from 'react';
import { sourceTitle } from '../../utils/sourceDisplayText';
import { sourceLabel } from './libraryColumnModel';

export const sourceDestination = (target) => {
  if (target?.highlightId) return {
    highlightId: target.highlightId,
    thought: target.kind === 'thought'
  };
  if (target?.kind === 'body') return { passageQuery: target.query };
  return {};
};

export default function LibrarySourcePeek({ row, onRead, onPlace, onMove, onClose }) {
  const { _id } = row;
  const [receipt, setReceipt] = useState(null);
  const [busy, setBusy] = useState(false);
  const target = row.match?.kind === 'body' || row.match?.highlightId ? row.match : row.trace;
  const marked = target?.highlightId;
  const thought = target?.kind === 'thought' ? target.text : '';
  const passage = marked
    ? target.passage || target.anchor?.text || (!thought && target.text)
    : target?.kind === 'body' ? target.text : row.readingState?.anchor?.text || row.opening;
  // Only a deliberate search or mark outranks the reader's latest saved place.
  const destination = marked || target?.kind === 'body'
    ? sourceDestination(target)
    : { resumeReading: true };
  const label = sourceLabel(row);
  const place = async (next) => {
    setBusy(true);
    try {
      await onPlace(row._id, next);
      setReceipt(
        receipt?.previous === next ? null : { previous: row.placement, next }
      );
    } catch (_) {
      setReceipt({ error: 'That did not move. Please retry.' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <aside className="library-catalogue-preview" id={`peek-${_id}`} tabIndex={-1} aria-labelledby={`peek-title-${_id}`}>
      <header>
        <span className="library-row-label">Source preview</span>
        <button type="button" className="library-peek-trigger" onClick={onClose}>Close preview</button>
      </header>
      <h2 id={`peek-title-${_id}`}>{sourceTitle(row)}</h2>
      {label ? <p className="library-source-meta">{label}</p> : null}
      {passage ? <blockquote>{passage}</blockquote> : !marked ? (
        <p>Open the original to read it.</p>
      ) : null}
      {thought ? (
        <p className="library-peek-thought">
          <span>Your thought</span>
          {thought}
        </p>
      ) : null}
      <div className="library-peek-actions">
        <button onClick={() => onRead(row, destination)}>
          {marked ? 'Open mark →' : passage ? 'Read from here →' : 'Details →'}
        </button>
        <button disabled={busy} onClick={() => place('later')}>
          Nightstand
        </button>
        <button onClick={() => onMove(row)}>File on a shelf…</button>
      </div>
      {receipt ? (
        <p className="library-placement-receipt" role="status">
          {receipt.error ||
            (receipt.next === 'later'
              ? 'On your nightstand. Still in your collection.'
              : 'Back in your collection.')}
          {!receipt.error ? (
            <button
              disabled={busy}
              onClick={() => place(receipt.previous || 'stream')}
            >
              Undo
            </button>
          ) : null}
        </p>
      ) : null}
    </aside>
  );
}
