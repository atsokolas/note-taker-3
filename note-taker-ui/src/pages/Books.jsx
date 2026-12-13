import { useFirstContent } from '../navigation/firstContent';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { updateHighlight } from '../api/highlights';
import {
  askBook, beforeBook, bookEcho, closeBook, giveInterview, lendBook, listBookQuestions, listBooks, readAgain, renameBook, reopenBook, startBook, takeBookBack
} from '../api/imports';
import { ArticleMargins } from '../components/margins/LibraryMargins';
import WhatItAdded from '../components/added/WhatItAdded';
import { useSettleIntoWiki } from '../components/think/settleIntoWiki';
import BookDesk from '../components/reader/BookDesk.jsx';
import PassageDoor from '../components/reader/PassageDoorView';
import KeepPassage from '../components/reader/KeepPassage';
import useSourceWhereabouts from '../components/reader/useSourceWhereabouts';
import {
  BOOK_SAYS, bookendsOf, counted, dayOf, isEarlier, kindOf, lastTime, longDate, monthOf, mostlyWhen, openQuestionsOf, pageNow, readingSince, readingsOf, setDownOn, sittingsOf, spineOf, tallyLine
} from '../components/reader/bookDesk';
import { bookFrom } from '../components/library/LibraryPasteLink';
import { useNoeisAgentSurface } from '../agent/AgentRailContext';
import useArticleDetail from '../hooks/useArticleDetail';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { buildPassagePath } from '../utils/sourceRoutes';
import BookCover from '../components/reader/BookCover';
import { usePrefersReducedMotion } from '../hooks/useMotionPreferences';
import AddToProject from '../work/AddToProject';
import HangInMuseum from '../components/museum/HangInMuseum';
import '../styles/books.css';
import { ForNow, Kept, roomOf, useHome } from '../components/home/Depths';
import { readBookComingBack } from '../api/home';
import { createReadingSnapshot } from '../system/authScopedSnapshotCache';
import { currentAccountId } from '../utils/browserScope';

// A book's paragraphs are what you marked in it and wrote beside it.
const MARK_BLOCKS = '.book-desk__mark > blockquote, .book-desk__margin > .book-desk__own';
const shelfRowId = id => `shelf-book-${id}`;
const followsInThisTab = event => !event.defaultPrevented && event.button === 0
  && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/* The books you are reading, paper or Kindle, each with a page of its own:
   the desk you type at while the book is open beside you. */

/* A book you closed a year ago this week, handed back with its sentence.
   The server says which book and how long ago; nothing comes back unless a
   sentence was written, and a sentence from an earlier reading still comes. */
const Returning = ({ book }) => {
  const { years, days, line } = book.returning;
  return (
    <Link to={`/books/${book._id}`} className="books__returning">
      <span className="books__author">{years > 1 ? `${years} years ago` : 'A year ago'} {days ? 'this week' : 'today'}</span>
      <span>You finished <cite>{book.title}</cite> and said you’d remember:</span>
      <q>{line}</q>
      <span>Do you?</span>
    </Link>
  );
};

/* What you asked beside your books, still open. When something you marked
   since speaks to a question, it comes back with that passage, first.
   Nothing at all when nothing was asked or the questions cannot be read. */
