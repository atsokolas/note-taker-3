import React, { useEffect, useRef, useState } from 'react';
import { displayDay, shiftDay } from './workPlannerModel';

// A month on a page: the days in a quiet grid, today ringed, the chosen day in ink.
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const monthOf = (month, step) => { const [year, number] = month.split('-').map(Number); return new Date(Date.UTC(year, number - 1 + step, 1)).toISOString().slice(0, 7); };
const daysIn = month => { const first = `${month}-01`, lead = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7, count = new Date(Date.UTC(...month.split('-').map(Number), 0)).getUTCDate(); return [...Array(lead).fill(null), ...Array.from({ length: count }, (_, at) => shiftDay(first, at))]; };
export const nextMonday = today => shiftDay(today, ((8 - new Date(`${today}T12:00:00Z`).getUTCDay()) % 7) || 7);
export const quickDays = today => [['Today', today], ['Tomorrow', shiftDay(today, 1)], ['Next week', nextMonday(today)]];

export function WorkDayGrid({ value, today, onPick, label }) {
  const [month, setMonth] = useState((value || today).slice(0, 7));
  return <div className="work-day-grid" role="group" aria-label={label}>
    <header>
      <button type="button" aria-label="Previous month" onClick={() => setMonth(monthOf(month, -1))}>‹</button>
      <span>{displayDay(`${month}-01`, { month: 'long', year: 'numeric' })}</span>
      <button type="button" aria-label="Next month" onClick={() => setMonth(monthOf(month, 1))}>›</button>
    </header>
    <div className="work-day-grid-days">
      {WEEKDAYS.map((weekday, at) => <abbr key={at} aria-hidden="true">{weekday}</abbr>)}
      {daysIn(month).map((day, at) => day ? <button key={day} type="button" aria-label={displayDay(day, { weekday: 'long', day: 'numeric', month: 'long' })} aria-pressed={day === value}
        className={`${day === today ? 'is-today' : ''}${day < today ? ' is-past' : ''}`} onClick={() => onPick(day)}>{Number(day.slice(8))}</button> : <span key={`lead-${at}`} />)}
    </div>
  </div>;
}

// The day on a row is a word; clicking it opens the month beneath it, with the three days you reach for most.
export default function WorkDayPicker({ value, today, onPick, label, children }) {
  const [open, setOpen] = useState(false);
  const place = useRef(null), panel = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const box = place.current.getBoundingClientRect(), width = 264, gap = 8;
    Object.assign(panel.current.style, { left: `${Math.max(gap, Math.min(box.left, window.innerWidth - width - gap))}px`, top: `${Math.min(box.bottom + 6, window.innerHeight - panel.current.offsetHeight - gap)}px` });
    const away = event => { if (!place.current?.contains(event.target)) setOpen(false); };
    const keys = event => { if (event.key === 'Escape') { setOpen(false); place.current?.querySelector('button')?.focus(); } };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', keys);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', keys); };
  }, [open]);
  const pick = day => { setOpen(false); onPick(day); };
  return <span className="work-day-picker" ref={place}>
    <button type="button" className="work-day-picker-word" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>{children}</button>
    {open ? <div className="work-day-picker-panel" ref={panel}>
      <div className="work-day-picker-quick">{quickDays(today).map(([word, day]) => <button key={word} type="button" aria-pressed={value === day} onClick={() => pick(day)}>{word}</button>)}</div>
      <WorkDayGrid value={value} today={today} onPick={pick} label={label} />
      {value ? <button type="button" className="work-day-picker-clear" onClick={() => pick(null)}>No date</button> : null}
    </div> : null}
  </span>;
}
