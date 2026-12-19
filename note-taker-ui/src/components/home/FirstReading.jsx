import React, { useContext, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { importPastedText, importPastedUrl } from '../../api/imports';
import { passageTitle } from '../../pages/welcomeModel';
import TourContext from '../../tour/TourContext';
import { linkFrom } from '../../utils/linkFrom';
import { buildCanonicalArticlePath } from '../../utils/sourceRoutes';
import './firstReading.css';

export function ImportPrivacy() {
  return <small className="reading-privacy">Private by default. AI services may process saved text for search and suggestions. <Link to="/privacy" target="_blank" rel="noreferrer">Privacy</Link></small>;
}

export default function FirstReading({ reads }) {
  const tour = useContext(TourContext);
  const [draft, setDraft] = useState('');
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const capture = useRef();
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => { here.current = false; };
  }, []);

  async function save(shortReadId) {
    const text = draft.trim();
    if (busy || (!shortReadId && !text)) return;
    setBusy(shortReadId || 'paste');
    setError('');
    try {
      const url = !shortReadId && linkFrom(text);
      let result;
      if (shortReadId) result = await importPastedText({ shortReadId });
      else if (url) result = await importPastedUrl({ url });
      else {
        // A retry after a lost response must reopen the original copy.
        capture.current ||= window.crypto?.randomUUID?.();
        result = await importPastedText({ text, title: passageTitle(text), captureId: capture.current });
      }
      if (!here.current) return;
      const { article, existing } = result;
      if (!article?._id) throw new Error();
      tour.saved(buildCanonicalArticlePath(article._id), article, existing ? 'Already in Library' : 'Saved to Library');
    } catch (failure) {
      if (!here.current) return;
      setError(failure.response?.data?.error || 'Couldn’t confirm the save. Try again.');
      setBusy('');
    }
  }

  return <>
    <section className="home__reading first-reading" aria-label="Add reading">
      <div className="home__lead">
        <h2>What are you reading?</h2>
        <form onSubmit={event => { event.preventDefault(); save(); }}>
          <textarea aria-label="Paste a link or passage" placeholder="Paste a link or passage" rows={1}
            value={draft} disabled={!!busy} onChange={event => {
              capture.current = null;
              setDraft(event.target.value);
              setError('');
            }} />
          <button disabled={!!busy || !draft.trim()} type="submit">{busy === 'paste' ? 'Saving…' : 'Save →'}</button>
        </form>
        {error && <p role="alert">{error}</p>}
        <div className="home__reading-actions">
          <Link to="/library/import" className="reading-import"><span aria-hidden="true">↓</span> Import</Link>
          <Link to="/library">Browse Library <span aria-hidden="true">→</span></Link>
        </div>
        <ImportPrivacy />
      </div>
      <img className="home__print" src="/public-site/archipelago.svg" width="640" height="426" alt="" />
    </section>
    {reads.length > 0 && <section className="short-reads" aria-label="From the Library">
      <div className="home__section-head">
        <h2>From the Library</h2>
        {reads.length > 3 && <button type="button" className="tour-link" disabled={!!busy}
          onClick={() => setOffset(offset + 3 >= reads.length ? 0 : offset + 3)}>More reads ↻</button>}
      </div>
      <div className="short-reads__list" aria-live="polite">
        {reads.slice(offset, offset + 3).map(read => (
          <button type="button" disabled={!!busy} key={read.id} onClick={() => save(read.id)}>
            <span>{read.title}<small>{read.topic} · {read.minutes} min</small></span>
            <span aria-hidden="true">{busy === read.id ? '…' : '→'}</span>
          </button>
        ))}
      </div>
    </section>}
  </>;
}
