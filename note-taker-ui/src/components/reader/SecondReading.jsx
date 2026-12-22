import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { cancelHandoff, getHandoff, readingAgents, requestReading, reviewReading } from '../../api/handoffs';
import { formatSurfaceDate } from '../../utils/dateDisplay';
import ReaderDetails from './ReaderDetails';
import { waitingLine } from '../handoff/waitingLine';

const CHECK_INTERVAL = 5000;
const CHECK_LIMIT = 12;
const PICKUP_INTERVAL = 30000;
const isPending = handoff => ['waiting', 'taken'].includes(handoff?.status);

// Whether a connection has ever asked Noeis for work: it only sees a request when it asks.
const checked = ({ checkedAt }) => (checkedAt ? 'checked ' + formatSurfaceDate(checkedAt) : 'never checks for work');

function readerOptions(readers) {
  const seen = new Map();
  return readers.map(({ id, label, work, checkedAt }) => {
    let name = id === 'noeis' ? label + ' · built in, starts now' : [label, work && 'Work', checked({ checkedAt })].filter(Boolean).join(' · ');
    const number = (seen.get(name) || 0) + 1;
    seen.set(name, number);
    if (number > 1) name += ' (' + number + ')';
    return <option key={id} value={id}>{name}</option>;
  });
}

