import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { WorkTaskCards, WorkTaskRow, moveToList } from './WorkPlanItem';
import { TASK_DRAG, acceptsTask } from './workTaskDrag';
import { WORK_LISTS, sortTo } from './workOutstanding';
import { displayDay, shiftDay, writtenDay } from './workPlannerModel';
import { projectOfLine } from './workProjects';
import { noteTitle } from './workSession';
import WorkWall from './WorkWall';
import WorkDayPicker from './WorkDayPicker';
import { useReaderState } from '../utils/readerState';
import './work-panes.css';

// Work read the way you think about it: a project, then its notes, then what they asked of you.
// A project's board hangs in the Notes pane as a whiteboard; a note opens there as a page to write on. The pane you are in takes the room; one you have
// gone two past folds to a spine with your choice on it.
// The shape is yours, on every device: sideways or stacked, any order, any pane sized by its edge or folded away.
export const PANES = ['projects', 'notes', 'actions'];
const TITLE = { projects: 'Projects', notes: 'Notes', actions: 'Actions' };
const depth = kind => PANES.indexOf(kind);
const NO_PROJECT = 'none';
const SHAPE = { direction: 'across', order: PANES, sizes: {}, folded: {}, project: '', list: false, by: 'list' };
const STEP = 24, SMALLEST = 280;

const idOf = value => value?._id || value || '';
const shapeKey = account => `noeis:work-panes:${account}`;

const reach = ({ project, note }) => note ? 2 : project ? 1 : 0;
// You write in Notes, so an open note keeps the room there.
const focusOf = place => PANES[Math.min(reach(place), 1)];
export const isFolded = (kind, shape, note) => Boolean(shape.folded[kind]) || (!shape.sizes[kind] && depth(kind) <= reach({ ...shape, note }) - 2);

// What a choice holds, read from the records every time; with no choice, every note.
export const notesIn = (project, notes) => notes
  .filter(note => !project || idOf(note.project) === (project === NO_PROJECT ? '' : project))
  .sort((a, b) => writtenDay(b).localeCompare(writtenDay(a)));
const takenAt = item => item.capturedAt || item.createdAt || '';
export function linesIn({ project, note }, needs, notes) {
  const belongs = note ? item => [notes.find(entry => entry.clientId === note)?._id, note].includes(item.noteId)
    : project ? item => projectOfLine(item, notes) === (project === NO_PROJECT ? '' : project) : () => true;
  // To sort comes first: a line nobody has placed yet rises above everything placed. Within a list the newest line is on top.
  return Object.keys(WORK_LISTS).map(list => ({ list, lines: needs[list].filter(belongs).sort((a, b) => takenAt(b).localeCompare(takenAt(a))) })).filter(group => group.lines.length);
}

// Actions read by list, by day or by project. To sort stays on top whichever way: nobody has placed it yet.
const BY = { list: 'Lists', day: 'Days', project: 'Projects' };
const DAYS = ['Earlier', 'Today', 'Tomorrow', 'This week', 'Later', 'No day'];
const dayOf = (day, today) => !day ? 'No day' : day < today ? 'Earlier' : day === today ? 'Today' : day === shiftDay(today, 1) ? 'Tomorrow' : day <= shiftDay(today, 6) ? 'This week' : 'Later';
// A project group's key is the project, so dropping a row on the group files it there.
export function sortedBy(groups, by, today, homeOf) {
  if (by === 'list') return groups.map(({ list, lines }) => ({ key: list, label: WORK_LISTS[list], lines }));
  const unsorted = groups.filter(group => group.list === 'new').map(({ lines }) => ({ key: 'new', label: WORK_LISTS.new, lines }));
  const placed = groups.filter(group => group.list !== 'new').flatMap(group => group.lines);
  const keyOf = item => by === 'day' ? dayOf(item.plannedOn, today) : homeOf(item)?._id || NO_PROJECT;
  const names = by === 'day' ? Object.fromEntries(DAYS.map(day => [day, day])) : Object.fromEntries(placed.map(item => [keyOf(item), homeOf(item)?.name || 'No project']));
  const keys = by === 'day' ? DAYS : Object.keys(names).sort((a, b) => (a === NO_PROJECT) - (b === NO_PROJECT) || names[a].localeCompare(names[b]));
  return [...unsorted, ...keys.map(key => ({ key, label: names[key], lines: placed.filter(item => keyOf(item) === key) })).filter(group => group.lines.length)];
}

