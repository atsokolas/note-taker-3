import React, { createContext, useContext, useEffect, useRef } from 'react';
import WorkMenu from './WorkMenu';
import { noteTitle } from './workSession';
import WorkItemSource from './WorkItemSource';
import WorkIcon from './WorkIcon';
import { taskDragProps, WorkTaskGrip } from './workTaskDrag';
import HandOff from '../components/handoff/HandOff';
import { displayDay, validDay } from './workPlannerModel';
import WorkDayPicker, { quickDays } from './WorkDayPicker';
import { WORK_LISTS, daysBetween, dueIn, listOf, sortTo, sortedSince, stepsOf, withSteps } from './workOutstanding';

// The week owns linking; every canonical task row offers the same keyboard alternative to dragging.
export const WorkTaskAssignment = createContext(null);

// Text written in place: Enter or leaving the field saves it, Escape puts the words back.
// A title is a textarea that grows with its words, so a long one wraps instead of being cut off.
const grow = node => { if (node) { node.style.height = 'auto'; node.style.height = `${node.scrollHeight}px`; } };
function WorkTaskTitle({ value, onCommit, autoFocus = false }) {
  const settle = input => { const next = input.value.trim(); if (next && next !== value) onCommit(next); else { input.value = value; grow(input); } };
  return <textarea key={value} ref={grow} rows={1} autoFocus={autoFocus} className="work-task-title" aria-label={`Rename ${value}`} defaultValue={value} onInput={event => grow(event.currentTarget)} onBlur={event => settle(event.currentTarget)} onKeyDown={event => {
    if (event.nativeEvent.isComposing) return; // Enter and Escape belong to the IME while it is composing.
    if (event.key === 'Escape') event.currentTarget.value = value;
    if (['Enter', 'Escape'].includes(event.key)) { event.preventDefault(); event.currentTarget.blur(); }
  }} />;
}

// A to-do opens where it lives, one at a time; the card writes through the same saves as every other edit.
export const WorkTaskCards = createContext(null);
const rows = () => [...document.querySelectorAll('[data-work-row] .work-task-open')];
const moveFocus = (event, offset) => { const all = rows(), at = all.indexOf(event.currentTarget.querySelector('.work-task-open')); all[at + offset]?.focus(); };

