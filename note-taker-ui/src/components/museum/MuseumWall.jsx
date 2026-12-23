import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import MuseumTree from './MuseumTree';
import {
  arrivedIn, atThePassage, frameOf, lanesOf, lineageOf, museumPath, reviewedLine, roomHeading, standsOn, tagOf, wallTitle
} from './museumModel';

// How far below a plate's top rule its node sits: level with the first line of its words.
const NODE = 30;

export const Frame = ({ piece }) => {
  const { text, maxim, quoted, size, fit } = frameOf(piece);
  const Words = quoted && !maxim ? 'q' : 'span';
  return (
    <span className="museum-frame">
      <Words className={`${maxim ? 'museum-maxim' : 'museum-passage'}${quoted ? '' : ' is-title'}`} style={{ '--size': `${size}px`, '--fit': fit }}>{text}</Words>
    </span>
  );
};

const byline = (piece, name) => (piece.own ? name || 'You' : piece.author || 'Unattributed');

/*
 * The wall: a catalogue whose list of plates is also a family tree.
 *
 * Plates hang in the owner's order, each dated by the year it arrived, with a
 * tree beside them joining every piece to what it led to. Touching a plate
 * inks its lineage back through the years. Opening one unfolds its catalogue
 * spread in place, the passage on the left page and the entry on the right,
 * so the tree still shows where it stands. Printing gives the catalogue.
 */
