import { useFirstContent } from '../navigation/firstContent';
import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { inkPiece, rehang, saveMuseum, strikePiece } from '../api/museum';
import HangInMuseum from '../components/museum/HangInMuseum';
import MuseumWall from '../components/museum/MuseumWall';
import PieceSheet from '../components/museum/PieceSheet';
import useOwnMuseum from '../components/museum/useOwnMuseum';
import { museumPath, roomHeading } from '../components/museum/museumModel';
import useDocumentTitle from '../hooks/useDocumentTitle';

const ADDRESS = `${window.location.host}${museumPath()}/`;
const said = error => error?.response?.data?.error || 'That did not save.';

// The wall's name, address and opening line, and whether visitors may come in.
function WallSettings({ museum }) {
  const { name, handle, intro, showRooms = false } = museum;
  const ink = museum.pieces.filter(piece => !piece.pencil);
  const [form, setForm] = useState({ name, handle, intro, showRooms });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [initiallyOpen] = useState(!museum.open);
  useEffect(() => setForm({ name, handle, intro, showRooms }), [name, handle, intro, showRooms]);
  const set = key => event => setForm(current => ({ ...current, [key]: event.target.value }));
  const save = async (open = museum.open) => {
    if (busy) return;
    setBusy(true);
    setNote('');
    try {
      const changingVisibility = open !== museum.open;
      // Closing uses the saved address and leaves unsubmitted form edits alone.
      await saveMuseum(changingVisibility ? (open ? { ...form, open } : { open }) : form);
      setNote(changingVisibility ? (open ? 'Wall opened to visitors.' : 'Wall closed. Its public links no longer open.') : 'Wall settings saved.');
    } catch (error) {
      setNote(said(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="museum-settings" open={initiallyOpen}>
      <summary>Wall settings · {museum.open ? 'Open to visitors' : 'Private'}</summary>
      <form onSubmit={event => { event.preventDefault(); save(); }}>
        <label>
          <span>Whose wall</span>
          <input value={form.name} maxLength={80} onChange={set('name')} placeholder="Your name" />
        </label>
        <label>
          <span>Address</span>
          <span className="museum-settings__address">{ADDRESS}<input value={form.handle} maxLength={30} onChange={set('handle')} placeholder="your-name" aria-label="Address" /></span>
        </label>
        <label className="is-wide">
          <span>A line for visitors</span>
          <textarea rows={2} maxLength={280} value={form.intro} onChange={set('intro')} placeholder="What these pieces have in common" />
        </label>
        {ink.length > 0 && <div className="museum-settings__rooms">
          <label>
            <input type="checkbox" checked={form.showRooms} onChange={event => setForm({ ...form, showRooms: event.target.checked })} />
            Show room headings in the portrait
          </label>
          <p>Name a room when editing a label. Adjacent pieces in the same room share one heading. Your order stays intact.</p>
          {form.showRooms && <ol aria-label="Room preview">
            {ink.map((piece, i) => {
              const heading = roomHeading(ink, i);
              return <li key={piece.accession}>
                {heading && <strong>{heading}</strong>}
                <span>{String(i + 1).padStart(2, '0')} · {piece.title || piece.passage}</span>
              </li>;
            })}
          </ol>}
        </div>}
        <div className="museum-settings__sharing">
          {museum.open || museum.pieces.length ? (
            <p id="museum-sharing-audience">Anyone with the address can see the pieces on this wall and their labels. Closing the wall takes the wall and individual piece links offline.</p>
          ) : null}
          <div className="museum-settings__actions">
            <button type="submit" className="museum-button" aria-disabled={busy || undefined}>Save</button>
            {museum.open || museum.pieces.length ? (
              <button type="button" className="museum-button is-primary" aria-describedby="museum-sharing-audience" aria-disabled={busy || undefined} onClick={() => save(!museum.open)}>
                {museum.open ? 'Close the wall' : 'Open the wall'}
              </button>
            ) : null}
            {museum.open ? <a href={museumPath(museum.handle)} target="_blank" rel="noreferrer">Open visitor page</a> : null}
          </div>
          {note ? <p role="status">{note}</p> : null}
        </div>
      </form>
    </details>
  );
}

/* Your own museum: the wall as visitors see it, with your hands on it. Each
   piece can be relabelled or moved along the wall, and the things you kept
   for good wait below it to be hung. */
export default function MuseumEditor() {
  const own = useOwnMuseum();
  useFirstContent(own);
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState(null);
  useDocumentTitle('Museum');
  const open = params.get('piece') || '';
  if (!own) return <main className="museum" aria-busy="true"><p className="museum-empty" role="status">Opening your museum…</p></main>;
  const { museum, kept } = own;
  if (!museum) return <main className="museum"><p className="museum-empty" role="alert">Your museum could not be reached just now.</p></main>;

  const order = museum.pieces.map(piece => piece.accession);
  const move = (accession, step) => {
    const from = order.indexOf(accession);
    const to = from + step;
    if (to < 0 || to >= order.length) return;
    const next = [...order];
    [next[from], next[to]] = [next[to], next[from]];
    rehang(next);
  };
  const ownerActions = piece => (
    <div className="museum-entry__owner">
      {piece.pencil ? (
        <>
          <button type="button" className="is-primary" onClick={() => inkPiece(piece.accession)}>Ink it onto the wall</button>
          <button type="button" onClick={() => strikePiece(piece.accession)}>Strike it</button>
        </>
      ) : null}
      <button type="button" onClick={() => setEditing(piece)}>Edit the label</button>
      <button type="button" disabled={piece.accession === order[0]} onClick={() => move(piece.accession, -1)}>Hang earlier</button>
      <button type="button" disabled={piece.accession === order.at(-1)} onClick={() => move(piece.accession, 1)}>Hang later</button>
    </div>
  );

  return (
    <main className="museum-page">
      <MuseumWall
        museum={museum}
        open={open}
        onOpen={next => setParams(next ? { piece: next } : {}, { replace: Boolean(open) })}
        ownerActions={ownerActions}
        head={<><WallSettings museum={museum} /><a href="/forum">Visit the Forum →</a></>}
      >
        {!museum.pieces.length ? <p className="museum-empty">Hang the first piece from anything you have highlighted, or from a page of your own.</p> : null}
        {kept.length ? (
          <section className="museum-kept" aria-labelledby="museum-kept-title">
            <h2 id="museum-kept-title">Kept for good, not yet hung</h2>
            <p>You marked these to keep. Any of them can go on the wall.</p>
            <ul>
              {kept.map(item => (
                <li key={`${item.kind}:${item.id}`}>
                  <span className="museum-kept__title">{item.title}{item.passage ? <q>{item.passage}</q> : null}</span>
                  <HangInMuseum kind={item.kind} id={item.id} passage={item.passage} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </MuseumWall>
      {editing ? <PieceSheet kind={editing.kind} id={editing.id} onClose={() => setEditing(null)} /> : null}
    </main>
  );
}
