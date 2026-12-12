import RouteLoadingFallback from '../../layout/RouteLoadingFallback';
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { addWriter, listWriters, markPieceRead, openPiece, readWriter, removeWriter, turnWriter } from '../../api/writers';
import { buildCanonicalArticlePath } from '../../utils/sourceRoutes';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import '../../styles/writers.css';

/* A writer read through: a whole site's pieces bound as one volume in the
   Library, a ribbon at your place, and the next piece waiting on Home.
   The ribbon moves when you finish a piece or choose another, never by the
   clock, so a week away leaves you exactly where you were. */

const FOUND_IN = {
  substack: 'from its Substack archive',
  index: 'from the site’s own index',
  sitemap: 'from the site’s map',
  feed: 'from its feed, so only recent pieces'
};
const yearOf = date => (date ? new Date(date).getFullYear() : null);
const monthYear = date => (date ? new Date(date).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : '');
const pieceCount = count => `${count} ${count === 1 ? 'piece' : 'pieces'}`;

// Opening a piece saves it to the Library the first time, then opens the reader at your place.
const useOpenPiece = (writerId) => {
  const navigate = useNavigate();
  const [opening, setOpening] = useState(null);
  const [failed, setFailed] = useState('');
  const open = async (index, { replace = false } = {}) => {
    setOpening(index);
    setFailed('');
    try {
      const articleId = await openPiece(writerId, index);
      navigate(buildCanonicalArticlePath(articleId), { replace, state: { resumeReading: true } });
    } catch (error) {
      setOpening(null);
      setFailed(error.response?.data?.error || 'That piece did not open. Try it again.');
    }
  };
  return { open, opening, failed };
};

/* Each writer's next piece, one line apiece, for Home. Nothing when you are
   reading through no one. */
export const WritersToday = () => {
  const [writers, setWriters] = useState([]);
  useEffect(() => {
    let live = true;
    listWriters().then(found => live && setWriters(found.filter(writer => writer.current && !writer.done)), () => {});
    return () => { live = false; };
  }, []);
  if (!writers.length) return null;
  return (
    <section className="home__writers" aria-labelledby="home-writers">
      <h2 id="home-writers">Today’s reading</h2>
      <ol>
        {writers.map(({ _id, name, count, current }) => (
          <li key={_id}>
            <span className="home__writers-from">{name} · No. {current.number} of {count}{current.minutes ? ` · ${current.minutes} min` : ''}</span>
            <Link to={`/library/writers/${_id}?open=next`}>{current.title}</Link>
            {current.stopped ? <span className="home__writers-far">You’re {current.stopped}.</span> : null}
          </li>
        ))}
      </ol>
    </section>
  );
};

/* At the top of the Library: the writers you are reading through, and a
   field to paste another's site, folded away until you have one. */
