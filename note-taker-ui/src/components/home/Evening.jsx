import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import RouteLoadingFallback from '../../layout/RouteLoadingFallback';
import FirstReading from './FirstReading';
import { QueuePin, QueueUndo, ReadingDrag, ReadingRow, ReadingSection, useReadingActions } from '../library/ReadingDrag';
import { duration, eveningChoices, readingLink } from '../library/readingModel';
import { prepareReadingPlace } from '../../api/articleReadingState';
import { prepareRoom } from '../../navigation/roomModules';
import { ReadingItemMove } from '../library/ReadingMove';
import { readingSections } from '../library/LibraryLinks';
import lake from './lake.avif';
import phoneLake from './lake-phone.avif';

const previewSize = 4;
const upNextPath = '/library#' + readingSections.next.id;
const passageLimit = 180;
const lanes = ['reading', 'next'];
// Keep edge scrolling clear of the pinned drop target below the navigation.
const edgeScroll = { threshold: { x: 0, y: 0.05 } };

const byline = ({ writer, by }) => writer ? `${writer.name}, No. ${writer.current.number} of ${writer.count}` : by;

function RemoveFromQueue({ item, queue, label = false }) {
  return <button type="button" className="evening__remove"
    aria-label={'Remove ' + item.title + ' from Up next'}
    title="Remove from Up next and keep in Library"
    onClick={() => queue.remove(item)}>
    {label ? 'Remove' : <span aria-hidden="true">×</span>}
  </button>;
}

function Choice({ item, lane, rows, kept, refresh, drop, queue }) {
  const section = readingSections[lane];
  const started = item.ratio > 0 || item.book;
  const resumeArticle = lane === 'reading' && item.ratio > 0 && !item.book && item.id !== item.writer?._id;
  // The featured continuation is the one place touch readers cannot hover.
  // Warm only its read-only place, not the article endpoint that logs a visit.
  useEffect(() => {
    if (!resumeArticle || navigator.connection?.saveData || navigator.onLine === false) return;
    prepareRoom('/library');
    return prepareReadingPlace(item.id);
  }, [item.id, resumeArticle]);
  const time = duration(item);
  const author = byline(item);
  const passage = kept?.find(mark =>
    mark.kind === 'mark' && mark.articleId === item.id && mark.text && mark.text.length <= passageLimit
  );
  return <ReadingRow as="div" featured className="evening__choice" item={item} lane={lane}
    index={0} count={rows.length} drop={drop}>
    <div className="evening__label">
      <Link to={'/library#' + section.id}>{section.label}</Link>
      {lane === 'next' && <QueuePin item={item} queue={queue} />}
      <span className="evening__actions">
        <ReadingItemMove item={item} current={section} onMoved={refresh} />
        {lane === 'next' && <RemoveFromQueue item={item} queue={queue} />}
      </span>
    </div>
    <h3><Link {...readingLink(item)}>{item.title}</Link></h3>
    <div className="reading-line">
      {author && <span>{author}</span>}
      {item.ratio > 0 && <span className="evening__progress">
        <span className={time ? 'sr-only' : undefined}>{Math.round(item.ratio * 100)}% through</span>
        <progress aria-hidden="true" value={item.ratio} />
      </span>}
      {time && <span>{time}</span>}
    </div>
    {passage && <blockquote><q>{passage.text}</q></blockquote>}
    <Link className="evening__resume" {...readingLink(item)}>
      {started ? 'Resume reading' : 'Start reading'} <span aria-hidden="true">→</span>
    </Link>
  </ReadingRow>;
}

function HomeRows({ lane, rows, first, next, arranging, drop, refresh, queue }) {
  const section = readingSections[lane];
  const row = (item, index) => {
    const pinned = lane === 'next' && queue.fixed.has(item.id);
    const details = [!arranging && pinned && 'Pinned', byline(item), duration(item)].filter(Boolean).join(' · ');
    const Title = item === next ? 'h4' : 'span';
    return <ReadingRow key={item.id} className="reading-line" item={item} lane={lane}
      index={index} count={rows.length} featured={item === next} drop={drop}>
      <Link {...readingLink(item)}>
        <Title>{item.title}</Title>
        {details && <small>{details}</small>}
      </Link>
      {arranging ? <span className="evening__actions">
        {lane === 'next' && <QueuePin item={item} queue={queue} />}
        <ReadingItemMove item={item} current={section} onMoved={refresh} />
        {lane === 'next' && <RemoveFromQueue item={item} queue={queue} label />}
      </span> : lane === 'next' && <RemoveFromQueue item={item} queue={queue} />}
    </ReadingRow>;
  };
  if (arranging) return <ReadingSection lane={lane} className="evening__open">
    <h3 id={section.id}>{section.label}</h3>
    {rows.length ? <ol>{rows.map(row)}</ol> : <p className="reading-hint">Drag an article here.</p>}
  </ReadingSection>;

  // Show the time pick first, but drag against the saved order, including offscreen rows.
  const visible = next ? [row(next, rows.indexOf(next))] : [];
  for (const [index, item] of rows.entries()) {
    if (visible.length === previewSize) break;
    if (item !== first && item !== next) visible.push(row(item, index));
  }
  if (!visible.length) return null;
  return <ol className="evening__grid">{visible}</ol>;
}

