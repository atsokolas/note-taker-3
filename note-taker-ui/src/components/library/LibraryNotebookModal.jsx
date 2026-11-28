import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../ui';
import useNotebookEntries from '../../hooks/useNotebookEntries';
import api from '../../api';

const LibraryNotebookModal = ({ open, highlight, onClose, onSend }) => {
  const { entries, loading, error } = useNotebookEntries({ enabled: open });
  const [selectedId, setSelectedId] = useState('');
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [sendError, setSendError] = useState('');
  const [pendingEntry, setPendingEntry] = useState(null);
  const searchRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setSelectedId('');
    setQuery('');
    setPendingEntry(null);
    setSendError('');
    const previous = document.activeElement;
    searchRef.current?.focus();
    return () => previous?.focus();
  }, [open]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(entry => (entry.title || '').toLowerCase().includes(q));
  }, [entries, query]);

  if (!open) return null;

  const send = async (create = false) => {
    if (creating) return;
    setCreating(true);
    setSendError('');
    let entryId = create ? pendingEntry?._id : selectedId;
    try {
      if (!entryId && create) {
        const { data } = await api.post('/api/notebook', { title: query.trim(), content: '', blocks: [] });
        if (!data?._id) throw new Error('Notebook returned no entry.');
        entryId = data._id;
        setPendingEntry(data);
      }
      if (entryId) await onSend(highlight, entryId);
    } catch (_) {
      setSendError(entryId ? 'The passage could not be added. Try again.' : 'The note could not be created. Try again.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div
        className="modal-content"
        role="dialog"
        aria-modal="true"
        aria-labelledby="library-note-picker"
        style={{ maxWidth: 520 }}
        onKeyDown={event => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          onClose();
        }}
      >
        <div className="modal-header">
          <h3 id="library-note-picker">Add to a note</h3>
          <button className="icon-button" aria-label="Close" onClick={onClose}>×</button>
        </div>
        {loading && <p className="muted small">Loading notebook…</p>}
        {sendError && <p role="alert" className="status-message error-message">{sendError}</p>}
        {error && <p className="status-message error-message">{error}</p>}
        {!loading && entries.length === 0 && (
          <p className="muted small">No notes yet.</p>
        )}
        <label className="feedback-field">
          <span>Search or name a new entry</span>
          <input
            ref={searchRef}
            type="text"
            disabled={creating}
            value={query}
            onChange={(event) => { setQuery(event.target.value); setPendingEntry(null); }}
            placeholder="Search notebook..."
          />
        </label>
        <div className="library-folder-picker">
          {filteredEntries.map(entry => (
            <Button variant="quiet"
              key={entry._id}
              className={selectedId === entry._id ? 'is-active' : ''}
              aria-pressed={selectedId === entry._id}
              onClick={() => setSelectedId(entry._id)}
            >
              {entry.title || 'Untitled note'}
            </Button>
          ))}
        </div>
        <div className="modal-actions" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button onClick={() => send(true)} disabled={creating || !query.trim()}>
            {creating ? 'Saving…' : pendingEntry ? 'Retry adding passage' : 'Create new'}
          </Button>
          <Button onClick={() => send()} disabled={!selectedId || creating}>
            {creating ? 'Opening…' : 'Send and open'}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default LibraryNotebookModal;
