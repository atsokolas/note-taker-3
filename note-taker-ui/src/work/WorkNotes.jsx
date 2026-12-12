import { useFirstContent } from '../navigation/firstContent';
import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'react-router-dom';
import WorkNoteEditor from './WorkNoteEditor';
import HandOff from '../components/handoff/HandOff';
import Pencil from '../components/pencil/Pencil';
import WorkNoteDate from './WorkNoteDate';
import WorkMenu from './WorkMenu';
import WorkCalendar from './WorkCalendar';
import WorkWeekly from './WorkWeekly.jsx';
import WorkWeekClose from './WorkWeekClose';
import { plannerViews, WorkNavigation, WorkWeekLink } from './WorkNavigation';
import WorkFollowups from './WorkFollowups';
import WorkShelf from './WorkShelf';
import WorkTrash from './WorkTrash';
import WorkIndex from './WorkIndex';
import WorkItemForm from './WorkItemForm';
import { WorkSourceHistory } from './WorkItemSource';
import { WorkTaskCard, WorkTaskCards } from './WorkPlanItem';
import WorkMargin from './WorkMargin';
import WorkProjects, { WorkProject } from './WorkProjects.jsx';
import WorkPanes from './WorkPanes';
import WorkActions, { ACTION_LISTS, WorkDayClose, WorkReviewDetails } from './WorkActions';
import { daysBetween, listOf, owes, peopleIn, readOutstanding } from './workOutstanding';
import { fileIn, isWithin, needsYou, placeOf, projectAround } from './workProjects';
import { KIND_LABEL, dayInZone, deviceTimeZone, displayDay, projectItem, readPlan, shiftDay, validDay, weekDays, writtenDay } from './workPlannerModel';
import Login from '../components/Login';
import { useMediaQuery } from '../hooks/useMotionPreferences';
import SaveMark from '../components/SaveMark';
import { workSessionFor, resumeWorkSession, releaseWorkSession } from './workSessions';
import { noteTitle, noteDate, noteWords, operationId, workAccount } from './workSession';
import { useReaderState } from '../utils/readerState';
import './work-notes.css';

export function WorkDialog({ title, children, onClose, onCommit, inspector = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const active = document.activeElement, previous = active?.closest('.work-menu')?.querySelector('summary') || active, dialog = ref.current;
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');
    (dialog.querySelector('[contenteditable="true"]') || dialog.querySelector('input, textarea') || dialog.querySelector('button'))?.focus();
    const key = event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); }
      if (event.key !== 'Tab') return;
      const nodes = [...dialog.querySelectorAll('button:not(:disabled), input, textarea, a[href], select, [tabindex="0"]')];
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('keydown', key, true); dialog.close?.(); previous?.focus?.(); };
  }, [onClose, title]);
  return <dialog ref={ref} className={`work-dialog${inspector ? " work-inspector" : ""}`} onKeyDown={event => { if (onCommit && (event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); onCommit(); } }} aria-label={title} aria-modal="true" onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="work-dialog-heading"><h2>{title}</h2>{inspector ? <button type="button" aria-label="Close editor" onClick={onClose}>×</button> : null}</header>{children}
  </dialog>;
}
function AddedTask({ session, id, notes, today }) {
  const record = session.entry(id);
  if (!record || record.trashedAt) return null;
  const item = projectItem(record);
  const status = session.status(id);
  const destination = item.kind === 'appointment' ? 'Calendar' : ACTION_LISTS[listOf(item, notes, today)];
  const when = item.plannedOn ? ` · ${displayDay(item.plannedOn)}` : '';
  return <>
    <span>{status === 'Saved' ? `Added “${item.title}” to ${destination}${when}.` : `“${item.title}” · ${status}`}</span>
    {session.trouble(id) && !session.conflict(id) ? <button onClick={() => session.flush(id)}>Retry save</button> : null}
  </>;
}
function ItemVersion({ record, folders }) {
  if (!record) return <p>No version is available.</p>;
  const item = projectItem(record);
  return <div className="work-item-version"><h3>{item.title || 'Day margin'}</h3><p>{item.completed ? `Completed ${displayDay(dayInZone(item.completedAt, item.completedTimeZone))}` : 'Open'} · {item.plannedOn ? `Planned ${displayDay(item.plannedOn)}` : 'No planned day'}{item.dueOn ? ` · Due ${displayDay(item.dueOn)}` : ''}</p><p>{folders.find(folder => folder._id === (item.folder?._id || item.folder))?.name || 'Work inbox'}{item.startTime ? ` · ${item.startTime}–${item.endTime}` : ''}</p>{item.content ? <p>{item.content}</p> : null}<details><summary>History · {item.history.length}</summary><ol>{item.history.map(event => <li key={event.operationId}>{event.type}{event.plannedOn ? ` · ${displayDay(event.plannedOn)}` : ''} · {new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: event.timeZone }).format(new Date(event.actionAt))} · {event.timeZone}{event.pending ? ' · Pending sync' : ''}</li>)}</ol></details></div>;
}
const viewKey = account => `noeis:work-view:${account}`;
const actionLinks = { needs: 'new', outstanding: 'next', waiting: 'waiting', someday: 'someday', upcoming: 'upcoming' };
// Work opens on Actions; a link that names a day opens that day.
const viewOf = (value, date) => Object.hasOwn(actionLinks, value) ? 'actions' : value || (validDay(date) ? 'today' : 'actions');
const actionList = (value, view) => Object.hasOwn(ACTION_LISTS, value) ? value : actionLinks[view] || 'all';
const viewOfKept = value => { try { if (!value || typeof value !== 'object' || Array.isArray(value)) return {}; if (value.timeZone) new Intl.DateTimeFormat('en', { timeZone: value.timeZone }).format(); return value; } catch (_) { return {}; } };