export const WriterShelf = () => {
  const navigate = useNavigate();
  const [writers, setWriters] = useState(null);
  const [site, setSite] = useState('');
  const [finding, setFinding] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    listWriters().then(found => live && setWriters(found), () => live && setWriters([]));
    return () => { live = false; };
  }, []);
  const find = async (event) => {
    event.preventDefault();
    setFinding(true);
    setError('');
    try {
      const writer = await addWriter(site.trim());
      navigate(`/library/writers/${writer._id}`);
    } catch (failure) {
      setFinding(false);
      setError(failure.response?.data?.error || 'That site could not be read just now.');
    }
  };
  if (!writers) return null;
  return (
    <section className="writers" aria-labelledby={writers.length ? 'writers-title' : undefined}>
      {writers.length ? <>
        <h2 id="writers-title">Writers <span>read through, one piece at a time</span></h2>
        <ol className="writers__list">
          {writers.map(writer => (
            <li key={writer._id}>
              <Link to={`/library/writers/${writer._id}`}>
                <span className="writers__name">{writer.name}</span>
                <span className="writers__where">
                  {writer.done ? `All ${pieceCount(writer.count)} read` : `No. ${writer.current.number} of ${writer.count}: ${writer.current.title}`}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </> : null}
      <details className="writers__more" open={Boolean(error) || undefined}>
        <summary>{writers.length ? 'Read another writer through' : 'Read a writer’s whole site through, one piece a day'}</summary>
        <form className="writers__add" onSubmit={find}>
          <input
            aria-label="A writer’s site"
            value={site}
            placeholder="Paste a writer’s site, like paulgraham.com"
            inputMode="url"
            autoCapitalize="none"
            spellCheck={false}
            onChange={event => setSite(event.target.value)}
          />
          <button type="submit" disabled={finding || !site.trim()}>{finding ? 'Reading their site…' : 'Find their pieces'}</button>
        </form>
        {error ? <p className="writer__quiet" role="alert">{error}</p> : null}
      </details>
    </section>
  );
};

/* "At one a day" said as a month: the day the last unread piece comes up. */
const lastDay = (unread) => {
  if (!unread) return '';
  const day = new Date();
  day.setDate(day.getDate() + unread - 1);
  return day.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
};

/* One writer's volume: the piece under the ribbon, then every piece in the
   order you read them, years hanging in the margin where the site gives them. */
export const Writer = ({ id }) => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [writer, setWriter] = useState(null);
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const { open, opening, failed } = useOpenPiece(id);
  const arrivingToOpen = searchParams.get('open') === 'next';
  useDocumentTitle(writer?.name || 'A writer', 'Library');

  useEffect(() => {
    let live = true;
    readWriter(id).then(found => live && setWriter(found), () => live && setError('This writer could not be read just now.'));
    return () => { live = false; };
  }, [id]);

  // From Home or the Morning Paper, "open the next one" goes straight to it.
  const opened = useRef(false);
  useEffect(() => {
    if (!arrivingToOpen || !writer?.current || writer.done || opened.current) return;
    opened.current = true;
    open(writer.current.index, { replace: true });
  }, [arrivingToOpen, writer]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = promise => promise.then(found => found && setWriter(found), () => setError('That did not save. Try it again.'));
  const takeOff = async () => {
    try {
      await removeWriter(id);
      navigate('/library');
    } catch (_) {
      setError('This writer could not be put down just now.');
    }
  };

  if (!writer) {
    return <main className="writer" aria-busy={!error}>{error ? <p className="writer__quiet" role="alert">{error}</p> : <RouteLoadingFallback label="Loading writer" />}</main>;
  }
  const { current } = writer;
  const pieces = writer.newestFirst ? [...writer.pieces].reverse() : writer.pieces;
  const unread = writer.count - writer.read;
  const dated = pieces.some(piece => piece.publishedAt);
  return (
    <main className="writer" aria-labelledby="writer-name">
      <nav className="writer__tools" aria-label="Writer"><Link to="/library">← Library</Link></nav>
      <header className="writer__head">
        <h1 id="writer-name">{writer.name}</h1>
        <p className="writer__quiet">
          {writer.site} · {pieceCount(writer.count)}, bound {FOUND_IN[writer.foundIn]} on {new Date(writer.foundAt).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}
        </p>
        <p className="writer__pace">
          {writer.done ? `You’ve read all ${writer.count}.` : `${writer.read} read. At one a day you reach the last in ${lastDay(unread)}.`}
        </p>
      </header>

      {error ? <p className="writer__quiet" role="alert">{error}</p> : null}

      {current && !writer.done ? (
        <section className="writer__tonight" aria-labelledby="writer-tonight">
          <p className="writer__label">Next, No. {current.number}</p>
          <h2 id="writer-tonight">{current.title}</h2>
          <p className="writer__quiet">{[monthYear(current.publishedAt), current.minutes && `${current.minutes} minutes`].filter(Boolean).join(' · ')}</p>
          <p className="writer__far">
            {current.stopped
              ? `You’re ${current.stopped}. It opens at the paragraph you last touched.`
              : 'It stays here until you read it or choose another, however long that takes.'}
          </p>
          <div className="writer__actions">
            <button type="button" className="writer__open" disabled={opening !== null} onClick={() => open(current.index)}>
              {opening === current.index ? 'Opening…' : current.stopped ? 'Open at the ribbon →' : 'Start reading →'}
            </button>
            <button type="button" className="writer__quiet-button" onClick={() => change(markPieceRead(id, current.index))}>I’ve read it</button>
          </div>
          {failed ? <p className="writer__quiet" role="alert">{failed}</p> : null}
        </section>
      ) : null}

      <div className="writer__order" role="group" aria-label="Order">
        <button type="button" aria-pressed={!writer.newestFirst} onClick={() => change(turnWriter(id, false))}>In the order written</button>
        <button type="button" aria-pressed={writer.newestFirst} onClick={() => change(turnWriter(id, true))}>Newest first</button>
      </div>

      <ol className="writer__contents" data-dated={dated || undefined} aria-label={`${writer.name}, every piece`}>
        {pieces.map((piece, at) => {
          const year = yearOf(piece.publishedAt);
          const hangs = year && year !== yearOf(pieces[at - 1]?.publishedAt);
          const ribbon = current && piece.index === current.index && !writer.done;
          return (
            <li key={piece.url} data-read={piece.read || undefined} data-ribbon={ribbon || undefined}>
              {dated ? <span className="writer__year" aria-hidden={!hangs}>{hangs ? year : ''}</span> : null}
              <button type="button" onClick={() => open(piece.index)} disabled={opening !== null}>
                {piece.title}
                {ribbon ? <span className="writer__ribbon-note"> · the ribbon is here</span> : null}
              </button>
              <span className="writer__state">{opening === piece.index ? 'opening…' : piece.read ? 'read' : piece.stopped || ''}</span>
            </li>
          );
        })}
      </ol>

      <div className="writer__leave">
        {leaving ? <>
          <span className="writer__quiet">Stop reading {writer.name} through? What you read stays in your Library.</span>
          <button type="button" className="writer__quiet-button" onClick={takeOff}>Stop</button>
          <button type="button" className="writer__quiet-button" onClick={() => setLeaving(false)}>Keep reading</button>
        </> : <button type="button" className="writer__quiet-button" onClick={() => setLeaving(true)}>Stop reading through</button>}
      </div>
    </main>
  );
};

export default function WriterPage() {
  const { writerId } = useParams();
  return <Writer key={writerId} id={writerId} />;
}