// An action ticked here stays where it was, crossed out, until you leave: unticking it is the undo.
export function withClosed(groups, closed) {
  return Object.keys(WORK_LISTS).map(list => {
    const lines = [...(groups.find(group => group.list === list)?.lines || [])];
    closed.filter(shut => shut.list === list && !lines.some(item => item.id === shut.item.id)).forEach(shut => lines.splice(shut.at, 0, shut.item));
    return { list, lines };
  }).filter(group => group.lines.length);
}

export default function WorkPanes({ paper, open, onClose, onWrite, session, loading, narrow, records, notes, needs, today, folders, onOpen, onAction, onEdit, onSort, onCapture }) {
  const account = session.account;
  const [kept, keepShape] = useReaderState('work.panes', SHAPE, shapeKey(account));
  const shape = { ...SHAPE, ...kept };
  const setShape = useCallback(change => keepShape(current => change({ ...SHAPE, ...current })), [keepShape]);
  const reshape = patch => setShape(current => ({ ...current, ...(typeof patch === 'function' ? patch(current) : patch) }));
  // A phone has no room for panes side by side, so it stacks them whatever the shape says.
  const across = shape.direction === 'across' && !narrow;
  const projects = records.filter(record => !record.archivedAt);
  const project = projects.find(record => record._id === shape.project);
  const projectName = shape.project === NO_PROJECT ? 'No project' : project?.name;
  const writing = notes.find(note => note.clientId === open);
  // Outside a project the board is your own open one.
  const onWall = !shape.list && !writing;
  // A project's board is a page of it like a note, so standing at one folds Projects the same way.
  const place = { project: shape.project, note: open || (onWall && project ? 'board' : '') };
  // A board up is where you are, so its pane is the wide one even before you pick a project.
  const focus = onWall ? 'notes' : focusOf(place);
  const cards = useContext(WorkTaskCards);
  const [closed, setClosed] = useState([]);
  useEffect(() => setClosed([]), [shape.project, open]);
  const groups = withClosed(linesIn({ project: shape.project, note: open }, needs, notes), closed);
  const act = (id, values) => {
    const group = groups.find(({ lines }) => lines.some(item => item.clientId === id));
    if (values.type === 'complete' && group) setClosed(current => [...current, { list: group.list, at: group.lines.findIndex(item => item.clientId === id), item: { ...group.lines.find(item => item.clientId === id), completed: true } }]);
    if (values.type === 'reopen') setClosed(current => current.filter(shut => shut.item.clientId !== id));
    return onAction(id, values);
  };
  // A project deleted elsewhere lets go of the choice instead of opening an empty pane.
  const lost = !loading && shape.project && !projectName;
  useEffect(() => { if (lost) setShape(current => ({ ...current, project: '' })); }, [lost, setShape]);
  // A note opened from anywhere brings its project with it.
  const home = writing && (idOf(writing.project) || NO_PROJECT);
  useEffect(() => { if (home) setShape(current => ({ ...current, project: home })); }, [home, setShape]);

  // Every row carries its day and its project, each one a click from changing.
  const homeOf = item => projects.find(record => record._id === projectOfLine(item, notes));
  const listOf = new Map(groups.flatMap(({ list, lines }) => lines.map(item => [item.id, list])));
  const plan = (item, plannedOn) => act(item.clientId, { type: 'plan', plannedOn });
  const file = (item, id) => cards?.patch(item.clientId, { project: id || null });
  const dayWord = day => day === today ? 'Today' : day === shiftDay(today, 1) ? 'Tomorrow' : displayDay(day);
  const facts = item => <>
    <span className={`work-panes-fact${item.plannedOn ? '' : ' is-empty'}`}><WorkDayPicker value={item.plannedOn} today={today} label={`Day for ${item.title}`} onPick={day => plan(item, day)}>{item.plannedOn ? dayWord(item.plannedOn) : 'No date'}</WorkDayPicker></span>
    <label className={`work-panes-fact${homeOf(item) ? '' : ' is-empty'}`}><span>{homeOf(item)?.name || 'No project'}</span>
      <select aria-label={`Project for ${item.title}`} value={homeOf(item)?._id || ''} onChange={event => file(item, event.target.value)}>
        <option value="">No project</option>{projects.map(record => <option key={record._id} value={record._id}>{record.name}</option>)}
      </select></label>
  </>;
  // Dragging a row onto a group puts it there: a list, a day, or a project.
  const [over, setOver] = useState('');
  const DAY_DROPS = { Today: today, Tomorrow: shiftDay(today, 1), 'No day': null };
  const dropInto = key => shape.by === 'list' ? ['next', 'waiting', 'someday'].includes(key) && (item => moveToList(cards, item, key, today)) : shape.by === 'day' ? key in DAY_DROPS && (item => plan(item, DAY_DROPS[key])) : key !== 'new' && (item => file(item, key === NO_PROJECT ? null : key));
  const dropProps = key => {
    const drop = dropInto(key);
    if (!drop) return {};
    return {
      onDragOver: event => { if (!acceptsTask(event)) return; event.preventDefault(); setOver(key); },
      onDragLeave: event => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(''); },
      onDrop: event => { event.preventDefault(); setOver(''); const id = event.dataTransfer.getData(TASK_DRAG); const item = groups.flatMap(group => group.lines).find(line => line._id === id); if (item) drop(item); }
    };
  };
  const choose = project => { if (open) onClose(); reshape({ project }); };
  const move = (kind, step) => reshape(({ order }) => {
    const next = [...order], at = next.indexOf(kind), to = at + step;
    if (to < 0 || to >= next.length) return {};
    [next[at], next[to]] = [next[to], next[at]];
    return { order: next };
  });
  const size = (kind, value) => reshape(({ sizes }) => ({ sizes: { ...sizes, [kind]: value && Math.max(SMALLEST, Math.round(value)) } }));
  const fold = (kind, folded) => reshape(({ folded: all }) => ({ folded: { ...all, [kind]: folded } }));
  const spineOf = kind => kind === 'projects' ? projectName : kind === 'notes' && writing ? noteTitle(writing) : kind === 'notes' && onWall ? 'Board' : '';

  const body = {
    projects: <ul className="work-panes-list">
      <li className="is-loose"><button aria-current={shape.project === NO_PROJECT || undefined} onClick={() => choose(NO_PROJECT)}><span>No project</span><small>{notesIn(NO_PROJECT, notes).length}</small></button></li>
      {projects.map(record => <li key={record._id}><button aria-current={shape.project === record._id || undefined} onClick={() => choose(record._id)}>
        <span>{record.name}</span><small>{record.pausedAt ? 'paused' : notesIn(record._id, notes).length}</small>
      </button></li>)}
    </ul>,
    notes: writing ? <>
      <button className="work-panes-back" onClick={onClose}>All notes in {projectName}</button>
      {paper}
    </> : <>
      <div className="work-panes-notes-head">
        <button aria-pressed={!shape.list} onClick={() => reshape({ list: false })}>Board</button><button aria-pressed={shape.list} onClick={() => reshape({ list: true })}>Notes</button>
        <button className="work-panes-write" onClick={() => onWrite(shape.project === NO_PROJECT ? '' : shape.project)}>Write{projectName ? ` in ${projectName}` : ''}</button>
      </div>
      {onWall ? <WorkWall key={project?._id || 'yours'} session={session} place={project?._id || 'yours'} project={project?._id || null} name={project?.name || 'Your'} lines={project?.board}
        onMakeOpen={line => onCapture(line, project?._id || null)} />
      : <ul className="work-panes-list">
        {notesIn(shape.project, notes).map(note => <li key={note.clientId}><button onClick={() => onOpen(note.clientId)}>
          <small>{displayDay(writtenDay(note))}</small><span>{noteTitle(note)}</span>
        </button></li>)}
      </ul>}
    </>,
    actions: <>
      {open ? null : <WorkNextLine project={project?.name} onLine={text => onCapture(text, project?._id || null, false)} />}
      <div className="work-panes-notes-head">{Object.entries(BY).map(([by, label]) => <button key={by} aria-pressed={shape.by === by} onClick={() => reshape({ by })}>{label}</button>)}</div>
      {sortedBy(groups, shape.by, today, homeOf).map(({ key, label, lines }) => <section key={key} className={`work-panes-group is-${key === 'new' ? 'new' : 'placed'}${over === key ? ' is-over' : ''}`} aria-label={label} {...dropProps(key)}>
        <h3>{label}</h3>
        {lines.map(item => <WorkTaskRow key={item.id} item={item} today={today} notes={notes} folders={folders} canPlan={listOf.get(item.id) === 'next'} aside={facts(item)} onOpen={onOpen} onAction={act} onEdit={onEdit}
          actions={listOf.get(item.id) === 'new' ? <><button onClick={() => onSort(item.clientId, sortTo(today, 'next'))}>Next</button><button onClick={() => onSort(item.clientId, sortTo(today, 'someday'))}>Someday</button></> : null} />)}
      </section>)}
      {groups.length ? null : <p className="work-panes-empty">Nothing open here.</p>}
    </>
  };

  return <section className={`work-panes is-${across ? 'across' : 'stacked'}`} aria-label="Projects, notes and actions">
    <header className="work-panes-head">
      <nav aria-label="Where you are"><button onClick={() => choose('')}>Work</button>{projectName ? <> / <button onClick={() => choose(shape.project)}>{projectName}</button></> : null}{writing ? <> / <span>{noteTitle(writing)}</span></> : null}</nav>
      <div role="group" aria-label="Lay the panes out">
        <button aria-pressed={shape.direction === 'across'} onClick={() => reshape({ direction: 'across' })}>Side by side</button>
        <button aria-pressed={shape.direction === 'stacked'} onClick={() => reshape({ direction: 'stacked' })}>Stacked</button>
        <button onClick={() => reshape({ direction: shape.direction, order: PANES, sizes: {}, folded: {} })}>Reset</button>
      </div>
    </header>
    <div className="work-panes-row">
      {shape.order.map((kind, at) => {
        const folded = isFolded(kind, shape, place.note), last = at === shape.order.length - 1;
        return <React.Fragment key={kind}>
          <section className={`work-pane${folded ? ' is-folded' : ''}${focus === kind ? ' is-focus' : ''}`} aria-label={TITLE[kind]}
            style={!folded && shape.sizes[kind] ? { flex: `0 0 ${shape.sizes[kind]}px` } : undefined}>
            {folded ? <button className="work-pane-spine" onClick={() => shape.folded[kind] ? fold(kind, false) : choose(shape.project)}>
              <small>{TITLE[kind]}</small><span>{spineOf(kind) || TITLE[kind]}</span>
            </button> : <>
              <header className="work-pane-head">
                <h2>{TITLE[kind]}</h2>
                <button aria-label={`Move ${TITLE[kind]} ${across ? 'left' : 'up'}`} disabled={!at} onClick={() => move(kind, -1)}>{across ? '←' : '↑'}</button>
                <button aria-label={`Move ${TITLE[kind]} ${across ? 'right' : 'down'}`} disabled={last} onClick={() => move(kind, 1)}>{across ? '→' : '↓'}</button>
                {shape.sizes[kind] ? <button onClick={() => size(kind, 0)}>Let go</button> : null}
                <button onClick={() => fold(kind, true)}>Fold</button>
              </header>
              <div className="work-pane-body">{body[kind]}</div>
            </>}
          </section>
          {!last && !folded ? <PaneEdge across={across} label={TITLE[kind]} onSize={value => size(kind, value)} /> : null}
        </React.Fragment>;
      })}
    </div>
  </section>;
}

