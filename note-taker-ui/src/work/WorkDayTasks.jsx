import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { WorkTaskRow } from './WorkPlanItem';
import { displayDay, shiftDay, writtenDay } from './workPlannerModel';
import { PENCILS_DOWN } from '../settings/roomHours';
import { inkAge } from '../utils/inkAge';
import WorkIcon from './WorkIcon';
import { plannedBeforeMonday } from './workWeeklyModel';
import { listOf } from './workOutstanding';

export function dayTasks(items, notes, day, today) {
  const tasks = items.filter(item => ['task', 'question'].includes(item.kind));
  const dated = tasks.filter(item => item.plannedOn === day && listOf(item, notes, today) === 'next');
  const priorities = dated.filter(item => item.priority && !item.completed).sort((a, b) => a.priority - b.priority).slice(0, 3);
  const noteOf = item => item.noteId && notes.find(note => [note._id, note.clientId].includes(item.noteId));
  return {
    planned: [...priorities, ...dated.filter(item => !priorities.includes(item))],
    carried: tasks.filter(item => !item.completed && listOf(item, notes, today) === 'next' && (item.plannedOn || writtenDay(noteOf(item)) || day) < day)
  };
}

// One typed line, read the way people say it; More details opens the full form with what was typed.
export function WorkLineComposer({ label, onLine, onMore }) {
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const trigger = useRef(null);
  const close = (restoreFocus = true) => { setAdding(false); if (restoreFocus) window.requestAnimationFrame(() => trigger.current?.focus()); };
  const submit = event => {
    event.preventDefault();
    if (submitting.current) return;
    const text = event.currentTarget.elements.plan.value;
    const failed = failure => { setError(failure?.message || 'That did not save. Your line is still here.'); };
    const finish = result => { if (result === false) failed(); else close(Boolean(text.trim())); };
    setError('');
    try {
      const result = text.trim() ? onLine(text) : onMore('');
      if (result?.then) {
        submitting.current = true; setSaving(true);
        Promise.resolve(result).then(finish, failed).finally(() => { submitting.current = false; setSaving(false); });
      } else finish(result);
    } catch (failure) { failed(failure); }
  };
  return adding ? <form className="work-plan-new work-rail-composer" onSubmit={submit}><input autoFocus disabled={saving} name="plan" aria-label="Add a line" placeholder="What needs doing?" title="Try ‘IC meeting thu 2pm’, ‘@Sam the deck’ or ‘someday’. Enter on an empty line opens the full form." /><div><button disabled={saving}>{saving ? 'Adding…' : 'Add'}</button><button disabled={saving} type="button" onClick={event => { onMore(event.currentTarget.form.elements.plan.value); close(false); }}>More details</button><button disabled={saving} type="button" onClick={() => close()}>Cancel</button></div>{error ? <p role="alert">{error}</p> : null}</form> : <button ref={trigger} className="work-add-day-task" onClick={() => { setError(''); setAdding(true); }}><WorkIcon name="plus" />{label}</button>;
}

export default function WorkDayTasks({ day, today, timeZone, items, notes, folders, onAction, onEdit, onOpen, onPlan, onNew }) {
  const { planned, carried } = dayTasks(items, notes, day, today);
  const tomorrow = day === today && new Date().getHours() >= PENCILS_DOWN ? dayTasks(items, notes, shiftDay(today, 1), today).planned.filter(item => !item.completed) : null;
  const row = (item, aside = null, ink) => {
    const plannedOn = plannedBeforeMonday(item, day, timeZone);
    return <WorkTaskRow key={item.id} item={item} today={today} folders={folders} notes={notes} onOpen={onOpen} onAction={onAction} onEdit={onEdit} ink={ink}
      aside={aside || (plannedOn ? <small className="work-planned-before">Planned {displayDay(plannedOn, { weekday: 'long' })}</small> : null)}
      actions={day !== today && item.plannedOn !== day ? <button onClick={() => onAction(item.clientId, { type: 'plan', plannedOn: day })}>Move to {displayDay(day, { weekday: 'long' })}</button> : null} />;
  };
  const label = day === today ? 'Today’s to-dos' : `${displayDay(day, { weekday: 'long' })}’s to-dos`;
  return <details className="work-day-tasks" open>
    <summary aria-label={label}>To-dos</summary>
    <WorkLineComposer label="Add to-do" onLine={onPlan} onMore={title => onNew({ plannedOn: day, ...(title ? { title } : {}) })} />
    <div className="work-day-lines"><section className="work-priorities" aria-label={label}>{planned.filter(item => !item.completed).map(item => row(item))}</section></div>
    {tomorrow ? <p className="work-empty-line">Pencils down. {tomorrow.length ? <>Tomorrow starts with <b>{tomorrow[0].title}</b>.</> : 'Tomorrow is clear.'}</p> : null}
    {day === today && !carried.length && planned.every(item => item.completed) ? <p className="work-empty-line">{planned.length ? 'All done.' : 'Nothing on the desk.'} <Link to="/library">Go read something.</Link></p> : null}
    {carried.length ? <details className="work-earlier"><summary>Earlier to-dos <span>{carried.length}</span></summary><section aria-label="Carried from earlier">{carried.map(item => {
      const note = item.noteId && notes.find(value => [value._id, value.clientId].includes(item.noteId));
      const written = item.plannedOn || writtenDay(note);
      return row(item, <span className="work-carried"><time>{displayDay(written)}</time></span>, inkAge(written, Date.parse(today)));
    })}</section></details> : null}
    {planned.some(item => item.completed) ? <details className="work-done-today"><summary>Done today <span>{planned.filter(item => item.completed).length}</span></summary>{planned.filter(item => item.completed).map(item => row(item))}</details> : null}
  </details>;
}