export function AskForReading({ articleId, again, onRequested }) {
  const [choices, setChoices] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const ask = async event => {
    event.preventDefault();
    const to = event.currentTarget.elements.agent?.value;
    setBusy(true);
    setError('');
    try {
      if (!choices) return setChoices(await readingAgents());
      const handoff = await requestReading(articleId, to, Boolean(choices.detailed));
      setChoices(null);
      onRequested(handoff);
    } catch (err) {
      setError(err.response?.data?.error || 'Could not reach your agent. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="reading-request" data-reader-control onSubmit={ask}>
      {choices && <>
        {choices.readers.length ? <>
          <div className="reading-options">
            <label>With <select name="agent" disabled={busy}>{readerOptions(choices.readers)}</select></label>
            {choices.detailedAsk && <label>Summary <select disabled={busy} onChange={event =>
              setChoices({ ...choices, detailed: event.target.value === 'detailed' })}>
              <option value="short">Brief</option>
              <option value="detailed">Detailed</option>
            </select></label>}
          </div>
          <p>{choices.detailed ? choices.detailedAsk : choices.ask}</p>
        </> : <Link to="/connections">Connect an agent with write access</Link>}
      </>}
      {choices?.readers.length !== 0 && <button disabled={busy} type="submit">
        {choices ? 'Request reading' : again ? 'Ask again' : 'Ask my agent'}
      </button>}
      {choices && <button type="button" disabled={busy} onClick={() => { setChoices(null); setError(''); }}>Cancel</button>}
      {choices && choices.readers.length > 0 && <small>An agent sees this the next time it checks Noeis. <Link to="/connections">Connect another</Link></small>}
      {error && <span role="alert">{error}</span>}
    </form>
  );
}

function Takeaways({ handoff, save, busy }) {
  const { reading, takenBy } = handoff;
  if (reading.decision === 'strike') return <p>Reading struck. <button disabled={busy} onClick={() => save({ decision: null })}>Undo</button></p>;
  const inked = reading.decision === 'ink';
  return (
    <ReaderDetails defaultOpen summary={<>
      <strong>{takenBy}’s takeaways</strong><small>{inked ? 'Inked' : 'In pencil'}</small>
      <span className="reading-fold" aria-hidden="true" />
    </>}>
      <ol>
        {reading.takeaways.map(({ text, quote, kept }, index) => (
          <li key={quote}>
            <button type="button" className="takeaway-keep" aria-label={`Keep takeaway ${index + 1}`}
              aria-pressed={Boolean(kept)} disabled={busy} onClick={() => save({ index, kept: !kept })}>
              <svg width="16" height="20" viewBox="0 0 18 22" aria-hidden="true">
                <path d="M3 2.5h12V20l-6-4.3L3 20Z" fill={kept ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.5" />
              </svg>
            </button>
            {text}
            <ReaderDetails summary="Passage"><blockquote>{quote}</blockquote></ReaderDetails>
          </li>
        ))}
      </ol>
      <h2>Summary</h2>
      <p className="reading-summary">{reading.summary}</p>
      <button disabled={busy} onClick={() => save({ decision: inked ? null : 'ink' })}>{inked ? 'Undo ink' : 'Ink it'}</button>
      <button disabled={busy} onClick={() => save({ decision: 'strike' })}>Strike it</button>
      <span role="status">{reading.takeaways.some(item => item.kept) && 'Bookmarked on this article'}</span>
    </ReaderDetails>
  );
}

export default function SecondReading({ articleId, latest, initial, hidden, onRequested = () => {} }) {
  const [handoff, setHandoff] = useState(initial);
  const [id, setId] = useState(latest);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const loaded = Boolean(handoff);
  const pending = isPending(handoff);

  useEffect(() => {
    if (hidden || busy || error || (loaded && !pending)) return undefined;
    let live = true;
    let timer;
    // Spread the same check budget over a connected agent's pickup window.
    let attempts = 0;
    let checking = false;
    const refresh = async () => {
      clearTimeout(timer);
      if (document.hidden || checking) return;
      checking = true;
      try {
        const next = await getHandoff(id);
        if (!live) return;
        if (!next.reading || next.context.id !== articleId) throw new Error();
        setHandoff(next);
        if (isPending(next) && ++attempts < CHECK_LIMIT) {
          const waiting = next.status === 'waiting' && next.to !== 'noeis';
          timer = setTimeout(refresh, waiting ? PICKUP_INTERVAL : CHECK_INTERVAL);
        }
      } catch (_) {
        if (live) setError('Could not load the second reading.');
      } finally {
        checking = false;
      }
    };
    if (!loaded) refresh();
    else timer = setTimeout(refresh, CHECK_INTERVAL);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [id, articleId, hidden, busy, error, pending, loaded]);

  const load = target => {
    setError('');
    setHandoff(null);
    setId(target);
  };
  const save = async change => {
    setBusy(true);
    setError('');
    try {
      if (change) setHandoff(await reviewReading(id, change));
      else { await cancelHandoff(id); load(id); }
    } catch (_) {
      setError('That change was not confirmed. Check the current reading.');
    } finally {
      setBusy(false);
    }
  };

  const wait = handoff?.status === 'waiting' ? waitingLine(handoff) : {};
  const toNoeis = async () => {
    setBusy(true);
    setError('');
    try {
      // One step on the server: the waiting request is called off only if Noeis takes it.
      onRequested(await requestReading(articleId, 'noeis', Boolean(handoff.reading.detailed), { replace: true }));
    } catch (err) {
      setError(err.response?.data?.error || 'Noeis could not take it. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="second-reading" data-reader-control hidden={hidden} aria-label="Second reading">
      {!loaded && !error && <p role="status">Opening the second reading…</p>}
      {handoff?.reading.summary && <Takeaways handoff={handoff} save={save} busy={busy} />}
      {pending && <p role="status">
        {handoff.status === 'taken' ? `${handoff.takenBy} is reading.` : wait.text}
        {wait.offer && <button disabled={busy} onClick={toNoeis}>Give it to Noeis</button>}
        <button disabled={busy} onClick={() => load(id)}>Check now</button>
        <button disabled={busy} onClick={() => save()}>Call it off</button>
      </p>}
      {handoff?.status === 'cancelled' && <p>Reading cancelled.</p>}
      {handoff?.status === 'done' && !handoff.reading.summary && <p role="status">{handoff.did}</p>}
      {error && <p role="alert">{error} <button disabled={busy} onClick={() => load(id)}>Reload</button></p>}
      {handoff?.reading.previous && <button disabled={busy} onClick={() => load(handoff.reading.previous)}>Earlier reading</button>}
      {id !== latest && <button disabled={busy} onClick={() => load(latest)}>Latest reading</button>}
    </section>
  );
}