export default function Evening({ shortReads, kept, children }) {
  const [time, setTime] = useState(null);
  const [choice, choose] = useState(0);
  const [arranging, arrange] = useState(false);
  const { list, failed, refresh, busy, message, say, drop, queue } = useReadingActions(() => {
    setTime(null);
    choose(0);
  });
  // A saved reading list takes priority even if Home still has an empty snapshot.
  if (shortReads && !queue.removed && !list?.reading.length && !list?.next.length && !list?.saw.length) {
    return <>{children}<FirstReading reads={shortReads} /></>;
  }
  const budget = time ?? (list?.hasOrder ? 'order' : 20);
  const [first, ...others] = list && !arranging ? eveningChoices(list, budget) : [];
  const next = others.length ? others[choice % others.length] : null;
  const lead = list?.reading.length ? 'reading' : 'next';
  const queued = first ? list.next.length - (lead === 'next' ? 1 : 0) : 0;
  const alsoReading = list?.reading.length > 1;
  const heading = queued ? <Link to={upNextPath}>{readingSections.next.label}</Link> : 'Also reading';
  const inbox = <Link to={'/library#' + readingSections.saw.id}>View Inbox <span aria-hidden="true">→</span></Link>;
  const actions = { drop, refresh, queue };

  return <section className="evening" aria-label="Continue reading" data-editing={arranging || undefined}>
    <div className="reading-line evening__header">
      <h2>This evening</h2>
      {first && <select aria-label="Reading time" value={budget} onChange={e => { setTime(e.target.value); choose(0); }}>
        {list.hasOrder && <option value="order">My order</option>}
        {[10, 20, 30, 45, 60].map(time => <option key={time} value={time}>{time} min</option>)}
      </select>}
    </div>
    {!list && !failed && <RouteLoadingFallback label="Opening your reading list" />}
    {first && <picture>
      <source media="(max-width: 600px)" srcSet={phoneLake} />
      <img className="evening__sky" src={lake} width="1002" height="223" alt="" />
    </picture>}
    {list && <ReadingDrag drop={drop} autoScroll={edgeScroll}>
      <div className="evening__page" aria-busy={busy} inert={busy}>
        {first && <div className="evening__targets">
          {lanes.map(lane => (
            <ReadingSection key={lane} lane={lane} className="evening__target" duringDrag>
              <span id={readingSections[lane].id}>Move to {readingSections[lane].label}</span>
            </ReadingSection>
          ))}
        </div>}
        {first && <Choice key={first.id} item={first} lane={lead} rows={list[lead]} kept={kept} {...actions} />}
        {(arranging || queued > 0 || alsoReading) && <div className="reading-line evening__queue">
          <h3>{arranging ? 'Reading order' : heading}</h3>
          <button type="button" aria-expanded={arranging} onClick={() => { arrange(!arranging); say(''); }}>
            {arranging ? 'Done' : 'Edit'}
          </button>
        </div>}
        {queue.removed ? <div className="queue-undo">
          <span>“{queue.removed.item.title}” is still in Library.</span>
          <button type="button" onClick={queue.addBack}>Add back</button>
        </div> : <QueueUndo queue={queue} />}
        {arranging ? lanes.map(lane => (
          <HomeRows key={lane} lane={lane} rows={list[lane]} arranging {...actions} />
        )) : first && <>
          {queued > 0 && <HomeRows lane="next" rows={list.next} first={first} next={next} {...actions} />}
          {alsoReading && queued > 0 && <h3>Also reading</h3>}
          {alsoReading && <HomeRows lane="reading" rows={list.reading} first={first} {...actions} />}
          <div className="reading-line evening__links">
            {inbox}
            {(queued > previewSize || (queued > 0 && !next)) && <Link to={upNextPath}>View Up next</Link>}
            {others.length > 1 && <button type="button" onClick={() => choose(choice + 1)}>Show another</button>}
          </div>
        </>}
      </div>
    </ReadingDrag>}
    <div className="evening__receipt" role="status">{busy ? 'Saving…' : message}</div>
    <div className="reading-line evening__foot">
      <Link to="/library">Browse Library</Link>
      <Link to="/library/import">Import</Link>
      {children}
      {failed && <button type="button" onClick={refresh}>Couldn’t load Reading. Retry</button>}
      {list && !failed && !arranging && !first && (list.saw.length ? inbox : <Link to="/library">Add a link</Link>)}
    </div>
  </section>;
}
