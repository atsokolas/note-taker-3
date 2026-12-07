import React, { useEffect, useRef, useState } from 'react';
import { boardOf, putOnBoard } from './workProjects';
import { daysBetween } from './workOutstanding';
import { dayInZone, displayDay } from './workPlannerModel';

// A project's board, hung as a whiteboard you leave up overnight. The words are the board's own lines, the
// same ones its page lays out in columns, so they sync and agents read them. Where each one sits on the wall,
// when it was last touched and what was wiped are this device's layout, kept like the panes' shape.
// A line nobody touches fades a step a day, like marker never quite wiped. Circling a line makes it an action.
const FADE = 0.15, FAINTEST = 0.28, WIPED = 0.12, ROW = 52, INDENT = 24;
const wallKey = (account, project) => `noeis:work-wall:${account}:${project}`;
const remembered = key => { try { return { at: {}, ...JSON.parse(localStorage.getItem(key) || '{}') }; } catch (_) { return { at: {} }; } };
const nowDay = () => dayInZone(new Date());

// Lines with no place yet are written down the wall in the board's order, its headings above their lines.
export function marksOf(text, layout, today) {
  return boardOf(text).flatMap(column => [
    ...(column.name ? [{ text: column.name, heading: true }] : []),
    ...column.lines.map(line => ({ text: line.text }))
  ]).map((mark, row) => {
    const kept = layout.at[mark.text] || {};
    const idle = daysBetween(kept.touched || today, today);
    return {
      ...mark, x: kept.x ?? INDENT, y: kept.y ?? INDENT + row * ROW,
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

  const touch = (line, patch = {}) => setLayout(current => ({ ...current, left: new Date().toISOString(), at: { ...current.at, [line]: { ...current.at[line], ...patch, touched: today, wiped: false } } }));
  const write = () => {
    if (!draft) return;
    const line = draft.text.trim();
    setDraft(null);
    if (!line || marks.some(mark => mark.text === line)) return;
    touch(line, { x: draft.x, y: draft.y });
    onSave(putOnBoard(text, 0, line));
  };
  const wipe = () => setLayout(current => ({ ...current, at: Object.fromEntries(marks.map(mark => [mark.text, { ...current.at[mark.text], x: mark.x, y: mark.y, wiped: true }])) }));

  return <section className="work-wall" aria-label={`${project.name} board`}>
    <header className="work-wall-head">
      <p>{left ? `Left for you ${displayDay(left.slice(0, 10), { weekday: 'long' })} at ${new Date(left).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Write anywhere. Leave it up for the morning.'}</p>
      {marks.length ? <button onClick={wipe}>Wipe it</button> : null}
    </header>
    <div className="work-wall-surface"
      onClick={event => { if (moving.current?.moved || event.target !== event.currentTarget) return; const box = event.currentTarget.getBoundingClientRect(); setDraft({ x: event.clientX - box.left, y: event.clientY - box.top - 14, text: '' }); }}
      onPointerMove={event => { const move = moving.current; if (!move) return; move.moved = true; touch(move.line, { x: event.clientX - move.dx, y: event.clientY - move.dy }); }}
      onPointerUp={() => { const move = moving.current; window.setTimeout(() => { if (moving.current === move) moving.current = null; }); }}>
      {marks.length || draft ? null : <p className="work-wall-empty">Click anywhere and write. Drag a line where it belongs. Circle one to make it an action.</p>}
      {marks.map(mark => <div key={mark.text} className={`work-wall-mark${mark.heading ? ' is-heading' : ''}${circled(mark.text) ? ' is-circled' : ''}`} style={{ left: mark.x, top: mark.y, opacity: mark.ink }}
        onPointerDown={event => { if (event.target.closest('button')) return; event.currentTarget.parentElement.setPointerCapture(event.pointerId); moving.current = { line: mark.text, dx: event.clientX - mark.x, dy: event.clientY - mark.y }; }}
        onDoubleClick={() => touch(mark.text)}>
        {mark.heading ? null : <button aria-label={circled(mark.text) ? `${mark.text} is an action` : `Circle ${mark.text}`} aria-pressed={circled(mark.text)} disabled={circled(mark.text)} onClick={() => { touch(mark.text); onCircle(mark.text); }} />}
        <span>{mark.text}</span>
      </div>)}
      {draft ? <input className="work-wall-draft" aria-label="Write on the board" autoFocus style={{ left: draft.x, top: draft.y }} value={draft.text}
        onChange={event => setDraft({ ...draft, text: event.target.value })} onBlur={write}
        onKeyDown={event => { if (event.nativeEvent.isComposing) return; if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') setDraft(null); }} /> : null}
    </div>
  </section>;
}