const Questions = () => {
  const [questions, setQuestions] = useState([]);
  useEffect(() => {
    let cancelled = false;
    listBookQuestions()
      .then(found => { if (!cancelled) setQuestions(found); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  if (!questions.length) return null;
  const answeredFirst = [...questions.filter(question => question.answer), ...questions.filter(question => !question.answer)];
  return (
    <section className="books__questions" aria-labelledby="books-questions">
      <h2 id="books-questions">Open questions</h2>
      <ol>
        {answeredFirst.map(({ _id, note, page, bookId, bookTitle, answer }) => (
          <li key={_id}>
            <Link to={`/books/${bookId}?highlight=${_id}`} className="books__question">
              <q className="is-own">{note}</q>
              <span className="books__asked"><cite>{bookTitle}</cite>{page ? `, p. ${page}` : ''}</span>
            </Link>
            {answer ? (
              <Link to={buildPassagePath({ articleId: answer.articleId, highlightId: answer._id })} className="books__answer">
                Since then you marked{answer.articleTitle ? <>, in <cite>{answer.articleTitle}</cite></> : null}: <q>{answer.text}</q>
              </Link>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
};

const MONTH_MS = 30.44 * 24 * 60 * 60 * 1000;
const apart = (a, b) => {
  const months = Math.round(Math.abs(new Date(a) - new Date(b)) / MONTH_MS);
  const years = Math.floor(months / 12);
  return years ? (years === 1 ? 'a year' : `${years} years`) : `${months} months`;
};

/* Twice: a passage from one of your books and nearly the same thought,
   marked in another work months or years apart, the earlier first. The
   server picks one pair a day; a day without one has no section. */
const Twice = () => {
  const [pair, setPair] = useState(null);
  useEffect(() => {
    let cancelled = false;
    bookEcho()
      .then(found => { if (!cancelled) setPair(found); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  if (!pair) return null;
  const { mark, echo } = pair;
  const passages = [
    { ...mark, href: `/books/${mark.bookId}?highlight=${mark._id}`, title: mark.bookTitle },
    { ...echo, href: buildPassagePath({ articleId: echo.articleId, highlightId: echo._id }), title: echo.articleTitle }
  ].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  return (
    <section className="books__twice" aria-labelledby="books-twice">
      <h2 id="books-twice">Twice</h2>
      <p className="books__asked">You marked nearly the same thought {apart(mark.createdAt, echo.createdAt)} apart.</p>
      {passages.map(passage => (
        <Link key={passage._id} to={passage.href} className="books__echo">
          <q>{passage.text}</q>
          <span className="books__asked">
            <cite>{passage.title}</cite>{passage.page ? `, p. ${passage.page}` : ''}, {monthOf(new Date(passage.createdAt))}
          </span>
        </Link>
      ))}
    </section>
  );
};

const BOOK_STATUSES = ['All books', 'Reading', 'Set down', 'Finished'];

const catalogueEntry = (book, now) => {
  const marks = book.marks || [];
  const setDown = setDownOn(book, marks, now);
  const since = readingSince(book);
  const reading = marks.filter(mark => !isEarlier(mark, since));
  const last = book.finishedOn && book.closingLine
    ? { words: book.closingLine, own: true }
    : lastTime(reading);
  const status = book.finishedOn ? 'Finished' : setDown ? 'Set down' : 'Reading';
  const date = book.finishedOn ? dayOf(book.finishedOn) : setDown;
  const page = book.finishedOn ? null : pageNow(reading);
  return {
    id: book._id,
    title: book.title || 'Untitled book',
    author: book.author,
    status,
    where: date ? `${status}${setDown ? ' in' : ''} ${monthOf(date)}` : status,
    page,
    tally: tallyLine(marks, page),
    last,
    marks: marks.length,
    furthest: Math.max(0, ...marks.map(mark => mark.page || 0)),
    ticks: shelfTicks(spineOf(marks, since)?.ticks),
    closed: book.finishedOn ? dayOf(book.finishedOn).toLocaleDateString(undefined, { month: 'short' }) : ''
  };
};

/* A standing spine has room for this many ticks, top to bottom. Marks that
   would sit closer share one, current ink over an earlier reading's, so a
   heavily marked book still reads as marks and never as one gold bar. */
const SHELF_TICK_ROWS = 40;
const shelfTicks = (ticks = []) => [...new Map([...ticks]
  .sort((a, b) => Boolean(b.earlier) - Boolean(a.earlier))
  .map(tick => {
    const row = Math.round(tick.at * SHELF_TICK_ROWS);
    return [row, { ...tick, at: row / SHELF_TICK_ROWS }];
  })).values()];

// The cover is decorative. Its button always names the full, unabridged title.
const Volume = ({ book, bookend, pulled, onPull, kept = 0 }) => (
  <li className="books__volume" data-status={book.status} data-bookend={bookend || undefined}
    style={{ '--marks': book.marks, '--furthest': book.furthest, '--kept': kept }}>
    <button type="button" id={shelfRowId(book.id)} aria-label={book.title} title={book.title}
      aria-pressed={pulled} aria-controls="books-preview" onClick={onPull}>
      <BookCover title={book.title} author={book.author}>
        {book.ticks.length ? <span className="books__volume-ticks">
          {book.ticks.map(tick => <i key={tick.id} data-earlier={tick.earlier || undefined} style={{ top: `${tick.at * 100}%` }} />)}
        </span> : null}
      </BookCover>
      {book.closed ? <span className="books__volume-colophon" aria-hidden="true">{book.closed}</span> : null}
    </button>
  </li>
);

const shelfOfBooks = createReadingSnapshot(listBooks, 'books');

const Shelf = () => {
  const navigate = useNavigate();
  const [books, setBooks] = useState(() => currentAccountId() ? shelfOfBooks.peek() ?? shelfOfBooks.last() ?? null : null);
  const [error, setError] = useState('');
  useFirstContent(books || error);
  const [name, setName] = useState('');
  const [starting, setStarting] = useState(false);
  const [place] = useState(() => window.history.state?.bookshelfPlace);
  const [status, setStatus] = useState(place?.status || BOOK_STATUSES[0]);
  const [selectedId, setSelectedId] = useState(place?.id);
  const still = usePrefersReducedMotion();
  useDocumentTitle('Books');
  // Books' own depths: books and the threads that run through them.
  const { home: whole, keep, putAside } = useHome();
  const home = roomOf(whole, item => item.book || item.kind === 'thread');
  // An old book whose marks keep meeting what you read now, asked about once a day.
  const [comingBack, setComingBack] = useState(null);
  useEffect(() => { let live = true; readBookComingBack().then(found => live && setComingBack(found), () => {}); return () => { live = false; }; }, []);
  const keptIn = id => (home?.kept || []).filter(held => held.kind === 'mark' && held.articleId === id).length;

  useEffect(() => {
    let cancelled = false;
    shelfOfBooks.read({ force: true })
      .then(found => { if (!cancelled) setBooks(found); })
      .catch(() => { if (!cancelled) setError('Your books could not be read just now.'); });
    return () => { cancelled = true; };
  }, []);

  useLayoutEffect(() => {
    if (!place || (!books && !error)) return;
    const frame = requestAnimationFrame(() => {
      const row = document.getElementById(shelfRowId(place.id));
      (row || document.getElementById('books-title'))?.focus({ preventScroll: true });
      if (!row) return;
      row.closest('ol').scrollLeft = place.left;
      window.scrollBy({ top: row.getBoundingClientRect().top - place.top, behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [books, error, place]);

  const remember = (event, id) => {
    if (!followsInThisTab(event)) return;
    const row = document.getElementById(shelfRowId(id));
    if (row) window.history.replaceState({
      ...window.history.state, bookshelfPlace: { id, status, top: row.getBoundingClientRect().top, left: row.closest('ol').scrollLeft }
    }, '');
  };

  const preview = id => {
    setSelectedId(id);
    document.getElementById(shelfRowId(id))?.scrollIntoView?.({
      block: 'nearest', inline: 'center', behavior: still || document.documentElement.dataset.uiMotion === 'reduced' ? 'instant' : 'smooth'
    });
  };

  const start = async (event) => {
    event.preventDefault();
    const book = bookFrom(name);
    if (!book) return;
    setStarting(true);
    try {
      const { article } = await startBook(book);
      navigate(`/books/${article._id}`);
    } catch (_) {
      setStarting(false);
      setError('That book did not start. Try it again.');
    }
  };

  const returning = books?.find(book => book.returning);
  const now = Date.now();
  const entries = (books || []).map(book => catalogueEntry(book, now))
    .filter(book => status === BOOK_STATUSES[0] || book.status === status)
    .sort((a, b) => BOOK_STATUSES.indexOf(a.status) - BOOK_STATUSES.indexOf(b.status));
  const selected = entries.find(book => book.id === selectedId) || entries[0];
  const position = entries.indexOf(selected);
  const mark = selected?.last;
  const markQuery = mark?.id ? `?highlight=${encodeURIComponent(mark.id)}` : '';

  return (
    <main className="books books--catalogue" aria-labelledby="books-title" aria-busy={!books && !error}>
      <header className="books__catalogue-head">
        <div><p className="books__author">Books</p><h1 id="books-title" tabIndex={-1}>Your library</h1></div>
        <form className="books__start" onSubmit={start}>
          <input
            aria-label="The book you are reading"
            value={name}
            placeholder="Title, or title by author"
            autoCapitalize="words"
            onChange={(event) => setName(event.target.value)}
          />
          <button type="submit" disabled={starting || !bookFrom(name)}>{starting ? 'Opening…' : 'Open'}</button>
        </form>
      </header>

      {error ? <p className="books__quiet" role="alert">{error}</p> : null}
      {books && !books.length ? (
        <p className="books__quiet">Name a book above and it gets a page here. Books from your Kindle or Readwise arrive here too.</p>
      ) : null}

      {returning ? <Returning book={returning} /> : null}

      {books?.length ? <>
        <div className="books__catalogue-filters" role="group" aria-label="Filter books">
          {BOOK_STATUSES.map(label => (
            <button key={label} type="button" aria-pressed={status === label} onClick={() => setStatus(label)}>{label}</button>
          ))}
        </div>
        {selected ? (
          <div className="books__catalogue">
            <ol className="books__shelf" aria-label="Books on this shelf">
              {entries.map((book, index) => (
                <Volume key={book.id} book={book} kept={keptIn(book.id)} pulled={selected.id === book.id} onPull={() => preview(book.id)}
                  bookend={index && entries[index - 1].status !== book.status ? book.status : ''} />
              ))}
            </ol>
            <aside className="books__preview" id="books-preview" aria-labelledby="books-preview-title">
              {entries.length > 1 ? (
                <div className="books__browse">
                  <button type="button" aria-label="Previous book" disabled={!position} onClick={() => preview(entries[position - 1].id)}>←</button>
                  <span>{position + 1} / {entries.length}</span>
                  <button type="button" aria-label="Next book" disabled={position === entries.length - 1} onClick={() => preview(entries[position + 1].id)}>→</button>
                </div>
              ) : null}
              <div>
                {selected.author ? <p className="books__author">{selected.author}</p> : null}
                <h2 id="books-preview-title" aria-live="polite" aria-atomic="true">{selected.title}</h2>
                <p className="books__quiet">{selected.where}{selected.page ? <>, last marked at <b>p. {selected.page}</b></> : null}</p>
                {selected.tally ? <p className="books__tally">{selected.tally}</p> : null}
              </div>
              <div className="books__excerpt">
                {mark ? <>
                  <p className="books__author">{selected.status === 'Finished' && !mark.id ? 'Your finishing line' : mark.own ? 'Your last note' : 'Your last highlight'}</p>
                  <blockquote>{mark.words}</blockquote>
                </> : !selected.tally ? <p className="books__quiet">Nothing written yet.</p> : null}
              </div>
              <Link to={`/books/${selected.id}${markQuery}`} state={{ fromShelf: true }} onClick={event => remember(event, selected.id)}>
                {markQuery ? (mark.page ? `Open at p. ${mark.page}` : 'Open at the mark') : 'Open book'}<span aria-hidden="true">→</span>
              </Link>
            </aside>
          </div>
        ) : <p className="books__quiet" role="status">No books on this shelf.</p>}
      </> : null}
      {(home && (home.forNow.length || home.kept.length || home.asks.length)) || comingBack ? (
        <div className={`home home--band home__depths books__depths${comingBack ? ' books__depths--back' : ''}`}>
          {home ? <>
            <section aria-labelledby="books-desk">
              <h2 id="books-desk">On the desk <span>for now</span></h2>
              <ForNow works={home.forNow} empty="No book open lately." />
            </section>
            <section aria-labelledby="books-kept">
              <h2 id="books-kept">Kept from books <span>passages and threads</span></h2>
              <Kept kept={home.kept} asks={home.asks} onKeep={keep} onNotNow={putAside}
                empty="Nothing kept from a book yet. Keep a passage at the desk and it stays here for good." />
            </section>
          </> : null}
          {comingBack ? (
            <section aria-labelledby="books-back">
              <h2 id="books-back">Came back</h2>
              <p className="home__deep">
                Your <cite>{comingBack.title}</cite> marks from {monthOf(new Date(comingBack.since))} keep landing next to what you read now: {comingBack.times} things this past month.
              </p>
              <blockquote className="home__old"><q>{comingBack.mark.text}</q></blockquote>
              <Link to={`/books/${comingBack.articleId}`}>Open it</Link>
            </section>
          ) : null}
        </div>
      ) : null}

      <Twice />
      <Questions />
    </main>
  );
};

/* The one sentence asked of you when a book is done: what will you
   remember? It may be left empty, and then nothing comes back. */
const Remember = ({ label, onKeep }) => {
  const [line, setLine] = useState('');
  const [keeping, setKeeping] = useState(false);
  const keep = async (event) => {
    event.preventDefault();
    setKeeping(true);
    if (!(await onKeep(line))) setKeeping(false);
  };
  return (
    <form className="books__start books__remember" onSubmit={keep}>
      <input
        aria-label="In one sentence, what will you remember?"
        placeholder="In one sentence, what will you remember?"
        value={line}
        autoFocus
        onChange={(event) => setLine(event.target.value)}
      />
      <button type="submit" disabled={keeping}>{label}</button>
    </form>
  );
};

/* A finished book's colophon, printed the day it was finished the way a
   printed book keeps one: the face it was set in, how it was read and when,
   what was written beside it, what is still open, the sentence kept, and
   each time it was read before. Yours under your desk, or a friend's copy
   lent to you. The face is read off the page itself, so it is always true. */
export const faceOf = node => (node ? getComputedStyle(node).getPropertyValue('--font-serif').split(',')[0].replace(/["']|\s+Variable$/g, '').trim() : '');

export const Colophon = ({ book, marks, line, whose = 'your', children }) => {
  const page = useRef(null);
  const [face, setFace] = useState('');
  useLayoutEffect(() => setFace(faceOf(page.current)), []);
  const sittings = sittingsOf(marks);
  const { first, last, words } = bookendsOf(marks);
  const began = sittings.length ? longDate(new Date(sittings[0][0].createdAt)) : '';
  const finished = longDate(dayOf(book.finishedOn));
  const before = (book.readBefore || []).filter(reading => reading.finishedOn);
  const mostly = mostlyWhen(sittings);
  const open = counted(openQuestionsOf(marks).length, 'question');
  const imprint = [
    face ? `Set in ${face}.` : '',
    sittings.length ? `Read in ${sittings.length > 1 ? `${sittings.length} sittings` : 'one sitting'}${began !== finished ? ` from ${began}` : ''}${mostly ? `, mostly ${mostly}` : ''}.` : ''
  ].filter(Boolean).join(' ');
  const facts = [
    tallyLine(marks),
    words ? `${words.toLocaleString()} ${words === 1 ? 'word' : 'words'} of ${whose} own` : '',
    open ? `${open} still open` : ''
  ].filter(Boolean).join(' · ');
  return (
    <section className="books__colophon" aria-label="Colophon" ref={page}>
      <p className="books__author books__stamp">Finished {finished}</p>
      {line}
      {imprint ? <p className="books__tally books__imprint">{imprint}</p> : null}
      {facts ? <p className="books__tally">{facts}</p> : null}
      {first ? <p className="books__tally books__bookends">It began with <q>{first}</q> and ended with <q>{last}</q></p> : null}
      <Interviewed interview={book.interview} />
      {before.map(reading => (
        <React.Fragment key={reading.until}>
          <p className="books__tally books__before">
            Also finished {longDate(dayOf(reading.finishedOn))}{reading.closingLine ? <>, and said: <q>{reading.closingLine}</q></> : null}
          </p>
          <Interviewed interview={reading.interview} />
        </React.Fragment>
      ))}
      {children}
    </section>
  );
};

// One reading's interview as printed: each question as it was put, then the answer.
const Interviewed = ({ interview }) => interview?.length ? (
  <dl className="books__interview" aria-label="The interview">
    {interview.map(({ asked, said }) => (
      <React.Fragment key={asked}><dt>{asked}</dt><dd>{said}</dd></React.Fragment>
    ))}
  </dl>
) : null;

/* The interview, the way a literary quarterly puts it to a writer, put to you
   the day you finish: three questions, answered in your own words, printed
   under the colophon. Any can be left blank, and it can be given again. */
export const INTERVIEW = [
  'What will you keep from it?',
  'Where did you argue with it?',
  'Who should read it, and who shouldn’t?'
];

const Interview = ({ book, onChange }) => {
  const [giving, setGiving] = useState(false);
  const [said, setSaid] = useState('');
  const given = book.interview || [];
  const give = async (event) => {
    event.preventDefault();
    const answers = INTERVIEW.map((asked, at) => ({ asked, said: event.currentTarget.elements[`interview-${at}`].value.trim() }));
    try {
      onChange({ interview: await giveInterview(book._id, answers.filter(answer => answer.said)) });
      setGiving(false);
      setSaid('');
    } catch (_) {
      setSaid('The interview was not kept. Your answers are still here.');
    }
  };
  if (!giving) {
    return (
      <button type="button" className="books__quiet-button" onClick={() => setGiving(true)}>
        {given.length ? 'Give the interview again' : 'Give the interview'}
      </button>
    );
  }
  return (
    <form className="books__interview-form" onSubmit={give}>
      {INTERVIEW.map((asked, at) => (
        <label key={asked}>
          <span>{asked}</span>
          <textarea name={`interview-${at}`} rows={3} maxLength={2000} defaultValue={given.find(answer => answer.asked === asked)?.said || ''} />
        </label>
      ))}
      <p className="books__again">
        <button type="submit" className="books__quiet-button">Print it</button>
        <button type="button" className="books__quiet-button" onClick={() => setGiving(false)}>Not now</button>
      </p>
      {said ? <p className="books__quiet" role="alert">{said}</p> : null}
    </form>
  );
};

const yourQuestions = n => (n === 1 ? 'your open question' : `your ${n} open questions`);

/* Closing the book. While you read, it says under the desk what finishing asks of you.
   Closed, the book gets its colophon there, where a printed book keeps one:
   when you read it, how many sittings, what you wrote, and the sentence you
   said you would remember; and under it, each time you read it before. A
   closed book can be written up as a wiki page of what you marked in it,
   and written up again after you mark more. */
const Closing = ({ book, marks, saved, writeUp, onChange, children }) => {
  const writing = useSettleIntoWiki('books', book._id, writeUp);
  const [asking, setAsking] = useState(false);
  const [said, setSaid] = useState('');
  const keep = async (line) => {
    try {
      const closed = await closeBook(book._id, line);
      onChange(closed);
      setAsking(false);
      setSaid(closed.closingLine
        ? `It comes back to you on ${longDate(dayOf(closed.finishedOn, 1))}.`
        : 'No sentence, so nothing will come back to you. You can still write one.');
      return true;
    } catch (_) {
      setSaid('The book did not close. Try it again.');
      return false;
    }
  };
  const open = (again) => async () => {
    try {
      onChange(await (again ? readAgain : reopenBook)(book._id));
      setSaid('');
    } catch (_) {
      setSaid('The book is still closed. Try it again.');
    }
  };
  if (!book.finishedOn) {
    const asked = openQuestionsOf(marks).length;
    return (
      <section className="books__closing" aria-labelledby="books-closing">
        <h2 id="books-closing">When you finish</h2>
        <p className="books__asked">
          You’ll write one sentence to remember it by{asked ? `, and ${yourQuestions(asked)} can be put to the book, answered only from what you marked` : ''}.
        </p>
        {asking ? <Remember label="Close the book" onKeep={keep} />
          : <button type="button" className="books__quiet-button" onClick={() => setAsking(true)}>I’ve finished it</button>}
        {said ? <p className="books__quiet" role="status">{said}</p> : null}
      </section>
    );
  }
  return (
    <Colophon book={book} marks={marks} line={book.closingLine ? <blockquote>{book.closingLine}</blockquote> : <Remember label="Keep" onKeep={keep} />}>
      {said ? <p className="books__quiet" role="status">{said}</p> : null}
      <Interview book={book} onChange={onChange} />
      {children}
      {writing.lines}
      <p className="books__again">
        <button type="button" className="books__quiet-button" disabled={writing.settling} onClick={() => writing.settle(async () => saved)}>
          {writing.settled ? 'Write it up again' : 'Write it up in your wiki'}
        </button>
        <button type="button" className="books__quiet-button" onClick={open(true)}>Read it again</button>
        <button type="button" className="books__quiet-button" onClick={open(false)}>Still reading it</button>
      </p>
    </Colophon>
  );
};

/* Asking the author: when the book is done, the questions you left open
   beside it are put to it, and each comes back argued only from what you
   marked in it, with the pages it leans on. Keep an answer and it is written
   under your question, which closes it; strike it and nothing is kept. A
   question the marks cannot reach gets no answer. */
const AskTheAuthor = ({ book, marks, onReplace }) => {
  const open = marks.filter(mark => kindOf(mark) === 'question');
  const [answers, setAnswers] = useState(null);
  const [asking, setAsking] = useState(false);
  const [said, setSaid] = useState('');
  const still = usePrefersReducedMotion();
  const ask = async () => {
    setAsking(true);
    setSaid('');
    try {
      const found = await askBook(book._id);
      setAnswers(found);
      if (!found.length) setSaid('Nothing you marked answers them, so they stay open.');
    } catch (_) {
      setSaid('The book could not be asked just now. Try it again.');
    }
    setAsking(false);
  };
  const settle = (questionId) => setAnswers(left => left.filter(found => found.questionId !== questionId));
  const keep = async ({ questionId, answer }) => {
    const question = marks.find(mark => mark._id === questionId);
    const note = `${question.note}\n\n${BOOK_SAYS}${answer}`;
    try {
      await updateHighlight({ articleId: book._id, highlightId: questionId, payload: { note } });
      onReplace(questionId, { ...question, note });
      settle(questionId);
      setSaid('Kept under your question.');
    } catch (_) {
      setSaid('That answer did not keep. Try it again.');
    }
  };
  const asked = answers?.filter(found => marks.some(mark => mark._id === found.questionId)) || [];
  if (!open.length && !asked.length && !said) return null;
  return (
    <section className="books__ask" aria-label="Ask the book">
      {/* Asked again whenever questions are open and no answer waits on you. */}
      {!open.length || asked.length ? null : (
        <button type="button" className="books__quiet-button" disabled={asking} onClick={ask}>
          {asking ? 'Asking the book…' : `Ask the book ${yourQuestions(open.length)}`}
        </button>
      )}
      {asked.length ? (
        <ol>
          {asked.map(found => (
            <li key={found.questionId}>
              <q>{marks.find(mark => mark._id === found.questionId).note}</q>
              <p className="books__reply">{found.answer}</p>
              <p className="books__asked">
                From what you marked at{' '}
                {found.marks.map((mark, at) => (
                  <React.Fragment key={mark._id}>
                    {at ? ', ' : ''}
                    <button type="button" className="books__cite" onClick={() => showMark(mark._id, !still)}>{mark.page ? `p. ${mark.page}` : 'a passage'}</button>
                  </React.Fragment>
                ))}
              </p>
              <p className="books__again">
                <button type="button" className="books__quiet-button" onClick={() => keep(found)}>Keep it</button>
                <button type="button" className="books__quiet-button" onClick={() => settle(found.questionId)}>Strike it</button>
              </p>
            </li>
          ))}
        </ol>
      ) : null}
      {said ? <p className="books__quiet" role="status">{said}</p> : null}
    </section>
  );
};

/* Before you start: a book with nothing marked in it yet opens with what you
   already marked elsewhere that touches it. The first line you type puts it
   away; a book none of it touches opens as it always has. */
const BeforeYouStart = ({ id }) => {
  const [passages, setPassages] = useState([]);
  useEffect(() => {
    let cancelled = false;
    beforeBook(id)
      .then(found => { if (!cancelled) setPassages(found); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [id]);
  if (!passages.length) return null;
  return (
    <section className="books__beforehand" aria-labelledby="books-before">
      <h2 id="books-before">Before you start</h2>
      <p className="books__asked">You have marked {passages.length === 1 ? 'this' : 'these'} elsewhere, and {passages.length === 1 ? 'it touches' : 'they touch'} this book.</p>
      {passages.map(passage => (
        <Link key={passage._id} to={buildPassagePath({ articleId: passage.articleId, highlightId: passage._id })} className="books__echo">
          <q>{passage.text}</q>
          <span className="books__asked"><cite>{passage.articleTitle}</cite>{passage.createdAt ? `, ${monthOf(new Date(passage.createdAt))}` : ''}</span>
        </Link>
      ))}
    </section>
  );
};

/* Lending the book: a link a friend reads your copy at, your marks and your
   sentence as they stand whenever they open it. On a phone or an iPad it
   goes through the share sheet; elsewhere it is copied. Taking it back ends
   the link for good. */
export const lentLink = slug => `${window.location.origin}/share/books/${slug}`;

const Lend = ({ book, onChange }) => {
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const lendButton = useRef(null);
  const link = book.lentAs ? lentLink(book.lentAs) : '';
  const hand = async (link) => {
    try {
      if (navigator.share) {
        await navigator.share({ title: book.title, url: link });
        return '';
      }
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(link);
        return 'Link copied.';
      }
    } catch (error) {
      if (error.name === 'AbortError') return '';
    }
    return 'Open the lent copy to copy its address.';
  };
  const run = async (action, failure) => {
    if (busy) return;
    setBusy(true);
    setSaid('');
    try {
      setSaid(await action());
    } catch (_) {
      setSaid(failure);
    } finally {
      setBusy(false);
    }
  };
  const lend = () => run(async () => {
    if (link) return hand(link);
    const { lentAs } = await lendBook(book._id);
    onChange({ lentAs });
    return hand(lentLink(lentAs));
  }, 'The book could not be lent. Try again.');
  const takeBack = event => {
    const trigger = event.currentTarget;
    return run(async () => {
      const saved = await takeBookBack(book._id);
      const returnFocus = document.activeElement === trigger;
      onChange(saved);
      if (returnFocus) requestAnimationFrame(() => lendButton.current?.focus());
      return 'Taken back. That link no longer opens.';
    }, 'The book is still lent. Try taking it back again.');
  };
  return (
    <details className="books__lend">
      <summary>Lending · {link ? 'Lent by link' : 'Private'}</summary>
      <p id="book-lending-audience">Anyone with the link can read this copy as it changes, including your marked passages, notes, and closing line. Take it back to close the link.</p>
      <div className="books__lend-actions">
        {link ? <a href={link} target="_blank" rel="noreferrer">Open lent copy</a> : null}
        <button ref={lendButton} type="button" className="books__quiet-button" aria-describedby="book-lending-audience" aria-disabled={busy || undefined} onClick={lend}>
          {link ? 'Pass the link on' : 'Lend it'}
        </button>
        {link ? <button type="button" className="books__quiet-button" aria-disabled={busy || undefined} onClick={takeBack}>Take it back</button> : null}
      </div>
      {said ? <p role="status">{said}</p> : null}
    </details>
  );
};

/* A year of books as a shelf of spines: each book finished that year, laid
   flat as its strip of marks, so where each one got you shows across the
   year at a glance. A book read twice that year stands twice. Nothing when
   no book was finished in it. */
export const YearShelf = ({ year, books }) => {
  const read = books.flatMap(book => readingsOf(book, book.marks)
    .filter(reading => reading.finishedOn.startsWith(String(year)))
    .map(reading => ({ ...reading, book, spine: spineOf(reading.marks) })))
    .sort((a, b) => a.finishedOn.localeCompare(b.finishedOn));
  if (!read.length) return null;
  return (
    <section className="books__year" aria-labelledby="books-year">
      <h2 id="books-year">The books you finished</h2>
      <ol>
        {read.map(({ book, finishedOn, marks, spine }) => (
          <li key={`${book._id}-${finishedOn}`}>
            <Link to={`/books/${book._id}`}>
              <span className="books__year-title"><cite>{book.title}</cite>{book.author ? `, ${book.author}` : ''}</span>
              {spine ? (
                <span className="books__spine-strip" aria-hidden="true">
                  {spine.ticks.map(tick => <span key={tick.id} data-kind={tick.kind} style={{ left: `${tick.at * 100}%` }} />)}
                </span>
              ) : null}
              <span className="books__asked">
                {[monthOf(dayOf(finishedOn)), tallyLine(marks), spine?.thickest ? `thickest at ${spine.thickest.label}` : ''].filter(Boolean).join(' · ')}
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
};

/* Bring one mark into view and ink it for a moment, so the eye lands on it. */
const showMark = (id, smooth = false) => {
  const mark = document.querySelector(`[data-highlight-id="highlight-${id}"]`);
  if (!mark) return;
  mark.scrollIntoView?.({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
  if (mark.hasAttribute('tabindex')) mark.focus({ preventScroll: true });
  mark.setAttribute('data-found', '');
  mark.addEventListener('animationend', () => mark.removeAttribute('data-found'), { once: true });
};

/* The spine: the whole book as one strip, a tick for every mark where it
   sits. Ticks overlap and darken, so the stretch where the book got you
   reads as ink before anything is said about it. A tick opens its mark; the
   ticks are a picture of the marks listed below, so they stay out of the tab
   order, and the thickest stretch is a link anyone can follow. */
export const Spine = ({ marks, since }) => {
  const spine = useMemo(() => spineOf(marks, since), [marks, since]);
  const still = usePrefersReducedMotion();
  if (!spine) return null;
  const open = (event) => {
    const { mark } = event.target.dataset;
    if (mark) showMark(mark, !still);
  };
  return (
    <figure className="books__spine" aria-label={`Your marks along the book, to ${spine.end}`}>
      <div className="books__spine-strip" onClick={open} aria-hidden="true">
        {spine.ticks.map(tick => (
          <span key={tick.id} data-mark={tick.id} data-kind={tick.kind} data-earlier={tick.earlier || undefined} title={tick.label} style={{ left: `${tick.at * 100}%` }} />
        ))}
      </div>
      <figcaption>
        {spine.thickest ? (
          <button type="button" onClick={() => showMark(spine.thickest.id, !still)}>Thickest at {spine.thickest.label}</button>
        ) : <span />}
        <span>{spine.end}</span>
      </figcaption>
    </figure>
  );
};

/* Where the book went in your wiki: the pages that cite it or hold a view
   on it, one line each, the way an article ends. Nothing when it went nowhere. */
const Whereabouts = ({ lines }) => (lines.length ? (
  <ul className="article-whereabouts books__whereabouts" aria-label="Where this book went">
    {lines.map(line => <li key={line.id}>{line.lead} <Link to={line.href}>{line.title}</Link>.</li>)}
  </ul>
) : null);

/* The book's quotes set for a box of index cards, one to a card in page
   order, with the book and page under each. Only paper shows them. */
const byPage = mark => mark.page || Number.MAX_SAFE_INTEGER;
const QuoteCards = ({ book, marks }) => (
  <ol className="book-cards" aria-hidden="true">
    {marks.filter(mark => mark.text).sort((a, b) => byPage(a) - byPage(b)).map(mark => (
      <li key={mark._id}>
        <blockquote>{mark.text}</blockquote>
        <p>{[book.title, book.author, mark.page && `p. ${mark.page}`].filter(Boolean).join(' · ')}</p>
      </li>
    ))}
  </ol>
);

/* A book's name is written over where it stands: Enter or leaving it keeps
   the new one, Esc puts the old one back. Saved, it is the page's own again. */
const BookTitle = ({ book, onChange }) => {
  const title = book.title || 'Untitled book';
  const keep = async ({ currentTarget: name }) => {
    const typed = name.textContent.trim();
    if (!typed || typed === title) {
      name.textContent = title;
      return;
    }
    try {
      onChange(await renameBook(book._id, typed));
    } catch (_) {
      name.textContent = title;
    }
  };
  const onKeyDown = (event) => {
    // Enter and Esc inside a Japanese or Chinese composition belong to the composition.
    if (event.nativeEvent.isComposing || !['Enter', 'Escape'].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'Escape') event.currentTarget.textContent = title;
    event.currentTarget.blur();
  };
  return (
    <h1 key={title} id="book-title" className="books__name" contentEditable="plaintext-only" suppressContentEditableWarning spellCheck={false} onBlur={keep} onKeyDown={onKeyDown}>
      {title}
    </h1>
  );
};

// A mark typed at the desk is saved once the server has given it an id.
const isSaved = mark => !mark.unsent && !String(mark._id).startsWith('desk-');

/* One book, at its desk. A link to a passage opens the desk at that mark. */
const Book = ({ id }) => {
  const [searchParams] = useSearchParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const asked = searchParams.get('highlight') || '';
  const { article, highlights, error, addHighlightOptimistic, replaceHighlight, removeHighlight } = useArticleDetail(id);
  useFirstContent(article || error);
  // What changes on the book while it is open: closing it, lending it.
  const [changed, setChanged] = useState(null);
  const change = more => setChanged(held => ({ ...held, ...more }));
  const book = article ? { ...article, ...changed } : null;
  const since = readingSince(book || {});
  const { pages, whereabouts, held } = useSourceWhereabouts(id, highlights, 'book');
  // The margins are asked again when the saved marks change, so each note stays beside its own mark.
  const savedMarks = highlights.filter(isSaved).map(mark => mark._id).join();
  const frameRef = useRef(null);
  const deskRef = useRef(null);
  /* Each mark keeps its door to the view it was filed under, or the offer to
     file it, as it has in the reader. A mark not yet saved has no door. */
  const doorFor = (mark) => (!isSaved(mark) ? null : (
    <>
      {mark.text ? <KeepPassage articleId={id} highlight={mark} /> : null}
      {held.has(String(mark._id)) ? null : <PassageDoor articleId={id} highlightId={mark._id} pages={pages} text={mark.text || ''} />}
    </>
  ));
  useDocumentTitle(book?.title || 'A book', 'Books');
  // The Partner holds this book, its marks standing for the body it has none of.
  useNoeisAgentSurface('agent-surface.library', {
    room: 'library',
    objectType: 'article',
    objectId: id,
    title: book?.title || 'A book',
    orientation: 'Ask the book, using what you marked and wrote.'
  });

  useEffect(() => {
    if (asked && highlights.length) showMark(asked);
  }, [asked, highlights.length]);

  return (
    <main ref={frameRef} className="books books--one" aria-labelledby="book-title" aria-busy={!article && !error}>
      <nav className="books__tools" aria-label="Book">
        <Link to="/books" onClick={state?.fromShelf ? event => {
          if (!followsInThisTab(event)) return;
          event.preventDefault();
          navigate(-1);
        } : undefined}>← Books</Link>
        {book ? <AddToProject kind="book" id={id} title={book.title} className="books__quiet-button" /> : null}
        {book ? <HangInMuseum kind="article" id={id} className="books__quiet-button" /> : null}
        {highlights.some(mark => mark.text) ? <button type="button" className="books__quiet-button" onClick={() => window.print()}>Print as cards</button> : null}
      </nav>
      {error ? <p className="books__quiet" role="alert">{error}</p> : null}
      {book ? (
        <>
          <header className="books__head">
            <BookCover title={book.title} author={book.author} />
            <div>
              {book.author ? <p className="books__author">{book.author}</p> : null}
              <BookTitle book={book} onChange={change} />
              {highlights.length ? <p className="books__record">{tallyLine(highlights)}</p> : null}
              <Lend book={book} onChange={change} />
            </div>
          </header>
          <Spine marks={highlights} since={since} />
          {highlights.length ? null : <BeforeYouStart id={id} />}
          <div ref={deskRef}>
            <BookDesk
              key={article._id}
              article={book}
              marks={highlights}
              arriving={!asked}
              onAdd={addHighlightOptimistic}
              onReplace={replaceHighlight}
              onRemove={removeHighlight}
              onOpenMark={showMark}
              doorFor={doorFor}
            />
          </div>
          {/* Beside a mark, the closest thing you marked in another book or piece, as the reader has. */}
          <ArticleMargins articleId={id} contentRef={deskRef} frameRef={frameRef} blocks={MARK_BLOCKS} contentKey={savedMarks} />
          <Whereabouts lines={whereabouts} />
          <WhatItAdded articleId={id} contentKey={savedMarks} />
          <Closing
            book={book}
            marks={highlights.filter(mark => !isEarlier(mark, since))}
            saved={highlights.every(isSaved)}
            writeUp={pages.find(page => page.createdFrom?.label === `settled-book:${id}`)}
            onChange={change}
          >
            <AskTheAuthor book={book} marks={highlights} onReplace={replaceHighlight} />
          </Closing>
          <QuoteCards book={book} marks={highlights} />
        </>
      ) : null}
    </main>
  );
};

export default function Books() {
  const { id } = useParams();
  return id ? <Book key={id} id={id} /> : <Shelf />;
}
