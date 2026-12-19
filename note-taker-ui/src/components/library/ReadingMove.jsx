import React, { useEffect, useState } from 'react';
import { setArticlePlacement } from '../../api/articles';
import { openPiece } from '../../api/writers';
import { readingSections } from './LibraryLinks';

const destinations = [readingSections.next, readingSections.reading, readingSections.saw];

// A writer occupies one queue position, but the decision belongs to the essay.
export function ReadingItemMove({ item, current, onMoved }) {
  if (item.book) return null;
  const { id, writer } = item;
  const move = async placement => {
    const articleId = writer && id === writer._id
      ? writer.current.articleId || await openPiece(id, writer.current.index)
      : id;
    await setArticlePlacement(articleId, placement);
    onMoved?.();
  };
  return <ReadingMove key={id} title={item.title} current={current} onMove={move} />;
}

export default function ReadingMove({ title, current, placement, onMove }) {
  const saved = destinations.find(item => item.placement === placement);
  const [busy, setBusy] = useState(false);
  const [moved, setMoved] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!moved) return undefined;
    const timer = setTimeout(() => setMoved(''), 2400);
    return () => clearTimeout(timer);
  }, [moved]);

  const move = async event => {
    const destination = destinations.find(item => item.placement === event.target.value);
    if (!destination || busy) return;
    setBusy(true);
    setMoved('');
    setFailed(false);
    try {
      await onMove(destination.placement);
      setMoved(destination.label);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return <span className="reading-move" data-reader-control>
    <select aria-label={'Move ' + title + ' to a reading list'} value="" onChange={move} disabled={busy}>
      <option value="" disabled>{busy ? 'Saving…' : failed ? 'Retry move' : moved || saved?.label || 'Move to…'}</option>
      {destinations.filter(item => item !== current && item !== saved).map(item => (
        <option key={item.id} value={item.placement}>{item.label}</option>
      ))}
    </select>
    <span className="sr-only" role="status">{failed ? 'Could not move this article. Try again.' : moved && 'Moved to ' + moved}</span>
  </span>;
}