// The edge after a pane sizes it: drag it, or focus it and use the arrow keys. Double-click lets go.
function PaneEdge({ across, label, onSize }) {
  const from = useRef(null);
  const measure = node => node.previousElementSibling.getBoundingClientRect()[across ? 'width' : 'height'];
  const at = event => across ? event.clientX : event.clientY;
  return <button className="work-pane-edge" aria-label={`Resize ${label}`}
    onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); from.current = { start: at(event), size: measure(event.currentTarget) }; }}
    onPointerMove={event => { if (from.current) onSize(from.current.size + at(event) - from.current.start); }}
    onPointerUp={() => { from.current = null; }}
    onDoubleClick={() => onSize(0)}
    onKeyDown={event => {
      const grow = { ArrowRight: STEP, ArrowDown: STEP, ArrowLeft: -STEP, ArrowUp: -STEP }[event.key];
      if (grow) { event.preventDefault(); onSize(measure(event.currentTarget) + grow); }
    }} />;
}

// The top line of Actions is always blank: type, press Enter, and the line drops into To sort just below while the cursor waits.
// A line keeps its words if it fails to save.
function WorkNextLine({ project, onLine }) {
  const [error, setError] = useState('');
  const add = async event => {
    event.preventDefault();
    const input = event.currentTarget.elements.line, text = input.value.trim();
    if (!text) return;
    input.value = ''; setError('');
    try { if (await onLine(text) === false) throw new Error(); }
    catch (failure) { input.value = text; setError(failure?.message || 'That did not save. Your line is still here.'); }
  };
  return <form className="work-panes-next-line" onSubmit={add}>
    <input name="line" autoComplete="off" aria-label="Add an action" placeholder={project ? `Add an action to ${project}` : 'Add an action'} title="Try ‘@Sam the deck’, ‘friday’ or ‘someday’." onKeyDown={event => { if (event.key === 'Escape') event.currentTarget.blur(); }} />
    {error ? <p role="alert">{error}</p> : null}
  </form>;
}