export function WorkTaskRow({ item, today, folders = [], notes = [], onOpen, onAction, onEdit, aside = null, actions = null, canPlan = true, ink }) {
  const assignment = useContext(WorkTaskAssignment);
  const cards = useContext(WorkTaskCards);
  const opened = cards?.open === item.clientId;
  const priority = assignment?.priorities.find(priority => priority.taskIds.includes(item._id));
  const folder = folders.find(folder => folder._id === (item.folder?._id || item.folder));
  const note = notes.find(note => item.noteId && [note._id, note.clientId].includes(item.noteId));
  const waitingDays = item.list === 'waiting' ? daysBetween(sortedSince(item), today) : 0;
  const due = item.dueOn && dueIn(item, today);
  const done = () => onAction(item.clientId, { type: item.completed ? 'reopen' : 'complete' });
  const open = () => item.conflicted || !cards ? onEdit?.(item) : cards.toggle(item.clientId);
  const place = useRef(null), refocus = useRef(false);
  const close = () => { refocus.current = place.current?.contains(document.activeElement); cards.toggle(item.clientId); };
  useEffect(() => { if (!opened && refocus.current) { refocus.current = false; place.current?.querySelector('.work-task-open')?.focus(); } }, [opened]);
  // Like a sheet of paper picked up and put back: a click anywhere else sets the open to-do down.
  useEffect(() => {
    if (!opened) return undefined;
    const away = event => {
      if (place.current?.contains(event.target) || event.target.closest?.('dialog, .work-menu-body')) return;
      if (place.current?.contains(document.activeElement)) document.activeElement.blur(); // a field commits on blur, so let it before the card folds away
      cards.toggle(item.clientId);
    };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [opened, cards, item.clientId]);
  const keys = event => {
    if (event.key === 'Escape' && opened && !event.target.closest('textarea')) { event.preventDefault(); close(); return; }
    if (event.target.closest('textarea, input:not([type=checkbox]), select')) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); moveFocus(event, event.key === 'ArrowDown' ? 1 : -1); }
    if ((event.metaKey || event.ctrlKey) && event.key === '.') { event.preventDefault(); done(); }
  };
  return <div ref={place} data-work-row onKeyDown={keys} className={`work-task-place${opened ? ' is-open' : ''}`}><div {...taskDragProps(item)} data-ink={ink} className={`work-planner-task work-rail-task ${item.completed ? 'is-done' : ''}`}>
    <WorkTaskGrip item={item} /><label><input type="checkbox" data-work-task={item.clientId} aria-label={item.title} checked={Boolean(item.completed)} onChange={done} />
      {opened ? <WorkTaskTitle autoFocus value={item.title} onCommit={title => cards.patch(item.clientId, { title })} /> : <button className="work-task-open" aria-expanded={false} onClick={open}>{item.title}</button>}</label>
    <div className="work-rail-source">{item.origin ? <WorkItemSource origin={item.origin} /> : note && onOpen ? <button onClick={() => onOpen(note.clientId)}>{noteTitle(note)}</button> : folder?.name ? <span>{folder.name}</span> : null}
      {folder?.archivedAt ? <small>Archived folder</small> : null}{item.previousPlannedOn && item.previousPlannedOn !== item.plannedOn ? <small>From {displayDay(item.previousPlannedOn, { weekday: 'short', day: 'numeric' })}</small> : null}
      {priority && assignment.onWeek ? <button className="work-task-priority" onClick={assignment.onWeek}>{priority.title}</button> : null}
      {item.list === 'waiting' && !item.completed ? <small>Waiting on{item.waitingOn ? ` ${item.waitingOn}` : ' a reply'}{waitingDays > 0 ? ` · ${waitingDays} ${waitingDays === 1 ? 'day' : 'days'}` : ''}</small> : null}
      {due ? <small className={due.near ? 'work-due is-near' : 'work-due'}>{due.text}</small> : null}{item.pending ? <small>Pending sync</small> : null}{aside}
    </div>
    <WorkMenu actions width={260} label={`Actions for ${item.title}`} icon="more" className="work-task-menu">
      {item.conflicted && onEdit ? <button onClick={() => onEdit(item)}>Review both versions</button> : null}
      {canPlan && !item.completed && validDay(today) ? <WorkTaskWhen item={item} today={today} plan={plannedOn => onAction(item.clientId, { type: 'plan', plannedOn })} /> : null}
      {cards ? <WorkTaskPlace item={item} today={today} notes={notes} /> : null}
      {assignment ? <label className="work-weekly-assignment">Priority<select aria-label={`Priority for ${item.title}`} value={priority?.id || ''} disabled={assignment.disabled || !item._id} onChange={event => assignment.link(item._id, event.target.value)}><option value="">{item._id ? 'No priority' : 'Save task to link it'}</option>{assignment.priorities.map(priority => <option key={priority.id} value={priority.id}>{priority.title}</option>)}</select></label> : null}
      {actions}
      {cards?.trash && !item.conflicted ? <><hr /><DeleteTask item={item} /></> : null}
    </WorkMenu>
  </div>{opened ? <WorkTaskCard item={item} today={today} inRow /> : null}</div>;
}

