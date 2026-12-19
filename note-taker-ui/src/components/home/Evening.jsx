import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import FirstReading from './FirstReading';
import { ReadingDrag, ReadingRow, ReadingSection, useReadingActions } from '../library/ReadingDrag';
import { duration, eveningChoices, readPath } from '../library/readingModel';
import { ReadingItemMove } from '../library/ReadingMove';
import { readingSections } from '../library/LibraryLinks';

const lines = (count, draw) => Array.from({ length: count }, (_, i) => draw(i / count, i));

// The two sides of an open book meet at the reflection of the moon.
const ridge = (right, t) => right
  ? `M0 ${132 + 82*t} C206 ${144 + 82*t} 190 ${50 + 145*t} 350 ${153 + 50*t} Q440 ${197 + 6*t} 560 208`
  : `M0 ${121 + 80*t} C155 ${39 + 146*t} 225 ${218 - 4*t} 365 ${187 + 16*t} Q470 ${153 + 39*t} 560 208`;

const landscape = (
  <svg className="evening__sky" viewBox="0 0 1120 251" aria-hidden="true">
    {lines(72, (_, i) => <circle key={i} cx={(i * 347) % 1120} cy={12 + (i * i * 23) % 137} r={0.5 + (i % 5)/5} opacity=".62" fill="var(--noeis-ink)" />)}
    <path d="M552 50A42 42 0 1 0 602 99A39 39 0 0 1 552 50Z" fill="var(--noeis-thread)" />
    {[false, true].map(right => (
      <g key={String(right)} transform={right ? 'translate(1120 0) scale(-1 1)' : undefined} fill="none">
        {lines(23, (t, i) => <path key={i} stroke={right ? 'var(--noeis-action)' : 'currentColor'} opacity={0.25+t*.4}
          d={`M0 ${61+112*t} C175 ${38+140*t} 160 ${134+57*t} 277 ${138+46*t} S450 ${142+25*t} 560 ${184+11*t}`} />)}
        <path d={ridge(right, 0) + ' V222H0Z'} fill="var(--noeis-canvas)" />
        {lines(19, (t, i) => <path key={i} stroke={right ? 'currentColor' : 'var(--noeis-action)'} opacity={.9-.6*t} d={ridge(right, t)} />)}
      </g>
    ))}
    {lines(11, (t, i) => <g key={i} transform={`translate(560 ${211+i*3.75})`}>
      <path d={`M${-515*(1-t)} 0h${1030*(1-t)}`} stroke="currentColor" opacity=".38" strokeDasharray="34 7 11 4 56 12" />
      <path d={`M${-6 - (i*7)%25} 0h${11+(i*17)%36}`} stroke="var(--noeis-thread)" opacity={1-t*.65} />
    </g>)}
  </svg>
);

function Choice({ item, lane, rows, alternate, onSwap, refresh, drop }) {
  const section = readingSections[lane];
  const started = item.ratio > 0 || item.book;
  return <ReadingRow featured className="evening__choice" item={item} lane={lane}
    index={rows.indexOf(item)} count={rows.length} drop={drop}>
    <div className="reading-line">
      <Link to={'/library#' + section.id}>{alternate ? 'Also in ' : ''}{section.label}</Link>
      <span>{duration(item)}</span>
    </div>
    <h3><Link to={readPath(item)} state={{ resumeReading: true }}>{item.title}</Link></h3>
    <div className="reading-line"><span>{item.writer?.name || item.by}</span>
      {item.writer && <span>No. {item.writer.current.number} of {item.writer.count}</span>}
      {item.ratio > 0 && <span>{Math.round(item.ratio * 100)}% through</span>}
    </div>
    <div className="reading-line">
      <Link to={readPath(item)} state={{ resumeReading: true }}>{started ? 'Resume reading' : 'Start reading'}</Link>
      <ReadingItemMove item={item} current={section} onMoved={refresh} />
      {onSwap && <button type="button" onClick={onSwap}>Show another</button>}
    </div>
  </ReadingRow>;
}

const lanes = ['reading', 'next'];
// Keep edge scrolling clear of the pinned drop target below the navigation.
const edgeScroll = { threshold: { x: 0, y: 0.05 } };

