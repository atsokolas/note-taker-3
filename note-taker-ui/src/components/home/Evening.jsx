import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { duration, eveningChoices, readPath, useReading } from '../library/readingModel';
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

function Choice({ item, resume, alternate, onSwap, refresh }) {
  const section = resume ? readingSections.reading : readingSections.next;
  const started = item.ratio > 0 || item.book;
  return <div className="evening__choice">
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
  </div>;
}

export default function Evening() {
  const { list, failed, refresh } = useReading();
  const [time, setTime] = useState(null);
  const budget = time ?? (list?.hasOrder ? 'order' : 20);
  const [choice, choose] = useState(0);
  const [first, ...others] = list ? eveningChoices(list, budget) : [];
  const next = others.length ? others[choice % others.length] : null;
  const resume = list?.reading.length > 0;
  const shortcut = resume && list.next.length && !next ? readingSections.next : readingSections.saw;
  return <section className="evening" aria-label="Continue reading">
    <div className="reading-line">
      <h2>This evening</h2>
      {first && <select aria-label="Reading time" value={budget} onChange={e => { setTime(e.target.value); choose(0); }}>
        {list.hasOrder && <option value="order">My order</option>}
        {[10, 20, 30, 45, 60].map(time => <option key={time} value={time}>About {time} minutes</option>)}
      </select>}
    </div>
    {landscape}
    {first && <div className="evening__pair">
      <Choice item={first} refresh={refresh} resume={resume} />
      {next && <Choice item={next} refresh={refresh} alternate={!resume} onSwap={others.length > 1 ? () => choose(choice + 1) : null} />}
    </div>}
    {list?.reading.length > 1 && <div className="evening__open">
      <h3>Also reading</h3>
      {list.reading.slice(1).map(item => (
        <div className="reading-line" key={item.id}>
          <Link to={readPath(item)} state={{ resumeReading: true }}>
            <span>{item.title}</span><span>{item.book ? 'Book' : item.by}</span><span>{duration(item)}</span>
          </Link>
          <ReadingItemMove item={item} current={readingSections.reading} onMoved={refresh} />
        </div>
      ))}
    </div>}
    <div className="reading-line evening__foot">
      <Link to="/library">Browse Library</Link>
      {failed ? <button type="button" onClick={refresh}>Couldn’t load Reading. Retry</button>
        : list && !first && !list.saw.length ? <Link to="/library">Add a link</Link>
        : list && <Link to={'/library#' + shortcut.id}>View {shortcut.label}</Link>}
    </div>
  </section>;
}