// The row's menu answers the questions you ask of a to-do in passing: when, under which project, in which list.
function WorkTaskWhen({ item, today, plan }) {
  const quick = quickDays(today), other = item.plannedOn && !quick.some(([, day]) => day === item.plannedOn);
  return <>
    <p className="work-menu-group">When</p>
    <div className="work-menu-choices">{quick.map(([label, day]) => <button key={label} aria-pressed={item.plannedOn === day} onClick={() => plan(day)}>{label}</button>)}</div>
    <p className="work-menu-day"><span>On</span><WorkDayPicker value={item.plannedOn} today={today} label={`Plan ${item.title} on`} onPick={plan}>{other ? displayDay(item.plannedOn) : 'Another day'}</WorkDayPicker></p>
  </>;
}
// Waiting on needs a name, which the open to-do asks for.
export const moveToList = ({ patch, toggle }, item, key, today) => {
  patch(item.clientId, { workItem: sortTo(today, key, item.waitingOn || '') });
  if (key === 'waiting' && !item.waitingOn) toggle(item.clientId);
};
function WorkTaskPlace({ item, today, notes }) {
  const { patch, projects, toggle } = useContext(WorkTaskCards);
  const sort = key => moveToList({ patch, toggle }, item, key, today);
  const list = listOf(item, notes, today), project = item.project?._id || item.project || '';
  const choice = (key, label, chosen, onPick) => <button key={key} role="menuitemradio" aria-checked={chosen} onClick={onPick}><span>{label}</span>{chosen ? <WorkIcon name="check" /> : null}</button>;
  return <>
    <p className="work-menu-day"><span>Due</span><WorkDayPicker value={item.dueOn} today={today} label={`Deadline for ${item.title}`} onPick={dueOn => patch(item.clientId, { workItem: { dueOn } })}>{item.dueOn ? displayDay(item.dueOn) : 'No deadline'}</WorkDayPicker></p>
    {projects.length ? <><p className="work-menu-group">Project</p>
      {projects.filter(record => !record.archivedAt || record._id === project).map(record => choice(record._id, record.name, record._id === project, () => patch(item.clientId, { project: record._id })))}
      {choice('none', 'No project', !project, () => patch(item.clientId, { project: null }))}</> : null}
    {list === 'new' ? null : <><p className="work-menu-group">List</p>
      {Object.entries(WORK_LISTS).filter(([key]) => key !== 'new').map(([key, label]) => choice(key, label, key === list, () => sort(key)))}</>}
  </>;
}

function DeleteTask({ item }) {
  const { trash } = useContext(WorkTaskCards);
  return trash && !item.conflicted ? <button type="button" className="work-destructive" onClick={() => trash(item.clientId)}><WorkIcon name="trash" />Delete task</button> : null;
}

