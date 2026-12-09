import React, { useState } from 'react';
import api from '../../api';
import { Button } from '../ui';
import { SettingsBlock, SettingsSection } from './SettingsShell';

// What the file held, said as one sentence after it downloads.
const countsOf = (payload = {}) => {
  const n = key => (Array.isArray(payload[key]) ? payload[key].length : 0);
  const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
  return `${plural(n('articles'), 'article', 'articles')}, ${plural(n('highlights'), 'highlight', 'highlights')}, `
    + `${plural(n('notebookEntries'), 'note', 'notes')} and ${plural(n('collections'), 'collection', 'collections')}.`;
};

const save = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};

const auth = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });

/* Two ways to take your library with you, each one click. */
const DataSection = () => {
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const run = (which, work, failed) => async () => {
    setBusy(which);
    setStatus('');
    setError('');
    try {
      setStatus(await work());
    } catch (err) {
      setError(err.response?.data?.error || failed);
    } finally {
      setBusy('');
    }
  };

  const downloadJson = run('json', async () => {
    const res = await api.get('/api/export/json', auth());
    save(new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' }), `noeis-export-${new Date().toISOString().slice(0, 10)}.json`);
    return `Downloaded ${countsOf(res.data)}`;
  }, 'That export did not download. Try again.');

  const downloadPdfZip = run('pdf', async () => {
    const res = await api.get('/api/export/pdf-zip', { ...auth(), responseType: 'blob' });
    save(new Blob([res.data], { type: 'application/zip' }), 'noeis-export-pdfs.zip');
    return 'Downloaded your reading copy.';
  }, 'The reading copy did not download. Try again.');

  return (
    <SettingsSection title="Your data" lede="Take your library with you, whenever you like.">
      <SettingsBlock
        id="export-json"
        title="Your library, as one file"
        help="Articles, highlights, notes, collections, tags and saved views, as JSON. Wiki pages are not in it yet; passwords and agent tokens never are."
      >
        <Button onClick={downloadJson} disabled={Boolean(busy)}>{busy === 'json' ? 'Gathering it…' : 'Download the file'}</Button>
      </SettingsBlock>

      <SettingsBlock
        title="A reading copy"
        help="Articles, highlights and notes as PDFs in one zip, to read anywhere. It cannot be brought back into Noeis."
      >
        <Button onClick={downloadPdfZip} disabled={Boolean(busy)}>{busy === 'pdf' ? 'Gathering it…' : 'Download the reading copy'}</Button>
      </SettingsBlock>

      {status ? <p className="settings-redesign__receipt" role="status">{status}</p> : null}
      {error ? <p className="settings-redesign__receipt is-error" role="alert">{error}</p> : null}
    </SettingsSection>
  );
};

export default DataSection;