export default function WorkNotes() {
  const [params, setParams] = useSearchParams();
  const [session] = useState(() => workSessionFor(localStorage.getItem('token') || ''));
  const version = useSyncExternalStore(session.subscribe, session.snapshot);
  const [selected, setSelected] = useState(params.get('note') || '');
  const [fresh, setFresh] = useState('');
  const [query, setQuery] = useState('');
  // How Work is set (its time zone, the week open or shut) is the same on every device.
  const [kept, keepPreferences] = useReaderState('work.view', {}, viewKey(workAccount(localStorage.getItem('token') || '')));
  const preferences = viewOfKept(kept);
  const setPreferences = change => keepPreferences(current => change(viewOfKept(current)));
  const timeZone = preferences.timeZone || deviceTimeZone();
  const [today, setToday] = useState(() => dayInZone(new Date(), timeZone));
  const openedDay = useRef(today);
  useEffect(() => { const refresh = () => setToday(dayInZone(new Date(), timeZone)); refresh(); const clock = window.setInterval(refresh, 60000); return () => window.clearInterval(clock); }, [timeZone]);
  const [day, setDay] = useState(() => validDay(params.get('date')) ? params.get('date') : today);
  const [view, setView] = useState(viewOf(params.get('view'), params.get('date')));
  // The list is state beside the view, so moving to a list renders it in one pass, never the previous list first.
  const [filter, setFilter] = useState(actionList(params.get('list'), params.get('view')));
  const [folder, setFolder] = useState(params.get('folder') || 'all');
  const calendarMode = preferences.calendarMode === 'week' ? 'week' : 'compact';
  const setCalendarMode = mode => setPreferences(current => ({ ...current, calendarMode: mode }));
  const [folderEditing, setFolderEditing] = useState(null);
  const [noteEditing, setNoteEditing] = useState('');
  const [projectBrief, setProjectBrief] = useState('');
  const [projectRenaming, setProjectRenaming] = useState('');
  const [deletion, setDeletion] = useState(null);
  const [folderFor, setFolderFor] = useState(false);
  const [folderKind, setFolderKind] = useState('folder');
  const [folderIn, setFolderIn] = useState(null);
  const [joining, setJoining] = useState(false);
  const [itemDraft, setItemDraft] = useState(null);
  const [openTask, setOpenTask] = useState('');
  const [move, setMove] = useState(null);
  const [moveLinked, setMoveLinked] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [jotChoice, setJotChoice] = useState('');
  const [zoneInput, setZoneInput] = useState(timeZone);
  const folderOperation = useRef(''), itemTimers = useRef(new Map()), ownURL = useRef(params.toString());
  const [mobileShelf, setMobileShelf] = useState(false);
  const narrow = useMediaQuery('(max-width: 900px)');
  const [shelfCollapsed, setShelfCollapsed] = useState(false);
  const shelfTrigger = useRef(null);
  const [sheet, setSheet] = useState(null);
  const [source, setSource] = useState(null);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false), intent = useRef(''), timer = useRef(null);
  const [notice, setNotice] = useState('');
  const [newFolder, setNewFolder] = useState('');
  const [locked, setLocked] = useState(false);
  const [reauthenticate, setReauthenticate] = useState(false);
  const [quick, setQuick] = useState(false);
  const [filing, setFiling] = useState('');
  const [dragging, setDragging] = useState('');
  const departure = useRef(null), initialized = useRef(false), calendarFocus = useRef(null);
  const page = useRef(null), focusTask = useRef('');
  useLayoutEffect(() => {
    if (!focusTask.current || writing || !plannerViews.includes(view)) return;
    const row = [...(page.current?.querySelectorAll('[data-work-task]') || [])].find(input => input.dataset.workTask === focusTask.current);
    if (!row) return;
    focusTask.current = '';
    for (let details = row.closest('details'); details; details = details.parentElement.closest('details')) details.open = true;
    row.focus({ preventScroll: true }); row.scrollIntoView?.({ block: 'nearest' });
  });
  const [calendarOpen, setCalendarOpen] = useState({ day: true, note: false });
  const notes = session.entries(), note = session.entry(selected), conflict = session.conflict(selected);
  // Folders and projects share one store; a folder files a note, a project is an effort a note can be part of.
  const folders = session.folders().filter(item => item.kind !== 'project'), projectRecords = session.folders().filter(item => item.kind === 'project');
  const items = session.items().map(item => ({ ...projectItem(item), conflicted: Boolean(session.conflict(item.clientId)) }));
  const currentFolder = folders.find(item => item._id === folder), currentProject = view === 'project' && projectRecords.find(item => item._id === folder);
  const folderScope = view === 'folder' ? folder : view === 'inbox' ? '' : null;
  const writing = note && !note.trashedAt && !quick ? note : null;
  const trash = session.trashed(), deletedTasks = session.deletedTasks(), deletedProjects = session.deletedProjects();
  const home = writing && session.folders().find(item => item._id === placeOf(writing));
  const partOf = writing && projectRecords.find(item => item._id === (writing.project?._id || writing.project));
  const elsewhere = [...folders.filter(item => !item.archivedAt && item !== home), ...(home ? [{ _id: '', name: 'Inbox' }] : [])];
  const isWriting = entry => Boolean(writing) && (entry.clientId === selected || Boolean(writing._id && entry._id === writing._id));
  const needs = needsYou(projectRecords, notes, items, today);
  const scopedItems = items.filter(item => folderScope === null || (item.folder?._id || item.folder || '') === folderScope);
  const jots = scopedItems.filter(item => item.kind === 'jot' && item.plannedOn === day && (item.folder?._id || item.folder || '') === (folderScope || '')).sort((a, b) => String(a.capturedAt || a.createdAt || a.id).localeCompare(String(b.capturedAt || b.createdAt || b.id)));
  const jot = jots.find(item => item.clientId === jotChoice) || jots[0];
  const url = React.useCallback((patch = {}, replace = true) => {
    const next = { date: day, view, folder, list: filter, note: note?._id || '', ...patch };
    const value = new URLSearchParams({ date: next.date, view: next.view, ...(next.view === 'actions' && next.list !== 'all' ? { list: next.list } : {}), ...(next.folder && next.folder !== 'all' ? { folder: next.folder } : next.view === 'inbox' ? { folder: '' } : {}), ...(next.note ? { note: next.note } : {}), ...(next.entry ? { entry: next.entry } : {}) });
    ownURL.current = value.toString(); setParams(value, { replace });
  }, [day, view, folder, filter, note?._id, setParams]);
  const restoreURL = useRef(url); restoreURL.current = url;
  const quickNote = React.useCallback(() => { const id = session.capture({ folder: null, timeZone }); setSelected(id); setFresh(id); setQuick(true); restoreURL.current({ note: '' }); }, [session, timeZone]);
  useEffect(() => {
    if (params.toString() === ownURL.current) return; ownURL.current = params.toString();
    if (!session.canLeave()) { restoreURL.current(); setSheet('recovery'); return; }
    if (initialized.current && params.get('capture') === '1') { quickNote(); return; }
    setView(viewOf(params.get('view'), params.get('date'))); setFilter(actionList(params.get('list'), params.get('view'))); setFolder(params.get('folder') || 'all');
    if (validDay(params.get('date'))) setDay(params.get('date'));
    setSelected(params.get('note') || ''); setFresh('');
  }, [params, quickNote, session]);
  const update = patch => {
    if (!session.isCurrent()) { setLocked(true); return; }
    session.edit(selected, patch);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => session.flush(selected), 850);
  };
  const open = (id, entryDay) => {
    if (!session.canLeave()) { departure.current = () => open(id, entryDay); setSheet('recovery'); return; }
    session.flush(selected); session.load(); setSelected(id); setMobileShelf(false); setFresh(''); setNotice('');
    const entry = session.entry(id); url({ note: entry?._id || '', entry: validDay(entryDay) ? entryDay : '' }, false);
  };
  const captureIn = place => {
    if (currentFolder?.archivedAt && view === 'folder') { setNotice('Restore this folder before adding new writing.'); return; }
    if (!session.canLeave()) { departure.current = () => captureIn(place); setSheet('recovery'); return; }
    session.flush(selected); const id = session.capture({ ...fileIn(place, session.folders()), timeZone, occurredOn: day }); setSelected(id); setFresh(id); setMobileShelf(false);
    url({ note: '' });
  };
  const capture = () => captureIn(currentProject?._id || folderScope);
  useEffect(() => {
    const timers = itemTimers.current;
    const online = () => { if (!session.isCurrent()) { setLocked(true); return; } session.pending().forEach(([id]) => session.flush(id)); };
    // Writing left pending in another room goes up when you come back.
    resumeWorkSession(session, localStorage.getItem('token') || ''); session.load().then(online);
    const account = () => {
      session.refreshDrafts();
      const returned = resumeWorkSession(session, localStorage.getItem('token') || '');
      setLocked(!returned); if (returned && !session.authNeeded()) setReauthenticate(false);
    };
    // Coming back to the tab picks up what you wrote on another device; unsaved writing here always wins.
    const back = () => { account(); if (document.visibilityState !== 'hidden' && session.isCurrent()) session.load(); };
    const unload = event => { if (!session.canLeave()) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('online', online); window.addEventListener('storage', account); window.addEventListener('focus', back); document.addEventListener('visibilitychange', back); window.addEventListener('beforeunload', unload);
    return () => { window.clearTimeout(timer.current); timers.forEach(value => window.clearTimeout(value)); releaseWorkSession(session); window.removeEventListener('online', online); window.removeEventListener('storage', account); window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back); window.removeEventListener('beforeunload', unload); };
  }, [session]);
  useFirstContent(!session.loading());
  useEffect(() => {
    if (initialized.current || session.loading()) return;
    initialized.current = true;
    const pending = session.continuation();
    if (pending) { setSource(pending.source); intent.current = pending.operationId; setNotice('Your last “Continue” didn’t finish. Try again to open the same note.'); setSheet('continue'); }
    else if (params.get('capture') === '1') quickNote();
    else if (!selected) { const pending = session.pending().find(([, draft]) => !draft.note.workItem && !draft.note.trashedAt); if (pending) setSelected(pending[0]); }
  }, [version, params, quickNote, selected, session]);
  useEffect(() => {
    if (note?._id && params.get('note') !== note._id && !quick) url({ note: note._id });
  }, [note?._id, params, quick, setParams, url]);
  const closeSheet = React.useCallback(() => { if (!busyRef.current) { setSheet(null); setNotice(''); } }, []);
  const leave = (action) => {
    if (!session.canLeave()) { departure.current = action; setSheet('recovery'); return; }
    session.pending().forEach(([id]) => session.flush(id)); action();
  };
  const dismissCapture = () => leave(() => { if (!session.entry(selected)?._id && !session.pending().some(([id]) => id === selected)) session.discard(selected); setQuick(false); setFresh(''); setSelected(''); });
  const dismissQuick = React.useCallback(() => {
    if (!session.canLeave()) { departure.current = () => { setQuick(false); setFresh(''); setSelected(''); }; setQuick(false); setSheet('recovery'); return; }
    session.flush(selected); if (!session.pending().some(([id]) => id === selected) && !session.entry(selected)?._id) session.discard(selected);
    setQuick(false); setFresh(''); setSelected('');
  }, [selected, session]);
  useEffect(() => {
    const key = event => {
      if (locked || reauthenticate || !session.isCurrent() || sheet || quick || event.defaultPrevented) return;
      if (event.key === 'Escape' && mobileShelf) { event.preventDefault(); setMobileShelf(false); return; }
      if (event.key === 'Escape' && fresh) { event.preventDefault(); dismissCapture(); }
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && fresh) { event.preventDefault(); syncNote(); }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); syncNote(); }
    };
    document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key);
  });
  const restoreNote = async id => {
    const ok = await session.restore(id);
    setReceipt({ text: ok ? 'Note restored.' : `Restore pending: ${session.status(id)}. Keep this page open until saved.` });
  };
  const trashNote = id => leave(() => { setDeletion({ noteId: id }); setNotice(''); setSheet('delete-note'); });
  const confirmTrashNote = async () => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try {
      const id = deletion.noteId;
      const title = noteTitle(session.entry(id));
      window.clearTimeout(timer.current);
      const saving = session.trash(id);
      if (!session.entry(id)?.trashedAt) { setNotice('This note could not be moved. Your writing is still here.'); return; }
      if (selected === id) { setSelected(''); setFresh(''); url({ note: '' }); }
      const saved = await saving;
      setReceipt({ text: saved ? `“${title}” moved to Deleted. Linked to-dos are kept.` : `Move to Deleted pending: ${session.status(id)}. Keep this page open until saved. Linked to-dos are kept.`, undo: () => restoreNote(id) });
      setSheet(null); setDeletion(null);
    } finally { busyRef.current = false; setBusy(false); }
  };
  const trashTask = id => { setDeletion({ taskId: id }); setNotice(''); setSheet('delete-task'); };
  const changeTaskDeletion = async (id, deleted, undoRevision) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setNotice('');
    try {
      const task = await session.setTaskDeleted(id, deleted, undoRevision);
      if (!task) return;
      if (deleted) {
        setSheet(null); setDeletion(null); setOpenTask('');
        setReceipt({ text: `“${task.title}” moved to Deleted.`, undo: () => changeTaskDeletion(task._id, false, task.revision) });
      } else setReceipt({ text: `“${task.title}” restored.` });
    } catch (error) {
      if (deleted) setNotice(error.message);
      else setReceipt({ text: `Couldn’t confirm the restore. ${error.message}` });
    } finally { busyRef.current = false; setBusy(false); }
  };
  const prepareContinue = async id => {
    if (busyRef.current) return;
    const pending = session.continuation();
    if (pending) {
      setSource(pending.source); intent.current = pending.operationId; setChoosing(false); setSheet('continue');
      setNotice('Finish the last “Continue” first.'); return;
    }
    busyRef.current = true; setBusy(true); setNotice('');
    const ok = await session.flush(id);
    busyRef.current = false; setBusy(false);
    if (!ok || !session.entry(id)?._id || navigator.onLine === false) { setNotice('Wait for this note to save, then continue.'); return; }
    setSource(session.entry(id)); intent.current = operationId(); setChoosing(false); setSheet('continue');
  };
  const confirm = async () => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setNotice('');
    try {
      const id = await session.continueFrom(source, intent.current, { timeZone });
      if (id) { setSheet(null); setSelected(id); setFresh(id); setMobileShelf(false); url({ note: id }); }
    } catch (error) {
      const current = error?.response?.data?.current;
      if (error?.response?.status === 409 && current) {
        setSource(current); intent.current = operationId();
        setNotice('The original changed. Check these words, then confirm.');
      } else setNotice(error?.response?.data?.error || error?.message || 'Couldn’t continue. Your note is unchanged. Try again.');
    } finally { busyRef.current = false; setBusy(false); }
  };
  const download = () => {
    const blob = new Blob([JSON.stringify({ writing: session.pending().map(([, draft]) => draft.note), openDrafts: session.open.recovery() }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = 'work-notes-recovery.json'; link.click(); URL.revokeObjectURL(url);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText([...session.pending().map(([, draft]) => `${draft.note.title || ''}\n${noteWords(draft.note)}\n${draft.note.workingState?.nextTimeLine?.text || ''}`), ...session.open.recovery().map(draft => `${KIND_LABEL[draft.kind]}: ${draft.title}`)].join('\n\n')); setNotice('Writing copied.'); }
    catch (_) { setNotice('Couldn’t copy. Select the text, or download a copy.'); }
  };
  const scope = (nextView, nextFolder = 'all', { list = 'all', task = '', date = today } = {}) => leave(() => {
    const nextDay = plannerViews.includes(nextView) ? date : day;
    focusTask.current = task;
    setView(nextView); setFilter(list); setFolder(nextFolder); setDay(nextDay); setSelected(''); setFresh(''); setMobileShelf(false);
    url({ view: nextView, folder: nextFolder, list, date: nextDay, note: '' }, false);
  });
  // A day is a view of its own: choosing one shows the day, never a note from it.
  // Choosing a day from anywhere in Work opens that day's page.
  const selectDay = (next, calendarControl, task = '') => leave(() => {
    focusTask.current = task;
    if (calendarControl !== undefined) setCalendarOpen(current => ({ ...current, day: true }));
    if (calendarControl) calendarFocus.current = { day: next, control: calendarControl };
    setView('today'); setFolder('all'); setDay(next); setSelected(''); setFresh(''); setMobileShelf(false);
    url({ view: 'today', folder: 'all', date: next, note: '' }, false);
  });
  const renameNote = id => { setNoteEditing(id); setNewFolder(session.entry(id)?.title || ''); setNotice(''); setSheet('rename-note'); };
  const editProject = (item, action = 'description') => {
    if (action === 'delete') return prepareProjectDeletion(item);
    if (action === 'rename') { scope('project', item._id); setProjectRenaming(item._id); return; }
    if (action === 'folder') return newFolderDialog(false, 'folder', item);
    setFolderEditing(item); setNewFolder(item.name); setProjectBrief(item.brief || ''); setNotice(''); setSheet('manage-project');
  };
  const prepareProjectDeletion = item => leave(async () => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setNotice(''); setSheet('delete-project'); setDeletion({ project: item });
    try {
      const preview = await session.previewProjectDeletion(item._id);
      if (preview) setDeletion({ project: item, preview, intent: operationId() });
    } catch (error) { setNotice(error?.response?.data?.error || error.message || 'Could not review this deletion. Nothing changed.'); }
    finally { busyRef.current = false; setBusy(false); }
  });
  const confirmProjectDeletion = async () => {
    if (busyRef.current || !deletion?.preview) return;
    busyRef.current = true; setBusy(true); setNotice('');
    try {
      const result = await session.deleteProject(deletion.project._id, deletion.preview, deletion.intent, { autoErase: true });
      if (!result) return;
      if (result.project.deleted.restoredAt) { setSheet(null); setDeletion(null); setReceipt({ text: 'This project was already restored. Nothing was deleted again.' }); return; }
      setSheet(null); setDeletion(null); setSelected(''); setFresh(''); scope('trash', '');
      setReceipt({ text: `“${result.project.name}” and its reviewed notes and tasks moved to Deleted.`, undo: () => restoreProject(result.project) });
    } catch (error) { setNotice(error.message || 'Deletion did not finish. Retry safely.'); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const restoreProject = async project => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try { const result = await session.restoreProject(project); if (result) setReceipt({ text: `“${project.name}” and its deleted notes and tasks restored.` }); }
    catch (error) { setReceipt({ text: error.message || 'Could not restore. Refresh Deleted to check whether this project is still available.' }); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const openFolder = item => { setFolderEditing(item); setNewFolder(item.name); folderOperation.current = operationId(); setNotice(''); setSheet('manage-folder'); };
  const place = folderKind === 'project' ? 'Project' : 'Folder';
  // From a note's place line, the new folder is where that note goes; from the rail it is only a new place.
  const newFolderDialog = (forNote = false, kind = 'folder', parent = null) => { setFolderFor(forNote); setFolderKind(kind); setFolderIn(parent); setFolderEditing(null); setNewFolder(''); folderOperation.current = operationId(); setNotice(''); setSheet('folder'); };
  const newItem = (defaults = {}) => { if (currentFolder?.archivedAt && view === 'folder') { setNotice('Restore this folder before adding planned work.'); return; } const at = fileIn(currentProject?._id || folderScope, session.folders()); setItemDraft({ defaults: { folder: at.folder || '', project: at.project || '', ...defaults }, intent: operationId() }); setNotice(''); setSheet('item'); };
  const editItem = (item, mode = 'edit') => {
    setItemDraft({ item, intent: operationId() }); setNotice('');
    if (mode !== 'history' && session.conflict(item.clientId)) { setSheet('item-conflict'); return; }
    if (item.kind === 'jot') { leave(() => { const folder = item.folder?._id || item.folder || ''; const view = folder ? 'folder' : 'inbox'; setView(view); setFolder(folder); setDay(item.plannedOn); setSelected(''); setJotChoice(item.clientId); url({ view, folder, date: item.plannedOn, note: '' }, false); setSheet('margin'); }); return; }
    setSheet(mode === 'history' ? 'history' : 'item');
  };
  const editItemPatch = (id, patch) => { session.edit(id, patch); window.clearTimeout(itemTimers.current.get(id)); itemTimers.current.set(id, window.setTimeout(() => session.flush(id), 850)); };
  const action = (id, values, changes) => {
    if (session.conflict(id)) { editItem({ ...session.entry(id), clientId: id }); return null; }
    let patch;
    if (changes) {
      const { title, ...metadata } = changes;
      patch = { ...(title !== undefined && { title }), workItem: { ...session.entry(id).workItem, ...metadata } };
    }
    const operation = session.action(id, { timeZone, ...values }, patch);
    if (operation) session.flush(id);
    return operation;
  };
  const reopenTask = item => {
    if (!action(item.clientId, { type: 'reopen' })) return;
    const list = listOf(item, notes, today);
    if (item.plannedOn && list === 'next') selectDay(item.plannedOn, undefined, item.clientId);
    else scope('actions', 'all', { list, task: item.clientId });
  };
  const saveItem = async value => {
    if (busyRef.current) return; busyRef.current = true; setBusy(true); setNotice('');
    try {
      let linked = value.noteId, createdNote = itemDraft.createdNote;
      if (value.createNote) {
        if (!createdNote) { createdNote = session.capture({ title: value.title, folder: value.folder || null, project: value.project || null, occurredOn: value.plannedOn || day, withText: value.withText, timeZone }); session.edit(createdNote, { title: value.title }); setItemDraft(current => ({ ...current, createdNote })); }
        linked = session.entry(createdNote)?._id || createdNote;
      }
      let id = itemDraft.item?.clientId || itemDraft.clientId;
      const workItem = { kind: value.kind, noteId: linked || null, dueOn: value.dueOn || null, priority: value.kind === 'appointment' ? 0 : value.priority, startTime: value.kind === 'appointment' ? value.startTime : '', endTime: value.kind === 'appointment' ? value.endTime : '' };
      if (!id) { id = session.capture({ title: value.title, folder: value.folder || null, project: value.project || null, timeZone, workItem: { ...workItem, plannedOn: value.plannedOn || null } }); setItemDraft(current => ({ ...current, clientId: id })); }
      const current = session.entry(id);
      session.edit(id, { title: value.title, folder: value.folder || null, project: value.project || null, withText: value.withText, workItem: { ...current.workItem, ...workItem } });
      if (itemDraft.item && (value.plannedOn || null) !== (projectItem(current).plannedOn || null)) session.action(id, { type: 'plan', plannedOn: value.plannedOn || null, timeZone });
      const ok = await session.flush(id);
      if (ok) {
        setSheet(null);
        if (!itemDraft.item) setReceipt({ added: id });
        if (createdNote) open(createdNote);
      }
      else if (session.conflict(id)) { setItemDraft({ item: { ...session.entry(id), clientId: id } }); setSheet('item-conflict'); }
      else setNotice(session.status(id));
    } finally { busyRef.current = false; setBusy(false); }
  };
  const applyReviewedItem = async () => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setNotice('');
    try {
      session.rebaseItem(itemDraft.item.clientId);
      const accepted = await session.flush(itemDraft.item.clientId);
      if (!session.isCurrent()) return;
      if (accepted) setSheet(null); else setNotice(session.status(itemDraft.item.clientId));
    } finally { busyRef.current = false; setBusy(false); }
  };
  // The project page saves its state, brief and links one after another, each against the revision the last one left.
  const projectSaves = useRef(Promise.resolve());
  const saveProject = (target, patch, reviewChanges = false) => {
    projectSaves.current = projectSaves.current.then(() => {
      const current = session.folders().find(item => item._id === target._id) || target;
      const changedWhileEditing = Object.keys(patch).some(key => (current[key] || '') !== (target[key] || ''));
      if (reviewChanges && changedWhileEditing) throw new Error('This project changed while you were editing. Close and reopen it to review the latest version.');
      return session.updateFolder(current, patch);
    }).catch(error => {
      setNotice(error?.response?.data?.error || error.message || 'That did not save.');
      return null;
    });
    return projectSaves.current;
  };
  const saveName = async event => {
    event.preventDefault(); if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setNotice('');
    try {
      if (sheet === 'rename-note') {
        if (session.conflict(noteEditing)) { setNotice('This note changed elsewhere. Open the note to review both versions before renaming.'); return; }
        session.edit(noteEditing, { title: newFolder.trim() });
        if (!await session.flush(noteEditing)) { setNotice(session.status(noteEditing)); return; }
      } else {
        const patch = {};
        if (newFolder.trim() !== folderEditing.name) patch.name = newFolder.trim();
        if (projectBrief !== (folderEditing.brief || '')) patch.brief = projectBrief;
        if (Object.keys(patch).length && !await saveProject(folderEditing, patch, true)) return;
      }
      setSheet(null); setReceipt({ text: sheet === 'rename-note' ? 'Note renamed.' : 'Project updated.' });
    } finally { busyRef.current = false; setBusy(false); }
  };
  const mutateFolder = async patch => { if (busyRef.current) return; busyRef.current = true; setBusy(true); setNotice(''); try { const saved = await session.updateFolder(folderEditing, patch, folderOperation.current); if (saved) { setSheet(null); setReceipt({ text: saved.archivedAt ? 'Folder set aside. Its writing and planned work are kept.' : 'Folder updated.' }); } } catch (error) { setNotice(error?.response?.data?.error || 'Could not update this folder. Retry.'); } finally { busyRef.current = false; setBusy(false); } };
  const reorderFolder = async offset => { if (busyRef.current) return; const order = folders.filter(item => !item.archivedAt).map(item => item._id), at = order.indexOf(folderEditing._id), target = at + offset; if (target < 0 || target >= order.length) return; [order[at], order[target]] = [order[target], order[at]]; busyRef.current = true; setBusy(true); try { await session.reorderFolders(order, folderOperation.current); setSheet(null); } catch (error) { setNotice(error?.response?.data?.error || 'Could not reorder. Reload the folders and retry.'); } finally { busyRef.current = false; setBusy(false); } };
  const fileRecords = async (records, target, restoring = false) => {
    const previous = records.map(item => ({ clientId: item.clientId, folder: item.folder || null, project: item.project || null }));
    records.forEach(item => session.edit(item.clientId, restoring ? { folder: item.folder, project: item.project } : fileIn(target, session.folders())));
    setSheet(null);
    setReceipt({ text: 'Saved on this device. It syncs when you’re back online.' });
    const accepted = await Promise.all(records.map(item => session.flush(item.clientId)));
    if (!session.isCurrent()) return;
    setReceipt({ text: accepted.every(Boolean) ? (restoring ? 'Previous folders restored.' : `Filed in ${session.folders().find(item => item._id === target)?.name || 'the inbox'}.`) : 'A few moves didn’t save. Nothing is lost. Try again.',
      ...(restoring ? {} : { undo: () => fileRecords(previous, null, true) }) });
  };
  const fileNote = (target, entry = { ...note, clientId: selected }) => {
    const linked = items.filter(item => [entry._id, entry.clientId].filter(Boolean).includes(item.noteId) && ['task', 'question'].includes(item.kind));
    if (linked.length) { setMove({ target, items: linked, entry }); setMoveLinked(false); setSheet('move'); }
    else fileRecords([entry], target);
  };
  // A note joins a project without leaving its folder; the lines it left open follow it in.
  const joinProject = target => { setJoining(false); session.edit(selected, { project: target }); session.flush(selected); };
  // Any note row can be dragged onto a place in the rail; the drop files it exactly as the place line does.
  // The pointer carries only the note's title in the reading face; the rail shows where it will land.
  const dragLabel = title => { const label = document.createElement('span'); label.className = 'work-drag-label'; label.textContent = title; document.body.appendChild(label); window.setTimeout(() => label.remove()); return label; };
  const drag = entry => ({ draggable: true, 'data-lifted': dragging === entry.clientId || undefined, onDragStart: event => { event.dataTransfer.setData('text/plain', entry.clientId); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setDragImage?.(dragLabel(noteTitle(entry)), 12, 12); setDragging(entry.clientId); }, onDragEnd: () => setDragging('') });
  const dropNote = (clientId, target) => { const entry = session.entry(clientId); setDragging(''); if (entry && placeOf(entry) !== target) fileNote(target, { ...entry, clientId }); };
  // A folder dragged into a project brings the notes that were part of its old project along; out of one, they leave it.
  const moveFolder = async (folder, target) => {
    if (busyRef.current || folder._id === target || (folder.parentFolderId?._id || folder.parentFolderId || '') === target) return;
    busyRef.current = true; setBusy(true);
    try {
      const was = projectAround(folder, session.folders()), saved = await session.updateFolder(folder, { parentFolderId: target || null });
      if (!saved) return;
      const records = session.folders(), now = projectAround(saved, records);
      notes.filter(entry => entry.folder && isWithin(placeOf(entry), saved._id, records) && (entry.project?._id || entry.project || null) === was && was !== now)
        .forEach(entry => { session.edit(entry.clientId, { project: now }); session.flush(entry.clientId); });
      setReceipt({ text: `Moved ${saved.name} into ${records.find(item => item._id === target)?.name || 'Notes'}.` });
    } catch (error) { setReceipt({ text: error?.response?.data?.error || 'Could not move this folder. Retry.' }); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const linkedItems = items.filter(item => [note?._id, selected].filter(Boolean).includes(item.noteId));
  const notePending = session.pending().filter(([id]) => id === selected || linkedItems.some(item => item.clientId === id));
  const syncNote = () => Promise.all([selected, ...linkedItems.map(item => item.clientId)].filter(Boolean).map(id => session.flush(id)));
  const saveMark = <SaveMark pending={notePending.length > 0} trouble={notePending.map(([id]) => session.trouble(id)).find(Boolean)} savedAt={note?.updatedAt} onSave={syncNote} />;
  // Once captured, retries belong to this draft. The composer waits for the first
  // sync attempt, then the receipt follows that same id through any retry.
  const captureLine = async (title, workItem, folder, project, expand = false) => {
    const id = session.capture({ folder, project, timeZone, workItem: { kind: 'task', noteId: null, priority: 0, startTime: '', endTime: '', ...workItem } });
    session.edit(id, { title });
    setReceipt({ added: id });
    if (expand) setOpenTask(id);
    await session.flush(id);
  };
  // A meeting starts its own note. One held before under the same name continues from last time.
  const startMeeting = async item => {
    if (item.noteId) { open(item.noteId); return; }
    const series = notes.filter(entry => entry._id && noteTitle(entry).toLowerCase() === item.title.trim().toLowerCase()).sort((a, b) => writtenDay(b).localeCompare(writtenDay(a)))[0];
    const continued = series && navigator.onLine !== false && !session.continuation() ? await session.continueFrom(series, operationId(), { timeZone }).catch(() => null) : null;
    const id = continued || session.capture({ folder: item.folder?._id || item.folder || null, timeZone });
    session.edit(id, { title: item.title, withText: item.withText || '', occurredOn: item.plannedOn });
    session.edit(item.clientId, { workItem: { ...session.entry(item.clientId).workItem, noteId: session.entry(id)._id || id } });
    session.flush(id); session.flush(item.clientId); open(id);
  };
  // Outstanding writes only a line's list, person and days; everything else about the line stays where it was.
  // One request per press: a retry after a lost answer returns the same draft rather than a second one.
  const weekIntent = useRef('');
  const draftWeek = async () => {
    weekIntent.current ||= operationId();
    const result = await session.draftWeekEdition({ through: today, timeZone, intent: weekIntent.current });
    weekIntent.current = '';
    if (result?.note) open(result.note._id);
    return result;
  };
  const sortLine = (id, patch) => { session.edit(id, { workItem: { ...session.entry(id).workItem, ...patch } }); return session.flush(id); };
  const captureOutstanding = (text, project = null, expand = false) => {
    const { title, ...read } = readOutstanding(text, today);
    return captureLine(title || text.trim(), read, null, project, expand);
  };
  const evening = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(new Date())) >= 15;
  const owed = writing ? owes(items, peopleIn(writing.withText)) : [];
  const writeJot = value => { let id = jot?.clientId; if (!id && !value.trim()) return; if (!id) id = session.capture({ folder: folderScope || null, timeZone, workItem: { kind: 'jot', plannedOn: day } }); editItemPatch(id, { content: value }); };
  const occupiedPriorities = (date, except) => items.filter(item => item.id !== except && !item.completed && item.plannedOn === date && item.priority).map(item => item.priority);
  const historyItem = itemDraft?.item && session.items().find(item => item.clientId === itemDraft.item.clientId);
  // Away from its row (a note's follow-ups, the week), a to-do opens the same card in the side sheet.
  const openedInSheet = itemDraft?.item && ['task', 'question'].includes(itemDraft.item.kind) && items.find(item => item.clientId === itemDraft.item.clientId);
  // A to-do captured a moment ago takes its saved id once the server answers; the open card follows it.
  const openId = items.some(item => item.clientId === openTask) ? openTask : session.entry(openTask)?._id || openTask;
  const cards = { trash: trashTask, open: openId, toggle: id => setOpenTask(id === openId ? '' : id), plan: (id, plannedOn) => action(id, { type: 'plan', plannedOn }), review: editItem, taken: occupiedPriorities, folders, projects: projectRecords, notes,
    patch: (id, { workItem, ...values }) => editItemPatch(id, { ...values, ...(workItem ? { workItem: { ...session.entry(id).workItem, ...workItem } } : {}) }) };
  const predecessor = note?.continuesFromEntryId && notes.find(item => item._id === note.continuesFromEntryId);
  const stillOpen = items.filter(item => ['task', 'question'].includes(item.kind) && !item.completed && predecessor && item.noteId === predecessor._id);
  const meetingTime = note && items.find(item => item.kind === 'appointment' && item.noteId === note._id);
  const onward = notes.filter(item => item.continuesFromEntryId === note?._id && note?._id);
  const signIn = session.authNeeded() ? <button onClick={() => { window.clearTimeout(timer.current); setNotice(''); setReauthenticate(true); }}>Log in to sync</button> : null;
  if (reauthenticate || locked || !session.isCurrent()) return <main className="work-locked">
    <h1>{locked || !session.isCurrent() ? 'Account changed' : 'Log in to sync'}</h1>
    <p>{session.canLeave() ? (session.pending().length ? 'Your writing is on this device. Log back in to pick up where you were.' : 'Log back in to pick up where you were.') : 'You were logged out. Your latest writing is only on this page, not saved on this device. Keep it open and log back in to save it.'}</p>
    {reauthenticate ? <Login recovery onLoginSuccess={() => {
      if (resumeWorkSession(session, localStorage.getItem('token') || '')) { setLocked(false); setReauthenticate(false); setNotice(''); session.load(); }
      else setNotice('That’s a different account. Log in to the one you started with to save this writing.');
    }} /> : <button onClick={() => { setNotice(''); setReauthenticate(true); }}>Log in to that account</button>}
    {notice && reauthenticate ? <p role="alert">{notice}</p> : null}
  </main>;
  if (session.compatible() === false) return <main className="work-locked"><h1>{session.authNeeded() ? 'Log in to sync' : 'Work is updating'}</h1><p role="alert">{session.error() || 'Noeis is updating. Try again in a minute. Your writing stays here.'}</p><p>Keep this page open if you have unsynced writing.</p>{signIn}<button disabled={session.authNeeded()} onClick={() => session.load()}>Retry Work</button></main>;
  const changeCalendarMode = mode => {
    if (!writing) calendarFocus.current = { day, control: 'mode' };
    setCalendarMode(mode);
    if (!writing) return;
    window.requestAnimationFrame(() => {
      const information = document.querySelector('.work-note-information');
      if (mode === 'week') {
        if (information) information.open = false;
        document.querySelector('.work-page > .work-calendar .work-week-toggle')?.focus();
      } else information?.querySelector('summary')?.focus({ preventScroll: true });
    });
  };
  const plannerView = !writing && !note?.trashedAt && plannerViews.includes(view);
  const onWeek = () => scope('week', 'all', { date: view === 'today' ? day : today });
  const weekLink = <WorkWeekLink day={view === 'today' || view === 'week' ? day : today} onOpen={onWeek} />;
  const addPlan = text => {
    if (currentFolder?.archivedAt && view === 'folder') { newItem(); return; }
    if (readOutstanding(text, today).list !== 'next') return captureOutstanding(text);
    const { title, ...read } = readPlan(text, today);
    return captureLine(title, { ...read, plannedOn: read.plannedOn || day }, folderScope || null, null);
  };
  const calendarSurface = writing ? 'note' : 'day';
  const planner = <WorkCalendar timeZone={timeZone} oneThing={needs.oneThing} page={view === 'today' && !writing} mark={writing ? writtenDay(note) : null} drag={drag} day={writing ? writtenDay(note) : day} today={today} mode={calendarMode} onMode={changeCalendarMode} onDay={selectDay} pickerOpen={calendarOpen[calendarSurface]} onPicker={open => setCalendarOpen(current => current[calendarSurface] === open ? current : { ...current, [calendarSurface]: open })} focusRequest={calendarFocus} items={scopedItems} notes={notes} query={query} folders={folders} projects={projectRecords} onRenameNote={renameNote} onTrashNote={trashNote} onOpen={open} onEdit={editItem} onAction={action} onStart={startMeeting} onNew={newItem} onPlan={addPlan} weekLink={weekLink} margin={<WorkMargin disabled={Boolean(currentFolder?.archivedAt && !jot)} jots={jots} jot={jot} session={session} onChoose={setJotChoice} onChange={writeJot} onReview={editItem} />} />;
  const paper = writing ? <article className="work-note-paper">
            {note.continuesFromEntryId ? <p className="work-last-time">Last time{predecessor ? <>, <button onClick={() => open(predecessor.clientId)}>{noteDate(note.continuationBridge || predecessor)}</button></> : null}{note.continuationBridge?.text?.trim() ? <>, you left yourself: <q>{note.continuationBridge.text.trim()}</q></> : '.'}</p> : null}
            {owed.length ? <section className="work-owed" aria-label="Owed to you"><h2>{[...new Set(owed.map(item => item.waitingOn))].join(' and ')} {new Set(owed.map(item => item.waitingOn)).size === 1 ? 'owes' : 'owe'} you</h2>{owed.map(item => <p key={item.id}>{item.title}<small>{daysBetween(item.sortedOn || writtenDay(item), today)} days</small></p>)}</section> : null}
            {conflict ? <section className="work-conflict" role="alert"><h2>{conflict.erasedAt ? 'The server copy was permanently erased' : 'This note changed elsewhere'}</h2><p>{conflict.erasedAt ? 'Your unsaved device draft remains here. It will not be uploaded unless you explicitly keep it as a new note.' : 'This note was changed somewhere else. Both versions are kept.'}</p>{!conflict.erasedAt ? <details><summary>See the other version</summary><h3>{noteTitle(conflict)}</h3><p className="work-server-prose">{noteWords(conflict)}</p><blockquote>{conflict.workingState?.nextTimeLine?.text}</blockquote></details> : null}<button onClick={() => { session.useServer(selected); setFresh(''); }}>{conflict.erasedAt ? 'Discard device draft' : 'Use the other version'}</button><button onClick={() => { const id = session.saveAsNew(selected); setSelected(id); setFresh(id); }}>Keep mine as a new note</button></section> : null}
            <div className="work-save-state"><span className="work-note-location">{home?.kind === 'project' ? 'Projects' : 'Notes'} / {home?.name || 'Inbox'}</span>{saveMark}</div>
            <WorkFollowups folders={folders} key={selected} carried={stillOpen} note={{ ...note, clientId: selected }} tomorrow={shiftDay(today, 1)} session={session} timeZone={timeZone} onEdit={editItem} onAction={action} onConflict={item => { setItemDraft({ item }); setSheet('item-conflict'); }}>{makeOpen => <WorkNoteEditor key={`${selected}:${conflict ? 'conflict' : ''}`} heading={<div className="work-note-heading"><div className="work-note-title"><textarea className="work-title" aria-label="Note title" placeholder={noteTitle(note)} value={note.title || ''} rows={1} onChange={event => update({ title: event.target.value })} /></div><WorkMenu label="Note information" icon="down" className="work-note-information">            <WorkNoteDate note={note} />

            <p className="work-place-line" role="group" aria-label="Where this note lives">In <button aria-expanded={!home || filing === selected} onClick={() => home ? setFiling(value => value === selected ? '' : selected) : scope('inbox', '')}>{home?.name || 'your Inbox'}</button>, written {displayDay(writtenDay(note))}{note.withText?.trim() ? `, with ${note.withText.trim()}` : ''}{meetingTime ? ` at ${meetingTime.startTime}–${meetingTime.endTime}` : ''}.{!home || filing === selected ? <span className="work-file-in"> {home ? 'Move to' : 'File in'} {elsewhere.map((item, index) => <React.Fragment key={item._id || 'inbox'}><button onClick={() => { setFiling(''); fileNote(item._id); }}>{item.name}</button>{index < elsewhere.length - 1 ? ', ' : ' '}</React.Fragment>)}or <button onClick={() => newFolderDialog(true)}>a new folder</button>.</span> : null}{' '}<span className="work-file-in">{partOf && partOf !== home ? <>Part of <button onClick={() => scope('project', partOf._id)}>{partOf.name}</button>.</> : null} {joining ? <>{partOf ? 'Move to' : 'Add to'} {projectRecords.filter(item => !item.archivedAt && item !== partOf).map(item => <React.Fragment key={item._id}><button onClick={() => joinProject(item._id)}>{item.name}</button>, </React.Fragment>)}{partOf ? <><button onClick={() => joinProject(null)}>no project</button>, </> : null}or <button onClick={() => newFolderDialog(true, 'project')}>a new project</button>.</> : <button aria-expanded={false} onClick={() => setJoining(true)}>{partOf ? 'Change project' : 'Add to a project'}</button>}</span></p><Pencil pencil={note.pencil} />
            <details className="work-note-details"><summary>People and meeting date</summary><label>With<input aria-label="With" placeholder="Add people, if useful" value={note.withText || ''} onChange={event => update({ withText: event.target.value })} /></label><label>Meeting date<input aria-label="Occurred on" type="date" value={note.occurredOn || ''} onChange={event => update({ occurredOn: event.target.value })} /></label></details>{calendarMode === 'week' ? <button onClick={() => changeCalendarMode('compact')}>Close week</button> : planner}</WorkMenu></div>} onRename={() => renameNote(selected)} onTrash={() => trashNote(selected)}
              returnLine={<label className="work-return"><span>Next time</span><textarea rows={1} aria-label="Return line" value={note.workingState?.nextTimeLine?.text || ''} placeholder="A line for next time" onChange={event => update({ workingState: { ...note.workingState, nextTimeLine: { text: event.target.value, target: null } } })} /></label>}
              footer={<><div className="work-foot">
            <button className="work-continue" aria-label={`Continue this note: ${noteTitle(note)}`} disabled={busy || !note._id} onClick={() => prepareContinue(selected)}>Continue this note</button><HandOff context={note._id ? { kind: 'work_note', id: note._id, title: noteTitle(note) } : null} /></div>

            {onward.length ? <nav className="work-onward" aria-label="Continued in">{onward.map(item => <button key={item.clientId} onClick={() => open(item.clientId)}>Continued in {noteTitle(item)} · {noteDate(item)}</button>)}</nav> : null}</>} note={note} sourceBlock={params.get('block')} sourceDay={params.get('entry')} today={today} fresh={fresh === selected} onChange={update} onMakeOpen={makeOpen} />}</WorkFollowups>

          </article> : null;
  return <WorkTaskCards.Provider value={cards}><div className={`work-notes${sheet === 'item' ? ' has-inspector' : ''}`}>
    <div inert={sheet || quick ? true : undefined}>
      <div className={`work-layout ${mobileShelf ? 'is-shelf-open' : ''} ${shelfCollapsed ? 'is-shelf-collapsed' : ''}`}>
        <WorkShelf showNavigation={!shelfCollapsed && (!narrow || mobileShelf)} onRename={renameNote} onProjectMenu={editProject} onTrash={trashNote} trashedCount={trash.filter(note => !note.deletionBatchId).length + deletedTasks.length + deletedProjects.length} unsorted={needs.new.length} projects={projectRecords} dragging={dragging} drag={drag} onDropNote={dropNote} onMoveFolder={moveFolder} onClose={() => { setMobileShelf(false); window.requestAnimationFrame(() => shelfTrigger.current?.focus()); }} onCollapse={() => { setMobileShelf(false); setShelfCollapsed(true); window.requestAnimationFrame(() => shelfTrigger.current?.focus()); }} notes={notes} folders={folders} place={writing ? (view === 'project' ? partOf?._id : home?._id) || '' : currentProject?._id || folderScope} current={isWriting} view={view} query={query} onQuery={setQuery} onScope={scope} onOpen={open} onCapture={capture} onNewFolder={() => newFolderDialog()} onFolderMenu={openFolder} timeZone={timeZone} onTimeZone={() => { setZoneInput(timeZone); setSheet('timezone'); }} loading={session.loading()} error={session.error()} onRetry={() => session.load()} />
        <main className="work-page" ref={page}>
          {!sheet && !quick ? signIn : null}
          <div className="work-mobile-nav"><button ref={shelfTrigger} onClick={() => { setMobileShelf(true); setShelfCollapsed(false); }}>Notes &amp; folders</button><button aria-label="New Work note" onClick={capture}>New note</button></div>
          {openedDay.current !== today && day === openedDay.current ? <p className="work-new-day">It’s a new day. This note keeps the day it was written. <button onClick={() => selectDay(today)}>Open today</button></p> : null}
          {!writing && !mobileShelf && (narrow || shelfCollapsed) ? <div className="work-mobile-views"><WorkNavigation view={view} onScope={scope} unsorted={needs.new.length} /></div> : null}
          {plannerView ? <WorkWeekly session={session} today={today} day={view === 'today' ? day : today} timeZone={timeZone} items={items} folders={folders} notes={notes} onAction={action} onEdit={editItem} onNew={newItem} onOpen={open} onWeek={onWeek} showPlan={view === 'week'}>
            {view === 'today' ? planner : <section className={`work-${view}-page`}>
              <header className="work-day-header"><h1 className="work-page-title">{view === 'actions' ? 'Actions' : 'Weekly review'}</h1>{weekLink}</header>
              {view === 'actions' ? <WorkActions filter={filter} onFilter={list => { setFilter(list); url({ list }, false); }} needs={needs} items={items} notes={notes} folders={folders} projects={projectRecords} today={today} onSort={sortLine} onCapture={text => captureOutstanding(text, null, true)} onAction={action} onOpen={open} onEdit={editItem} onStart={startMeeting} onNew={newItem} />
                : !session.loading() && !session.error() ? <>
                  <WorkWeekClose initiallyOpen week={weekDays(today)[0]} today={today} timeZone={timeZone} items={items.filter(item => ['task', 'question'].includes(item.kind))} notes={notes} session={session} onAction={action} onSort={sortLine} onOpen={open} onMonday={item => selectDay(item.plannedOn, undefined, item.clientId)} />
                  {needs.new.length ? <button className="work-review-sort" onClick={() => scope('actions', 'all', { list: 'new' })}>To sort <small>{needs.new.length}</small></button> : null}
                  <WorkReviewDetails needs={needs} notes={notes} today={today} onReopen={reopenTask} onOpen={open} onProject={id => scope('project', id)} onSaveProject={saveProject} onWeekEdition={draftWeek} onAction={action} onSort={sortLine} />
                  {evening ? <WorkDayClose items={items} today={today} onAction={action} onSort={sortLine} /> : null}
                </> : null}
            </section>}
          </WorkWeekly> : writing && calendarMode === 'week' ? planner : null}
          {(!writing && view === 'trash') || note?.trashedAt ? <WorkTrash notes={trash} tasks={deletedTasks} onRestoreTask={id => changeTaskDeletion(id, false)} projects={deletedProjects} session={session} onRestore={restoreNote} onRestoreProject={restoreProject} busy={busy} /> : writing && view !== 'panes' ? paper : plannerView ? null : view === 'panes' ? <WorkPanes paper={paper} open={notes.find(isWriting)?.clientId || ''} onClose={() => leave(() => { setSelected(''); setFresh(''); url({ note: '' }); })} onWrite={captureIn} session={session} loading={session.loading()} narrow={narrow} records={projectRecords} notes={notes} needs={needs} today={today} folders={folders} onOpen={open} onAction={action} onEdit={editItem} onSort={sortLine} onCapture={(line, id) => captureOutstanding(line, id, true)} onNew={newItem} /> : view === 'projects' || (view === 'project' && !currentProject) ? <WorkProjects records={projectRecords} notes={notes} items={items} today={today} onDay={selectDay} onOpen={id => scope('project', id)} onAction={action} onNew={() => newFolderDialog(false, 'project')} /> : currentProject ? <WorkProject key={currentProject._id} record={currentProject} notes={notes} items={items} today={today} onAction={action} onCapture={captureOutstanding} onOpenNote={open} onNewNote={capture} onSave={saveProject} onEdit={editProject} onEditItem={editItem} renaming={projectRenaming === currentProject._id} renameBusy={busy} onRenameCancel={() => setProjectRenaming('')} onRenameSave={async name => { if (busyRef.current) return; busyRef.current = true; setBusy(true); try { if (name === currentProject.name || await saveProject(currentProject, { name }, true)) setProjectRenaming(''); } finally { busyRef.current = false; setBusy(false); } }} onRenameNote={renameNote} onTrashNote={trashNote} /> : <WorkIndex drag={drag} view={view} folder={currentFolder} folders={folders} projects={projectRecords} notes={notes} items={session.items()} query={query} onOpen={open} onItem={item => editItem(item)} onNew={newItem} onFolderMenu={openFolder} />}
          {notice && !sheet ? <p role="alert">{notice}</p> : null}
        </main>
      </div>
      {receipt ? <div className="work-receipt" role="status">{receipt.added ? <AddedTask id={receipt.added} session={session} notes={notes} today={today} /> : <span>{receipt.text}</span>}{receipt.undo ? <button onClick={() => { const undo = receipt.undo; setReceipt(null); undo(); }}>Undo</button> : null}<button aria-label="Dismiss receipt" onClick={() => setReceipt(null)}>Close</button></div> : null}
    </div>
    {sheet === 'continue' ? <WorkDialog title={choosing ? 'Choose a note to continue' : 'Continue from this note'} onClose={closeSheet}>
      {choosing ? <div className="work-source-list">{notes.filter(item => item._id).map(item => <button key={item.clientId} onClick={() => prepareContinue(item.clientId)}>{noteTitle(item)} · {noteDate(item)}</button>)}</div> : <><h3>{noteTitle(source)}</h3><p>{noteDate(source)}{source?.withText ? ` · with ${source.withText}` : ''}</p>{source?.workingState?.nextTimeLine?.text?.trim() ? <blockquote>{source.workingState.nextTimeLine.text}</blockquote> : <p>No return line was left on this note.</p>}<p>A new note for today in {folders.find(item => item._id === (source?.folder?._id || source?.folder))?.name || 'Work inbox'}. The original stays as it is.</p><div className="work-actions"><button disabled={busy} onClick={confirm}>Continue →</button><button disabled={busy || Boolean(session.continuation())} onClick={() => setChoosing(true)}>Choose another note</button></div></>}
      {signIn}{notice ? <p role="alert">{notice}</p> : null}<button disabled={busy} onClick={closeSheet}>Cancel</button>
    </WorkDialog> : null}
    {sheet === 'folder' ? <WorkDialog title={`New ${place.toLowerCase()}${folderIn ? ` in ${folderIn.name}` : ''}`} onClose={closeSheet}><form onSubmit={async event => { event.preventDefault(); if (busyRef.current || !newFolder.trim()) return; busyRef.current = true; setBusy(true); try { const created = await session.addFolder(newFolder, folderOperation.current, folderKind, folderIn?._id); if (created) { setSheet(null); if (folderFor) { setFiling(''); folderKind === 'project' ? joinProject(created._id) : fileNote(created._id); } else scope(folderKind, created._id); } } catch (error) { setNotice(error?.response?.data?.error || `Could not create this ${folderKind}. Retry.`); } finally { busyRef.current = false; setBusy(false); } }}><label>{place} name<input aria-label={`${place} name`} value={newFolder} onChange={event => setNewFolder(event.target.value)} /></label><button disabled={busy || !newFolder.trim()}>Create {place.toLowerCase()}</button></form>{signIn}{notice ? <p role="alert">{notice}</p> : null}<button onClick={closeSheet}>Cancel</button></WorkDialog> : null}
    {sheet === 'delete-task' && deletion?.taskId ? <WorkDialog title="Delete task?" onClose={closeSheet}>
      <p>Move “{session.entry(deletion.taskId)?.title}” to Deleted? You can restore it there. Any linked note stays in place.</p>
      {notice ? <p role="alert">{notice}</p> : null}
      <div className="work-actions"><button type="button" disabled={busy} onClick={closeSheet}>Cancel</button><button type="button" className="work-delete-note" disabled={busy} onClick={() => changeTaskDeletion(deletion.taskId, true)}>{busy ? 'Moving…' : 'Delete task'}</button></div>
    </WorkDialog> : null}
    {sheet === 'delete-note' && deletion?.noteId ? <WorkDialog title="Delete note?" onClose={closeSheet}><p>Move “{noteTitle(session.entry(deletion.noteId))}” to Deleted? Its linked tasks stay in your work.</p><p>You can restore it for at least 14 days. Nothing is permanently erased automatically.</p><div className="work-actions"><button type="button" onClick={closeSheet}>Cancel</button><button type="button" className="work-delete-note" disabled={busy} onClick={confirmTrashNote}>Delete note</button></div></WorkDialog> : null}
    {sheet === 'delete-project' && deletion?.project ? <WorkDialog title={`Delete ${deletion.project.name}?`} onClose={closeSheet}>
      {deletion.preview ? <><p>This moves the project, {deletion.preview.counts.notes} notes and {deletion.preview.counts.tasks} tasks to Deleted.</p>{deletion.preview.counts.excludedTasks ? <p>{deletion.preview.counts.excludedTasks} linked tasks belong to other projects and will stay active.</p> : null}{deletion.preview.counts.alreadyDeleted ? <p>{deletion.preview.counts.alreadyDeleted} already-deleted items will not be changed.</p> : null}<p>The project and these reviewed notes and tasks will be permanently erased on or after {deletion.preview.retentionDays} days after deletion. This cannot be undone. Restore the group from Deleted before its deadline to cancel automatic erasure. Previously deleted items and tasks belonging to other projects are not included. Independent copies and unsaved device drafts are not erased.</p></> : <p>{busy ? 'Reviewing this project’s notes and tasks…' : 'This deletion has not been reviewed. Nothing changed.'}</p>}
      {notice ? <p role="alert">{notice}</p> : null}<div className="work-actions"><button type="button" disabled={busy} onClick={closeSheet}>Cancel</button>{notice ? <button type="button" disabled={busy} onClick={() => prepareProjectDeletion(deletion.project)}>Review again</button> : null}<button type="button" className="work-delete-note" disabled={busy || !deletion.preview || Boolean(notice)} onClick={confirmProjectDeletion}>{busy ? 'Working…' : 'Delete project'}</button></div>
    </WorkDialog> : null}
    {sheet === 'rename-note' || sheet === 'manage-project' ? <WorkDialog title={sheet === 'rename-note' ? 'Rename note' : 'Edit project'} onClose={closeSheet}><form onSubmit={saveName}><label>{sheet === 'rename-note' ? 'Note name' : 'Project name'}<input autoFocus value={newFolder} onChange={event => setNewFolder(event.target.value)} required /></label>{sheet === 'manage-project' ? <label>Project description<textarea aria-label="Project description" value={projectBrief} onChange={event => setProjectBrief(event.target.value)} rows={3} /></label> : null}<div className="work-actions"><button type="submit" disabled={busy || !newFolder.trim()}>{busy ? 'Saving…' : 'Save changes'}</button><button type="button" disabled={busy} onClick={closeSheet}>Cancel</button></div></form>{signIn}{notice ? <p role="alert">{notice}</p> : null}</WorkDialog> : null}
    {sheet === 'manage-folder' && folderEditing ? <WorkDialog title={`Folder: ${folderEditing.name}`} onClose={closeSheet}><form onSubmit={event => { event.preventDefault(); mutateFolder({ name: newFolder }); }}><label>Folder name<input value={newFolder} onChange={event => setNewFolder(event.target.value)} /></label><button disabled={busy || !newFolder.trim()}>Save name</button></form><div className="work-actions">{!folderEditing.archivedAt ? <><button disabled={busy} onClick={() => reorderFolder(-1)}>Move up</button><button disabled={busy} onClick={() => reorderFolder(1)}>Move down</button></> : null}<button disabled={busy} onClick={() => mutateFolder({ archived: !folderEditing.archivedAt })}>{folderEditing.archivedAt ? 'Restore folder' : 'Archive folder'}</button><button disabled={busy} onClick={() => { setSheet(null); scope('folder', folderEditing._id); }}>Open folder</button></div><p>Archived folders are hidden, not deleted.</p>{signIn}{notice ? <p role="alert">{notice}</p> : null}<button onClick={closeSheet}>Close</button></WorkDialog> : null}
    {sheet === 'item' && itemDraft ? <WorkDialog inspector title={itemDraft.item ? `Edit ${KIND_LABEL[itemDraft.item.kind].toLowerCase()}` : 'New to-do'} onClose={closeSheet}>{openedInSheet ? <WorkTaskCard item={openedInSheet} today={today} /> : <WorkItemForm key={itemDraft.intent} item={itemDraft.item} defaults={itemDraft.defaults} today={today} notes={[...notes, ...trash.filter(note => note._id === itemDraft.item?.noteId)]} folders={folders} projects={projectRecords} occupiedPriorities={occupiedPriorities} onSave={saveItem} busy={busy} onClose={closeSheet} />}{signIn}{notice ? <p role="alert">{notice}</p> : null}</WorkDialog> : null}
    {sheet === 'history' && historyItem ? <WorkDialog title="Item history" onClose={closeSheet}><h3>{historyItem.title}</h3><WorkSourceHistory origin={historyItem.workItem?.origin} note={notes.find(record => [record._id, record.clientId].includes(historyItem.workItem?.origin?.noteId))} /><ol>{projectItem(historyItem).history.map(event => <li key={event.operationId}><strong>{event.type === 'plan' ? `Planned ${event.plannedOn || 'without a day'}` : event.type === 'undo' ? 'Undid an action' : event.type === 'complete' ? 'Completed' : 'Reopened'}</strong><p><time>{new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: event.timeZone }).format(new Date(event.actionAt))}</time> · {event.timeZone}{event.pending ? ' · Pending sync' : ` · Recorded ${new Date(event.recordedAt).toLocaleString()}`}</p></li>)}</ol><p>Moving or reopening a note doesn’t change these dates.</p><button onClick={closeSheet}>Close</button></WorkDialog> : null}
    {sheet === 'item-conflict' && itemDraft?.item ? <WorkDialog title="Two versions" onClose={closeSheet}><h3>Your version</h3><ItemVersion record={session.entry(itemDraft.item.clientId)} folders={folders} /><h3>Saved elsewhere</h3><ItemVersion record={session.conflict(itemDraft.item.clientId)} folders={folders} /><p>{session.conflict(itemDraft.item.clientId)?.erasedAt ? 'The server copy was permanently erased. Your unsaved device changes remain here and cannot be saved over it.' : 'Nothing is lost until you choose. Your note’s text isn’t affected.'}</p><button disabled={busy} onClick={() => { session.useServer(itemDraft.item.clientId); setSheet(null); }}>Use the other one</button><button disabled={busy || Boolean(session.conflict(itemDraft.item.clientId)?.erasedAt)} onClick={applyReviewedItem}>{busy ? 'Saving reviewed changes…' : 'Use mine'}</button><button disabled={busy} onClick={closeSheet}>Decide later</button>{notice ? <p role="alert">{notice}</p> : null}</WorkDialog> : null}
    {sheet === 'move' && move ? <WorkDialog title="Move note" onClose={closeSheet}><p>Move this note to {session.folders().find(item => item._id === move.target)?.name || 'Work inbox'}.</p><label className="work-check-label"><input type="checkbox" checked={moveLinked} onChange={event => setMoveLinked(event.target.checked)} />Also move {move.items.length} linked follow-ups</label><p>Linked items keep their planned dates and history.</p><button onClick={() => fileRecords([move.entry, ...(moveLinked ? move.items : [])], move.target)}>Move note</button><button onClick={closeSheet}>Cancel</button></WorkDialog> : null}
    {sheet === 'margin' ? <WorkDialog title={`Day margin · ${displayDay(day)}`} onClose={closeSheet}><p>{currentFolder?.name || 'Work'}</p><WorkMargin disabled={Boolean(currentFolder?.archivedAt && !jot)} jots={jots} jot={jot} session={session} onChoose={setJotChoice} onChange={writeJot} onReview={editItem} /><button onClick={closeSheet}>Done</button></WorkDialog> : null}
    {sheet === 'timezone' ? <WorkDialog title="Written-day timezone" onClose={closeSheet}><p>New notes use this time zone. Older notes keep theirs.</p><form onSubmit={event => { event.preventDefault(); try { new Intl.DateTimeFormat('en', { timeZone: zoneInput }).format(); setPreferences(current => ({ ...current, timeZone: zoneInput })); setSheet(null); } catch (_) { setNotice('Enter a timezone such as America/Chicago or Europe/London.'); } }}><label>Timezone<input value={zoneInput} onChange={event => setZoneInput(event.target.value)} /></label><button>Use timezone</button></form>{notice ? <p role="alert">{notice}</p> : null}<button onClick={closeSheet}>Cancel</button></WorkDialog> : null}
    {sheet === 'recovery' ? <WorkDialog title="Keep your writing" onClose={closeSheet}><p>Your last few words haven’t saved. Stay a moment, or copy them first.</p>{signIn}<button onClick={closeSheet}>Stay</button><button onClick={copy}>Copy writing</button><button onClick={download}>Download a copy</button><button onClick={() => { if (!session.open.discardUnsafe()) { setNotice('Could not clear the Open draft from this device. Keep this page open.'); return; } session.pending().forEach(([id]) => session.discard(id)); setSheet(null); departure.current?.(); }}>Discard and leave</button>{notice ? <p role="status">{notice}</p> : null}</WorkDialog> : null}
    {quick && note ? <WorkDialog title="Work inbox · private" onClose={dismissQuick} onCommit={async () => { if (await session.flush(selected)) dismissQuick(); }}><WorkNoteDate note={note} /><WorkNoteEditor key={selected} note={note} today={today} fresh onChange={update} />{saveMark}{signIn}<button onClick={() => leave(() => setQuick(false))}>Open as page</button><button onClick={dismissQuick}>Close</button></WorkDialog> : null}
  </div></WorkTaskCards.Provider>;
}
