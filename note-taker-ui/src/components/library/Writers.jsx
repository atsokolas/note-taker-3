import RouteLoadingFallback from '../../layout/RouteLoadingFallback';
import React, { useEffect, useRef, useState } from 'react';
import LibraryLinks from './LibraryLinks';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { markPieceRead, openPiece, readWriter, removeWriter, turnWriter } from '../../api/writers';
import { buildCanonicalArticlePath } from '../../utils/sourceRoutes';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import WriterCover from './WriterCover';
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
  const { state } = useLocation();
  const [opening, setOpening] = useState(null);
  const [failed, setFailed] = useState('');
  const open = async (index, { replace = false } = {}) => {
    setOpening(index);
    setFailed('');
    try {
      const articleId = await openPiece(writerId, index);
      const resume = replace && state?.readingTrail ? { resumeReading: true, readingTrail: state.readingTrail } : { resumeReading: true };
      navigate(buildCanonicalArticlePath(articleId), { replace, state: resume });
    } catch (error) {
      setOpening(null);
      setFailed(error.response?.data?.error || 'That piece did not open. Try it again.');
    }
  };
  return { open, opening, failed };
};

/* "At one a day" said as a month: the day the last unread piece comes up. */
export const lastDay = (unread) => {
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
  const requested = searchParams.get('piece');
  const arrivingToOpen = searchParams.get('open') === 'next' || requested !== null;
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
    const piece = requested === null ? writer.current : writer.pieces[Number(requested)];
    if (piece) open(piece.index, { replace: true });
  }, [arrivingToOpen, writer, requested]); // eslint-disable-line react-hooks/exhaustive-deps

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
      <nav className="writer__tools" aria-label="Writer"><LibraryLinks /></nav>
      <header className="writer__head">
        <WriterCover name={writer.name} />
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
              {opening === current.index ? 'Opening…' : current.stopped ? 'Resume reading' : 'Start reading'}
            </button>
            <button type="button" className="writer__quiet-button" onClick={() => change(markPieceRead(id, current.index))}>Mark as read</button>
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
