import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { saveEditionItemLater } from '../../api/editions';
import { readingSections } from '../library/LibraryLinks';

export const upNextPath = '/library#' + readingSections.next.id;
export const UP_NEXT = readingSections.next.label;

/* Once it is there, the button becomes the way to it. */
export const InUpNext = () => <Link className="edition-up-next is-added" to={upNextPath}>✓ In {UP_NEXT}</Link>;

/**
 * Put a finding's source in Up next from wherever it is printed: the front
 * page, the newsstand, a column. The agent's why goes with it as the reason.
 */
export default function UpNext({ editionId, item, onSaved }) {
  /* A refreshed stand can put another finding in the same spot: start over. */
  return <UpNextButton key={`${editionId}:${item.itemId}:${item.readerStatus}`} editionId={editionId} item={item} onSaved={onSaved} />;
}

function UpNextButton({ editionId, item, onSaved }) {
  const [state, setState] = useState(item.readerStatus === 'later' ? 'added' : '');
  if (state === 'added') return <InUpNext />;
  const add = async () => {
    setState('adding');
    try {
      const result = await saveEditionItemLater(editionId, item.itemId);
      if (result.articleId) onSaved?.(item, result);
      setState(result.placed ? 'added' : 'failed');
    } catch {
      setState('failed');
    }
  };
  return (
    <button type="button" className="edition-up-next" disabled={state === 'adding'} onClick={add} aria-label={`Add “${item.plain || item.title}” to ${UP_NEXT}`}>
      {state === 'adding' ? 'Adding…' : state === 'failed' ? 'Didn’t add. Try again' : `+ ${UP_NEXT}`}
    </button>
  );
}
