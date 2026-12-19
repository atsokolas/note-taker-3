import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { connectReadwiseToken, importExportFiles, syncReadwiseConnection } from '../api/imports';
import { ImportPrivacy } from '../components/home/FirstReading';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { TourButton } from '../tour/TourContext';
import { buildCanonicalArticlePath } from '../utils/sourceRoutes';
import { READWISE_TOKEN_URL, readwiseReceipt } from './welcomeModel';
import '../styles/importReading.css';

function Receipt({ result }) {
  const article = result.importedArticleIds?.[0] || result.heldArticleIds?.[0];
  const note = result.importedEntryIds?.[0];
  const landed = article || note || result.importedArticles || result.importedNotes || result.importedHighlights;
  return (
    <section className="import-result" aria-label="Import result">
      <p role="status">{result.summary || 'No new reading found.'}</p>
      {Array.from(new Set(result.warnings)).map(warning => <p key={warning}>{warning}</p>)}
      <div>
        {article && <Link to={buildCanonicalArticlePath(article)}>Open source →</Link>}
        {note && <Link to={'/think?tab=notebook&entryId=' + encodeURIComponent(note)}>Open note →</Link>}
        <Link to="/library">Browse Library</Link>
        {landed ? <TourButton>Show me around →</TourButton> : null}
      </div>
    </section>
  );
}

export default function ImportReading() {
  useDocumentTitle('Import');
  const [files, setFiles] = useState([]);
  const [token, setToken] = useState('');
  const [connectionId, setConnectionId] = useState('');
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  async function submit(event, kind) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setResult(null);
    setBusy(kind);
    try {
      if (kind === 'files') {
        setResult(await importExportFiles(files));
      } else {
        let id = connectionId;
        if (!id) {
          const connection = await connectReadwiseToken({ apiToken: token.trim() });
          id = connection?._id || connection?.id;
          if (!id) throw new Error();
          setConnectionId(id);
          setToken('');
        }
        const data = await syncReadwiseConnection({ connectionId: id });
        setResult({ ...data, summary: readwiseReceipt(data) });
      }
    } catch (failure) {
      setError(failure.response?.data?.error || 'Couldn’t confirm the import. Check your Library or try again.');
    } finally {
      setBusy('');
    }
  }

  return (
    <main className="bring-reading">
      <Link to="/">← Home</Link>
      <h1>Bring your reading</h1>
      <ImportPrivacy />
      {error && <p role="alert">{error}</p>}
      {result && <Receipt result={result} />}
      <form onSubmit={event => submit(event, 'files')}>
        <h2><label htmlFor="exports">Kindle, CSV or notes</label></h2>
        <p>Choose Kindle’s My Clippings.txt or a Readwise CSV for your Library. Text and Markdown notes go to Think.</p>
        <input id="exports" type="file" multiple accept=".txt,.md,.markdown,.csv" disabled={!!busy}
          onChange={event => { setFiles(Array.from(event.target.files)); setResult(null); setError(''); }} />
        <button disabled={!!busy || !files.length}>{busy === 'files' ? 'Importing…' : 'Import files'}</button>
      </form>
      <form onSubmit={event => submit(event, 'readwise')}>
        <h2>Readwise</h2>
        {connectionId ? <p>Connected. You can sync again or manage the connection in <Link to="/connections#sources">Connections</Link>.</p>
          : <>
            <p>Use your <a href={READWISE_TOKEN_URL} target="_blank" rel="noreferrer">Readwise access token ↗</a> to connect your account and import highlights.</p>
            <input type="password" autoComplete="off" aria-label="Readwise access token" placeholder="Readwise access token"
              disabled={!!busy} value={token} onChange={event => setToken(event.target.value)} />
          </>}
        <button disabled={!!busy || (!connectionId && !token.trim())}>
          {busy === 'readwise' ? 'Syncing…' : connectionId ? 'Sync Readwise' : 'Connect and import'}
        </button>
      </form>
      <Link to="/connections#sources">More ways to import →</Link>
    </main>
  );
}
