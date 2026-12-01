import React, { useLayoutEffect, useRef, useState } from 'react';
import { addColumn, boardOf, grow, moveOnBoard, putOnBoard, takeFromBoard } from './workProjects';

// A project's board: one text read two ways. Sideways, each "## " heading is a column and loose lines come first,
// in pencil. As a page, it is the text itself. Dropping a line on Next makes it a to-do and takes it off the board.
export default function WorkBoard({ record, next, page, onSave, onToDo }) {
  const [text, setText] = useState(record.board || '');
  const [held, setHeld] = useState(null);
  const [line, setLine] = useState('');
  const [column, setColumn] = useState('');
  const board = useRef(null), refocus = useRef(null);
  // The board as last sent, not as last saved: a quick run of moves sends each one, and a reply to an earlier move can't undo a later one.
  const sent = useRef(record.board || '');
  const save = value => { setText(value); if (value === sent.current) return Promise.resolve(record); sent.current = value; return onSave(record, { board: value }); };
  const columns = boardOf(text), toDo = columns.length;
  const move = (at, to) => {
    const words = columns.flatMap(item => item.lines).find(item => item.at === at).text;
    // A line becomes a to-do only once the board without it is saved, so a failed save can't leave it in both places.
    if (to === toDo) { const before = text; save(takeFromBoard(text, at)).then(saved => { if (saved) onToDo(words); else { sent.current = before; setText(before); } }); return; }
    refocus.current = { to, words };
    save(moveOnBoard(text, at, to));
  };
  // A line moved with the keyboard keeps the focus in its new column.
  useLayoutEffect(() => {
    if (!refocus.current) return;
    const { to, words } = refocus.current; refocus.current = null;
    [...(board.current?.querySelectorAll(`[data-column="${to}"] [data-line]`) || [])].find(node => node.textContent === words)?.focus();
  });
  const dropOn = to => ({
    onDragOver: event => { if (held !== null) event.preventDefault(); },
    onDrop: event => { event.preventDefault(); if (held !== null) move(held, to); setHeld(null); }
  });
  const add = (event, value, write, clear) => { event.preventDefault(); if (value.trim()) { save(write(value.trim())); clear(''); } };
  return <section className="work-board" aria-label="Board" ref={board}>
    {page ? <textarea className="work-board-page" aria-label={`${record.name} board`} ref={grow} rows={8} value={text} onChange={event => { setText(event.target.value); grow(event.target); }} onBlur={() => save(text)} placeholder={'Anything on your mind about this project, a line each.\n## A line like this starts a column'} />
      : <div className="work-board-columns">
        {columns.map((item, index) => <div className="work-board-column" key={`${index}:${item.name}`} data-column={index} data-loose={index ? undefined : true} {...dropOn(index)}>
          <h3>{item.name || 'Loose'}<small>{item.lines.length || ''}</small></h3>
          {item.lines.map(entry => <p key={entry.at} data-line tabIndex={0} draggable onDragStart={() => setHeld(entry.at)} onDragEnd={() => setHeld(null)} onKeyDown={event => {
            const to = { ArrowLeft: index - 1, ArrowRight: index + 1 }[event.key];
            if (to === undefined || to < 0 || event.altKey) return;
            event.preventDefault(); move(entry.at, to);
          }}>{entry.text}</p>)}
          {index ? null : <form onSubmit={event => add(event, line, value => putOnBoard(text, 0, value), setLine)}><input aria-label="Add a loose line" placeholder="Type anything…" value={line} onChange={event => setLine(event.target.value)} /></form>}
        </div>)}
        <div className="work-board-column work-board-next" data-column={toDo} {...dropOn(toDo)}>
          <h3>Next<small>{next.length || ''}</small></h3>
          {next.map(item => <p key={item.id}>{item.title}</p>)}
          <small>Drop a line here to make it a to-do</small>
        </div>
        <form className="work-board-column work-board-new" onSubmit={event => add(event, column, value => addColumn(text, value), setColumn)}><input aria-label="New column" placeholder="New column" value={column} onChange={event => setColumn(event.target.value)} /></form>
      </div>}
  </section>;
}