export default function MuseumWall({ museum, portrait = false, returnLink, open = '', onOpen, ownerActions = null, head = null, children = null }) {
  const { name, intro, handle, pieces = [], retired = [] } = museum;
  const [trace, setTrace] = useState(false);
  const story = portrait && !trace && !open;
  const wall = useRef(null);
  const [layout, setLayout] = useState({ width: 0, height: 0, ys: {} });
  const [touched, setTouched] = useState('');
  const [copied, setCopied] = useState('');
  const at = pieces.findIndex(piece => piece.accession === open);
  const active = touched || (at < 0 ? '' : open);
  const lineage = lineageOf(pieces, active);
  const lanes = lanesOf(pieces);

  useLayoutEffect(() => {
    const node = wall.current;
    if (story || !node) return undefined;
    const measure = () => setLayout({
      width: node.querySelector('.museum-tree').getBoundingClientRect().width,
      height: node.clientHeight,
      ys: Object.fromEntries([...node.querySelectorAll('[data-accession]')].map(plate => [plate.dataset.accession, plate.offsetTop + NODE]))
    });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [pieces, open, story]);

  useEffect(() => {
    setCopied('');
    if (at >= 0) wall.current?.querySelector(`[data-accession="${open}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, at]);

  const go = (accession) => {
    onOpen(accession);
    requestAnimationFrame(() => wall.current?.querySelector(`[data-accession="${accession || open}"] .museum-plate__open`)?.focus());
  };
  const walk = step => go(pieces[(at + step + pieces.length) % pieces.length].accession);
  const key = (event) => {
    if (at < 0) return;
    const to = { Escape: () => go(''), ArrowRight: () => walk(1), ArrowLeft: () => walk(-1), Home: () => go(pieces[0].accession), End: () => go(pieces.at(-1).accession) }[event.key];
    if (!to) return;
    event.preventDefault();
    to();
  };

  const link = accession => (handle && museum.open !== false ? `${window.location.origin}${museumPath(handle, accession)}` : '');
  const copy = accession => navigator.clipboard?.writeText(link(accession)).then(() => setCopied('Link copied.'), () => setCopied(link(accession)));
  const plates = list => list.map(other => (
    <button type="button" key={other.accession} className="museum-entry__plate" onClick={() => go(other.accession)}>
      plate {pieces.indexOf(other) + 1}
    </button>
  ));
  const receipts = piece => [
    ['Arrived', arrivedIn(piece)],
    ['Kept current', reviewedLine(piece.reviewedAt)],
    ['Stands on', plates(standsOn(pieces, piece.accession))],
    ['Led to', plates(piece.ledTo.map(accession => pieces.find(other => other.accession === accession)).filter(Boolean))]
  ].filter(([, value]) => (Array.isArray(value) ? value.length : value));

  return (
    <div className={portrait ? 'museum museum-portrait' : 'museum'}>
      {portrait && <nav className="portrait-nav" aria-label="Museum">
        <a href="/forum"><img src="/public-site/mark.svg" alt="" width="26" height="26" />Noeis</a>
        <span>Museum</span>
        {returnLink || <a href="/forum">← Forum</a>}
      </nav>}
      <header className="museum__head">
        <h1>{portrait ? name || handle : wallTitle(name)}</h1>
        <div className="museum__about">
          {intro ? <p className="museum__intro">{intro}</p> : null}
          {portrait && !open && pieces.length > 1 && <button type="button" className="museum__print" aria-pressed={trace} onClick={() => setTrace(!trace)}>{trace ? 'Read the collection' : 'View lineage'}</button>}
          {pieces.length ? <button type="button" className="museum__print" onClick={() => window.print()}>Print the catalogue</button> : null}
        </div>
        {head}
      </header>
      {retired.includes(open) ? <p className="museum__retired" role="status">This piece was taken down from the wall.</p> : null}
      {pieces.length ? (
        <div className={`museum__wall${story ? ' museum-story' : ''}${active ? ' is-tracing' : ''}`} ref={wall} onKeyDown={key} onPointerLeave={() => setTouched('')}>
          {!story && <MuseumTree pieces={pieces} lanes={lanes} lineage={lineage} active={active} {...layout} />}
          <ol className="museum__plates" aria-label={portrait ? 'Curated collection' : wallTitle(name)}>
            {pieces.map((piece, index) => {
              const heading = story && museum.showRooms && roomHeading(pieces, index);
              const here = piece.accession === open;
              const read = piece.own ? piece.url : atThePassage(piece.url, piece.passage);
              const address = link(piece.accession);
              return (
                <li
                  key={piece.accession}
                  data-accession={piece.accession}
                  className={`museum-plate${piece.own ? ' is-own' : ''}${piece.pencil ? ' is-pencil' : ''}${here ? ' is-open' : ''}${lineage.has(piece.accession) ? ' is-traced' : ''}`}
                  onPointerEnter={() => setTouched(piece.accession)}
                  onFocus={() => setTouched(piece.accession)}
                  onBlur={() => setTouched('')}
                >
                  {heading && <h2 className="museum-room">{heading}</h2>}
                  <span className="museum-plate__year">{arrivedIn(piece) !== arrivedIn(pieces[index - 1] || {}) ? arrivedIn(piece) : ''}</span>
                  <button type="button" className="museum-plate__open" aria-expanded={here} aria-controls={`plate-${piece.accession}`} onClick={() => go(here ? '' : piece.accession)}>
                    {story ? (
                      <>
                        <span className="story-number">{String(index + 1).padStart(2, '0')}</span>
                        <span className="story-source">
                          <span className="museum-plate__words">{piece.passage && !piece.own ? <q>{piece.passage}</q> : piece.passage || piece.title}</span>
                          <span className="museum-plate__by">{[byline(piece, name), piece.passage && piece.title, piece.year].filter(Boolean).join(' · ')}</span>
                        </span>
                        {piece.why && <span className="story-caption">{piece.why}</span>}
                        <span className="story-open" aria-hidden="true">→</span>
                      </>
                    ) : here ? <span className="museum-plate__close">Close plate {index + 1}</span> : (
                      <>
                        <span className={`museum-plate__words${piece.passage ? '' : ' is-title'}`}>{piece.passage || piece.title}</span>
                        <span className="museum-plate__by">{[byline(piece, name), piece.passage && piece.title].filter(Boolean).join(', ')}{piece.pencil ? ` · in pencil, hung by ${piece.pencil.agent}` : ''}</span>
                        <span className="museum-plate__number">Plate {index + 1}</span>
                      </>
                    )}
                  </button>
                  <article id={`plate-${piece.accession}`} className="museum-spread" hidden={!here} aria-labelledby={`plate-${piece.accession}-title`}>
                    <figure className="museum-spread__plate">
                      <Frame piece={piece} />
                      <figcaption><span>Plate {index + 1}</span><span>{tagOf(piece, name)}</span></figcaption>
                    </figure>
                    <div className="museum-entry">
                      <p className="museum-entry__by">{index + 1}. {byline(piece, name)}</p>
                      <h2 id={`plate-${piece.accession}-title`} className="museum-entry__title">{piece.title}</h2>
                      <p className="museum-entry__medium">{[piece.medium, piece.year, piece.room && `${piece.room} room`].filter(Boolean).join('. ')}</p>
                      {piece.pencil ? <p className="museum-entry__pencil">In pencil. {piece.pencil.agent} hung this; visitors see it once you ink it.</p> : null}
                      {piece.why && <p className="museum-entry__why">{piece.why}</p>}
                      <dl className="museum-entry__receipts">
                        {receipts(piece).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
                      </dl>
                      <div className="museum-entry__actions">
                        {read ? <a href={read} target={read.startsWith('/') ? undefined : '_blank'} rel="noreferrer">Read it</a> : null}
                        {!piece.own && /^https?:\/\//.test(piece.url) ? <a href={`/library/save?url=${encodeURIComponent(piece.url)}`}>Keep a copy</a> : null}
                        {address ? <button type="button" onClick={() => copy(piece.accession)}>Copy link to this piece</button> : null}
                      </div>
                      {here && copied ? <p className="museum-entry__copied" role="status">{copied}</p> : null}
                      {here && ownerActions ? ownerActions(piece) : null}
                      <nav className="museum-entry__walk" aria-label="Walk the plates">
                        <button type="button" onClick={() => walk(-1)}>Previous plate</button>
                        <button type="button" onClick={() => walk(1)}>Next plate</button>
                      </nav>
                    </div>
                  </article>
                </li>
              );
            })}
          </ol>
        </div>
      ) : null}
      {children}
    </div>
  );
}
