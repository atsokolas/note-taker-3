import React, { useCallback, useEffect, useState } from 'react';
import { createReadingSnapshot, getStoredAuthScope } from '../../system/authScopedSnapshotCache';
import { currentAccountId } from '../../utils/browserScope';
import { Link } from 'react-router-dom';
import { keepPassage, readHome, readKept, readWorld } from '../../api/home';
import { apart, dayOf, depthOf, depthSince, hostOf, keptBeside, monthOf, pathOf, yearsHeld } from './homeModel';
import { useReaderState } from '../../utils/readerState';

/* The three depths of one reading, read once and shown wherever a room
   wants them: Home shows them all, the Library its sources, Books its books.
   A room only chooses what belongs to it; what is kept, what sinks and what
   came back are the same everywhere. */

const LET_GO = 'noeis.home.notNow';
// For now shows the newest few of what a room touched in the fortnight.
const FOR_NOW_SHOWN = 8;

// What each kept thing is, under it.
const keptAs = held => ({
  mark: [held.title, held.page && `p. ${held.page}`].filter(Boolean).join(' · '),
  thread: `${held.marks} passages, one thread`,
  source: held.book ? 'A book' : 'A source'
}[held.kind]);

const shelf = createReadingSnapshot(readHome, 'home');
export const useHome = () => {
  const [home, setHome] = useState(() => currentAccountId() ? shelf.peek() ?? shelf.last() : null);
  const [failed, setFailed] = useState(false);
  // What you put aside stays aside on every device.
  const [aside, setAside] = useReaderState('home.not-now', [], LET_GO);
  const notNow = new Set(aside);
  const read = useCallback(() => {
    const scope = getStoredAuthScope();
    return shelf.read({ force: true }).then(next => {
      if (scope === getStoredAuthScope()) setHome(next);
    }).catch(() => setFailed(true));
  }, []);
  useEffect(() => { read(); }, [read]);
  const keep = passage => keepPassage(passage).then(read);
  const putAside = ({ highlightId }) => setAside(current => [...new Set([...current, highlightId])]);
  const asks = (home?.asks || []).filter(ask => !notNow.has(ask.highlightId));
  return { home: home && { ...home, asks }, failed, read, keep, putAside };
};

// What a room holds of Home: only its own kept things, asks and works.
export const roomOf = (home, belongs) => home && ({
  ...home,
  kept: home.kept.filter(belongs),
  asks: home.asks.filter(belongs),
  forNow: home.forNow.filter(belongs)
});

export function Kept({ kept, asks, onKeep, onNotNow, empty }) {
  return <>
    {kept.length ? (
      <ol className="home__ledger">
        {kept.map(held => (
          <li key={held.highlightId || held.threadId || held.articleId} style={held.since ? { '--held': yearsHeld(held.since) } : undefined}>
            <time dateTime={held.at || undefined}>{held.at ? monthOf(held.at) : 'kept'}</time>
            <Link to={pathOf(held)}>
              {held.kind === 'mark' ? <q>{held.text || held.note}</q> : held.title}
              <small>{keptAs(held)}</small>
            </Link>
          </li>
        ))}
      </ol>
    ) : <p className="home__quiet">{empty}</p>}
    {asks.map(ask => (
      <p className="home__ask" key={ask.highlightId}>
        <q>{ask.text}</q>
        <small>You keep coming back to this, in {ask.title}.</small>
        <span><button type="button" onClick={() => onKeep(ask)}>Keep it</button><button type="button" onClick={() => onNotNow(ask)}>Not now</button></span>
      </p>
    ))}
  </>;
}

export function ForNow({ works, empty }) {
  return works.length ? (
    <ul className="home__drift">
      {works.slice(0, FOR_NOW_SHOWN).map(work => (
        <li key={work.articleId} style={{ '--depth': depthOf(work.at) }}>
          <Link to={pathOf(work)}>{work.title}</Link>
          <span>{[work.marks ? `${work.marks} ${work.marks === 1 ? 'mark' : 'marks'}` : '', dayOf(work.at)].filter(Boolean).join(' · ')}</span>
        </li>
      ))}
    </ul>
  ) : <p className="home__quiet">{empty}</p>;
}

/* Underneath, and below it one mark of yours that sank, drifting down out
   of sight as you watch: a different one each day. */
export function Underneath({ underneath }) {
  if (!underneath.marks) return <p className="home__quiet">Nothing underneath yet. Everything you mark ends up here, and some of it comes back.</p>;
  const { glimpse } = underneath;
  return <>
    <p className="home__deep">
      {underneath.marks.toLocaleString()} marks in {underneath.works.toLocaleString()} works{underneath.since ? `, ${depthSince(underneath.since)}` : ''}. Not gone, only out of sight.
    </p>
    {glimpse ? (
      <Link className="home__sinking" to={pathOf(glimpse)}>
        <q>{glimpse.text}</q>
        <small>{glimpse.title}, {monthOf(glimpse.createdAt)}</small>
      </Link>
    ) : null}
  </>;
}

/* One old mark risen beside a new one: nearly the same thought, from another
   work, long apart. It surfaces slowly, the way it would. */
export function CameBack({ pair: { mark, echo }, onKeep }) {
  return (
    <figure className="home__risen" aria-label="Came back today">
      <figcaption>Came back today, {apart(mark.createdAt, echo.createdAt)}</figcaption>
      <blockquote className="home__old">
        <Link to={pathOf({ articleId: echo.articleId, highlightId: echo._id })}><q>{echo.text}</q></Link>
        <small>{echo.articleTitle}, {monthOf(echo.createdAt)}</small>
      </blockquote>
      <blockquote className="home__new">
        <Link to={pathOf({ articleId: mark.bookId, highlightId: mark._id })}><q>{mark.text}</q></Link>
        <small>{mark.bookTitle}, {dayOf(mark.createdAt)}</small>
      </blockquote>
      <button type="button" onClick={() => onKeep({ articleId: echo.articleId, highlightId: echo._id })}>Keep the old one</button>
    </figure>
  );
}

/* Read-only, in pencil: what you keep for good that bears on this writing.
   The match runs here; nothing you wrote is sent to find it. */
export function KeptBeside({ text, label, className, children = null }) {
  const [kept, setKept] = useState([]);
  useEffect(() => { let live = true; readKept().then(found => live && setKept(found), () => {}); return () => { live = false; }; }, []);
  const beside = keptBeside(kept, text);
  if (!beside.length) return null;
  return (
    <div className={className}>
      <small>{label}</small>
      {beside.map(held => (
        <Link key={held.highlightId || held.articleId} to={held.path}>
          {held.kind === 'mark' ? <q>{held.text || held.note}</q> : held.title}
          {held.kind === 'mark' ? <small>{held.title}</small> : null}
        </Link>
      ))}
      {children}
    </div>
  );
}

/* One page from the open web, in blue, for something of yours that is under
   way: a thread forming, a note you are writing. Searched only when a room
   has one, and the server answers the same question once a day. */
export function Outside({ about, children }) {
  const [page, setPage] = useState(null);
  useEffect(() => {
    if (!about) return undefined;
    let live = true;
    readWorld(about).then(pages => live && setPage(pages[0] || null), () => {});
    return () => { live = false; };
  }, [about]);
  return page ? (
    <p className="home__world">
      <a href={page.url} target="_blank" rel="noreferrer">{page.title}</a>
      <small>{hostOf(page.url)} · {children}</small>
    </p>
  ) : null;
}