function HomeRows({ rows, lane, first, next, arranging, drop, refresh }) {
  const section = readingSections[lane];
  // Keep the original index even when a later title is featured.
  const remaining = rows.map((item, index) => item !== first && item !== next && (
    <ReadingRow key={item.id} className="reading-line" item={item} lane={lane}
      index={index} count={rows.length} drop={drop}>
      <Link to={readPath(item)} state={{ resumeReading: true }}>
        <span>{item.title}</span><span>{item.book ? 'Book' : item.by}</span><span>{duration(item)}</span>
      </Link>
      <ReadingItemMove item={item} current={section} onMoved={refresh} />
    </ReadingRow>
  ));
  if (arranging) return <ReadingSection lane={lane} className="evening__open">
    <h3 id={section.id}>{section.label}</h3>
    {rows.length ? <ol>{remaining}</ol> : <p className="reading-hint">Drag an article here.</p>}
  </ReadingSection>;
  if (!remaining.some(Boolean)) return null;
  const heading = lane === 'reading' ? 'Also reading'
    : next || first === rows[0] ? 'Also up next' : section.label;
  return <div className="evening__open">
    <h3>{heading}</h3>
    <ol>{remaining}</ol>
  </div>;
}

export default function Evening({ shortReads }) {
  const [time, setTime] = useState(null);
  const [choice, choose] = useState(0);
  const [arranging, arrange] = useState(false);
  const { list, failed, refresh, busy, message, say, drop } = useReadingActions(() => {
    setTime(null);
    choose(0);
  });
  // A saved reading list takes priority even if Home still has an empty snapshot.
  if (shortReads && !list?.reading.length && !list?.next.length && !list?.saw.length) {
    return <FirstReading reads={shortReads} />;
  }
  const budget = time ?? (list?.hasOrder ? 'order' : 20);
  const [first, ...others] = list && !arranging ? eveningChoices(list, budget) : [];
  const next = others.length ? others[choice % others.length] : null;
  const lead = list?.reading.length ? 'reading' : 'next';
  const shortcut = lead === 'reading' && list.next.length && !next ? readingSections.next : readingSections.saw;
  const canArrange = list && list.reading.length + list.next.length > 1;
  const actions = { drop, refresh };

  return <section className="evening" aria-label="Continue reading">
    <div className="reading-line evening__header">
      <h2>This evening</h2>
      <div className="reading-line">
        {(arranging || canArrange) && <button type="button" aria-expanded={arranging}
          onClick={() => { arrange(!arranging); say(''); }}>{arranging ? 'Done' : 'Reorder'}</button>}
        {first && <select aria-label="Reading time" value={budget} onChange={e => { setTime(e.target.value); choose(0); }}>
          {list.hasOrder && <option value="order">My order</option>}
          {[10, 20, 30, 45, 60].map(time => <option key={time} value={time}>About {time} minutes</option>)}
        </select>}
      </div>
    </div>
    {!arranging && landscape}
    <ReadingDrag drop={drop} autoScroll={edgeScroll}>
      <div aria-busy={busy} inert={busy}>
        {first && <div className="evening__targets">
          {lanes.map(lane => (
            <ReadingSection key={lane} lane={lane} className="evening__target" duringDrag>
              <span id={readingSections[lane].id}>Move to {readingSections[lane].label}</span>
            </ReadingSection>
          ))}
        </div>}
        {first && <div className="evening__pair">
          <Choice key={first.id} item={first} lane={lead} rows={list[lead]} {...actions} />
          {next && <Choice key={next.id} item={next} lane="next" rows={list.next} alternate={lead === 'next'}
            onSwap={others.length > 1 ? () => choose(choice + 1) : null} {...actions} />}
        </div>}
        {list && lanes.map(lane => (
          <HomeRows key={lane} lane={lane} rows={list[lane]} first={first} next={next} arranging={arranging} {...actions} />
        ))}
      </div>
    </ReadingDrag>
    <div className="evening__receipt" role="status">{busy ? 'Saving…' : message}</div>
    <div className="reading-line evening__foot">
      <Link to="/library">Browse Library</Link>
      <Link to="/library/import">Import</Link>
      {failed ? <button type="button" onClick={refresh}>Couldn’t load Reading. Retry</button>
        : list && !arranging && !first && !list.saw.length ? <Link to="/library">Add a link</Link>
        : list && !arranging && <Link to={'/library#' + shortcut.id}>View {shortcut.label}</Link>}
    </div>
  </section>;
}
