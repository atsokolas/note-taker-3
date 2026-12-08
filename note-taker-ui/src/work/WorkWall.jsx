import React, { useEffect, useRef, useState } from 'react';
import { notesOf, putNoteOnBoard, writeNote } from './workProjects';
import { daysBetween } from './workOutstanding';
import { dayInZone, displayDay } from './workPlannerModel';

// A project's board, hung as a whiteboard you leave up overnight. Click anywhere and write a note, as long as
// you like; click a note to keep writing in it. The words are the board's own lines, the same ones its page
// lays out in columns, so they sync and agents read them. Where each note sits on the wall, keyed by its first line,
// when it was last touched and what was wiped are this device's layout, kept like the panes' shape.
// A note nobody touches fades a step a day, like marker never quite wiped. Circling one makes its first line an action.
const FADE = 0.15, FAINTEST = 0.28, WIPED = 0.12, ROW = 52, INDENT = 24;
const wallKey = (account, project) => `noeis:work-wall:${account}:${project}`;
const remembered = key => { try { return { at: {}, ...JSON.parse(localStorage.getItem(key) || '{}') }; } catch (_) { return { at: {} }; } };
const nowDay = () => dayInZone(new Date());

const titleOf = note => note.text.split('\n')[0];

// Notes with no place yet go down the wall in the board's order, a row for each line they run to.
export function marksOf(text, layout, today) {
  let row = 0;
  return notesOf(text).map(note => {
    const key = titleOf(note), kept = layout.at[key] || {}, y = INDENT + row * ROW;
    row += note.span;
    const idle = daysBetween(kept.touched || today, today);
    return {
      ...note, key, x: kept.x ?? INDENT, y: kept.y ?? y,
      ink: kept.wiped ? WIPED : Math.max(FAINTEST, 1 - FADE * Math.max(0, idle - 1))
    };
  });
}

export default function WorkWall({ account, project, actions, onSave, onCircle }) {
  const key = wallKey(account, project._id), today = nowDay();
  const [layout, setLayout] = useState(() => remembered(key));
  const [draft, setDraft] = useState(null);
  const moving = useRef(null);
  useEffect(() => setLayout(remembered(key)), [key]);
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(layout)); } catch (_) { /* Layout is a preference. */ } }, [key, layout]);
  const text = project.board || '';
  const marks = marksOf(text, layout, today);
  const circled = line => actions.some(item => item.title === line);
  const left = layout.left && layout.left.slice(0, 10) < today ? layout.left : '';

  const touch = (key, patch = {}) => setLayout(current => ({ ...current, left: new Date().toISOString(), at: { ...current.at, [key]: { ...current.at[key], ...patch, touched: today, wiped: false } } }));
  // A draft is a new note at a point, or a note being written in again where it hangs.
  const write = () => {
    if (!draft) return;
    const { note, x, y } = draft, writing = draft.text.trim(), key = writing.split('\n')[0].trim();
    setDraft(null);
    if (writing === (note?.text ?? '')) { if (note) touch(note.key); return; }
    if (!note && marks.some(mark => mark.key === key)) return;
    if (key) touch(key, { x, y });
    onSave(note ? writeNote(text, note, writing) : putNoteOnBoard(text, writing));
  };
  const wipe = () => setLayout(current => ({ ...current, at: Object.fromEntries(marks.map(mark => [mark.key, { ...current.at[mark.key], x: mark.x, y: mark.y, wiped: true }])) }));

  return <section className="work-wall" aria-label={`${project.name} board`}>
    <header className="work-wall-head">
      <p>{left ? `Left for you ${displayDay(left.slice(0, 10), { weekday: 'long' })} at ${new Date(left).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Write anywhere. Leave it up for the morning.'}</p>
      {marks.length ? <button onClick={wipe}>Wipe it</button> : null}
    </header>
    <div className="work-wall-surface"
      onClick={event => { if (moving.current?.moved || event.target !== event.currentTarget) return; const box = event.currentTarget.getBoundingClientRect(); setDraft({ x: event.clientX - box.left, y: event.clientY - box.top - 14, text: '' }); }}
      onPointerMove={event => { const move = moving.current; if (!move?.mark) return; move.moved = true; touch(move.mark.key, { x: event.clientX - move.dx, y: event.clientY - move.dy }); }}
      onPointerUp={() => { const move = moving.current; if (move?.mark && !move.moved && !move.mark.heading) { move.moved = true; setDraft({ note: move.mark, x: move.mark.x, y: move.mark.y, text: move.mark.text }); } window.setTimeout(() => { if (moving.current === move) moving.current = null; }); }}>
      {marks.length || draft ? null : <p className="work-wall-empty">Click anywhere and write. Click a note to keep writing in it, drag it where it belongs, circle it to make it an action.</p>}
      {marks.filter(mark => mark.key !== draft?.note?.key).map(mark => <div key={mark.key} className={`work-wall-mark${mark.heading ? ' is-heading' : ''}${circled(mark.key) ? ' is-circled' : ''}`} style={{ left: mark.x, top: mark.y, opacity: mark.ink, '--x': `${mark.x}px` }}
        onPointerDown={event => { if (event.target.closest('button')) return; event.currentTarget.parentElement.setPointerCapture(event.pointerId); moving.current = { mark, dx: event.clientX - mark.x, dy: event.clientY - mark.y }; }}>
        {mark.heading ? null : <button aria-label={circled(mark.key) ? `${mark.key} is an action` : `Circle ${mark.key}`} aria-pressed={circled(mark.key)} disabled={circled(mark.key)} onClick={() => { touch(mark.key); onCircle(mark.key); }} />}
        <span>{mark.text}</span>
      </div>)}
      {draft ? <textarea className="work-wall-draft" aria-label="Write on the board" autoFocus rows={draft.text.split('\n').length} style={{ left: draft.x, top: draft.y, '--x': `${draft.x}px` }} value={draft.text}
        onFocus={event => event.currentTarget.setSelectionRange(draft.text.length, draft.text.length)}
        onChange={event => setDraft({ ...draft, text: event.target.value })} onBlur={write}
        onKeyDown={event => { if (event.key === 'Escape' || (event.key === 'Enter' && (event.metaKey || event.ctrlKey))) event.currentTarget.blur(); }} /> : null}
    </div>
  </section>;
}
