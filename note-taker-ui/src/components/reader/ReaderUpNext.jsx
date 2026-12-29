import React, { useLayoutEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { readingSections } from '../library/LibraryLinks';
import { duration, readingLink, useReading } from '../library/readingModel';

export default function ReaderUpNext({ articleId }) {
  const { list, failed, refresh } = useReading({ preview: true });
  const { state } = useLocation();
  // Short pieces can stay queued. Carry only this run of Read next clicks
  // through browser history so it never loops back or edits the saved order.
  const seen = new Set(state?.readingTrail);
  seen.add(articleId);
  const item = list?.next.find(row => !seen.has(row.id) && !seen.has(row.writer?.current?.articleId));
  const link = item && readingLink(item);
  const section = useRef(null);
  const next = useRef(null);
  useLayoutEffect(() => {
    if (!failed && document.activeElement === section.current) next.current?.focus({ preventScroll: true });
  }, [failed]);
  const by = item?.writer?.name || item?.by;
  const time = item && duration(item);
  const { id, label } = readingSections.next;
  return <section ref={section} tabIndex={-1} className="reader-up-next" aria-label={label} data-reader-control>
    <div className="reader-up-next__label">
      <svg width="14" height="18" viewBox="0 0 14 18" aria-hidden="true">
        <path fill="currentColor" d="M1 0h12v18l-6-4-6 4z" />
      </svg>
      {label}
    </div>
    {failed ? <div role="status">Couldn’t refresh Up next. <button type="button" onClick={() => {
      section.current.focus({ preventScroll: true });
      refresh();
    }}>Try again</button></div>
      : !list ? <span role="status">Loading your queue…</span>
      : !item ? <span>Nothing else in Up next.</span>
      : <div className="reader-up-next__row">
        <div>
          <h2>{item.title || 'Untitled'}</h2>
          {(by || time) && <div className="reader-up-next__by">
            {by}{by && time && <span aria-hidden="true"> · </span>}{time && <span>{time}</span>}
          </div>}
        </div>
        <div className="reader-up-next__links">
          <Link ref={next} {...link} state={{ ...link.state, readingTrail: [...seen] }} aria-label={'Read next, ' + (item.title || 'Untitled')}>
            Read next <span aria-hidden="true">→</span>
          </Link>
          <Link to={'/library#' + id}>View queue</Link>
        </div>
      </div>}
  </section>;
}
