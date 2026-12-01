import React from 'react';
import SaveMark from '../components/SaveMark';
import { displayDay, writtenDay } from './workPlannerModel';

export default function WorkMargin({ jots, jot, session, onChoose, onChange, onReview, disabled = false }) {
  return <div className="work-margin-writing">
    {jots.length > 1 ? <><p>This day has two margins, one from another device. Both are kept. Pick one to open.</p><nav aria-label="Day margin versions">{jots.map((item, index) => <button key={item.clientId} aria-label={`Margin ${index + 1}`} aria-pressed={item.clientId === jot?.clientId} onClick={() => onChoose(item.clientId)}>Margin {index + 1}<small>{displayDay(writtenDay(item))}</small></button>)}</nav></> : null}
    {disabled ? <p>Restore this folder before starting a day margin.</p> : null}<label><span className="work-sr-only">Day notes</span><textarea disabled={disabled} placeholder="Add a note…" value={jot?.content || ''} onChange={event => onChange(event.target.value)} /></label>
    {jot ? <>{session.conflict(jot.clientId) ? <button onClick={() => onReview(jot)}>Review both versions</button> : null}<SaveMark pending={session.pending().some(([id]) => id === jot.clientId)} trouble={session.trouble(jot.clientId)} savedAt={jot.updatedAt} onSave={() => session.flush(jot.clientId)} /></> : null}
  </div>;
}