// Words, steps, days and place, each saved as it changes. Nothing to press Save on.
export function WorkTaskCard({ item, today, inRow = false }) {
  const { patch, plan, review, folders, projects, notes, taken } = useContext(WorkTaskCards);
  const { note, steps } = stepsOf(item.content);
  const write = (next = {}) => patch(item.clientId, { content: withSteps(next.note ?? note, next.steps ?? steps) });
  const set = values => patch(item.clientId, { workItem: values });
  const list = listOf(item, notes, today);
  const changeStep = (at, change) => write({ steps: steps.map((value, index) => index === at ? { ...value, ...change } : value) });
  const addSteps = (input, text) => { const added = text.split('\n').map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])?\s*(?:\[[ x]\]\s*)?/i, '').trim()).filter(Boolean); if (added.length) write({ steps: [...steps, ...added.map(words => ({ done: false, text: words }))] }); input.value = ''; };
  const occupied = item.plannedOn ? taken(item.plannedOn, item.id) : [];
  return <div className="work-task-card" role="group" aria-label={`${item.title}, open`}>
    {item.conflicted ? <p className="work-outstanding-line">This changed on another device. <button onClick={() => review(item)}>Review both versions</button></p> : null}
    {inRow ? null : <WorkTaskTitle value={item.title} onCommit={title => patch(item.clientId, { title })} />}
    <textarea className="work-task-note" rows={1} aria-label="Notes" placeholder="Notes" value={note} ref={grow} onChange={event => { grow(event.target); write({ note: event.target.value }); }} />
    {steps.length ? <ul className="work-task-steps" aria-label="Steps">{steps.map((value, at) => <li key={at} className={value.done ? 'is-done' : ''}>
      <input type="checkbox" aria-label={`Step ${at + 1} done`} checked={value.done} onChange={() => changeStep(at, { done: !value.done })} />
      <input aria-label={`Step ${at + 1}`} value={value.text} onChange={event => changeStep(at, { text: event.target.value })} onBlur={event => { if (!event.target.value.trim()) write({ steps: steps.filter((_, index) => index !== at) }); }} />
    </li>)}</ul> : null}
    <input className="work-task-add-step" aria-label="Add a step" placeholder="Add a step" onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); addSteps(event.currentTarget, event.currentTarget.value); } }} onPaste={event => { const text = event.clipboardData.getData('text'); if (text.includes('\n')) { event.preventDefault(); addSteps(event.currentTarget, text); } }} />
    <div className="work-task-meta">
      <label>When<input type="date" value={item.plannedOn || ''} onChange={event => plan(item.clientId, event.target.value || null)} /></label>
      <label className={item.dueOn && dueIn(item, today).near ? 'is-near' : ''}>Deadline<input type="date" value={item.dueOn || ''} onChange={event => set({ dueOn: event.target.value || null })} /></label>
      <label>List<select value={list} onChange={event => set(sortTo(today, event.target.value, item.waitingOn || ''))}>{Object.entries(WORK_LISTS).filter(([key]) => key !== 'new' || list === 'new').map(([key, label]) => <option key={key} value={key} disabled={key === 'new'}>{label}</option>)}</select></label>
      {list === 'waiting' ? <label>On<input aria-label="Waiting on" placeholder="Who" value={item.waitingOn || ''} onChange={event => set({ waitingOn: event.target.value })} /></label> : null}
      {list === 'someday' ? <label>Back on<input type="date" min={today} value={item.returnOn || ''} onChange={event => set({ returnOn: event.target.value || null })} /></label> : null}
      {projects.length ? <label>Project<select value={item.project?._id || item.project || ''} onChange={event => patch(item.clientId, { project: event.target.value || null })}><option value="">None</option>{projects.filter(record => !record.archivedAt || record._id === (item.project?._id || item.project)).map(record => <option key={record._id} value={record._id}>{record.name}</option>)}</select></label> : null}
      <label>Folder<select value={item.folder?._id || item.folder || ''} onChange={event => patch(item.clientId, { folder: event.target.value || null })}><option value="">Inbox</option>{folders.filter(record => !record.archivedAt || record._id === (item.folder?._id || item.folder)).map(record => <option key={record._id} value={record._id}>{record.name}</option>)}</select></label>
      {item.plannedOn ? <span className="work-task-rank" role="group" aria-label={`Rank on ${displayDay(item.plannedOn)}`}>Rank{[1, 2, 3].map(place => <button key={place} aria-pressed={item.priority === place} disabled={occupied.includes(place)} onClick={() => set({ priority: item.priority === place ? 0 : place })}>{place}</button>)}</span> : null}
    </div>
    {item.origin ? <WorkItemSource origin={item.origin} quote /> : null}
    {item._id ? <HandOff shortcut={false} context={{ kind: 'work_task', id: item._id, title: item.title.trim().slice(0, 300), excerpt: (item.origin?.quote || '').trim().slice(0, 4000) }} /> : null}
    <DeleteTask item={item} />
  </div>;
}

export function WorkAppointmentRow({ item, folders = [], projects = [], onStart, onEdit, status = '' }) {
  const folder = folders.find(record => record._id === (item.folder?._id || item.folder));
  const project = projects.find(record => record._id === (item.project?._id || item.project));
  const context = [project?.name, folder?.name].filter(Boolean).join(' · ');
  return <div className="work-appointment"><button onClick={() => onStart(item)}><time>{item.startTime || 'Time not set'}{item.endTime ? `–${item.endTime}` : ''}</time><span><strong>{item.title}</strong>{status}{context ? <small>{context}{folder?.archivedAt ? ' · Archived folder' : ''}</small> : null}{!item.noteId ? <small className="work-start-note">Start the note</small> : null}</span></button><button aria-label={`Edit appointment ${item.title}`} onClick={() => onEdit(item)}><WorkIcon name="more" /></button></div>;
}
