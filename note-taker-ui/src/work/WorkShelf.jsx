import React from 'react';
import WorkIcon from './WorkIcon';
import WorkProjectActions from './WorkProjectActions';
import WorkNoteActions from './WorkNoteActions';
import { matchesQuery, noteTitle } from './workSession';
import { WorkNavigation } from './WorkNavigation';
import { displayDay, writtenDay } from './workPlannerModel';
import { placeOf } from './workProjects';

// Two pages look across everything, then projects, then notes. A note is listed once: in its folder, else
// in its project, else in the Inbox. A folder inside a project is listed under it. Notes and folders drag
// onto any project or folder; a folder dropped on the Inbox goes back to Notes.
export default function WorkShelf({ showNavigation = true, unsorted, projects, dragging, drag, onDropNote, onMoveFolder, notes, folders, place, current, view, query, onQuery, onScope, onOpen, onCapture, onNewFolder, onFolderMenu, timeZone, onTimeZone, loading, error, onRetry, onClose, onCollapse, onTrash, onRename, onProjectMenu, trashedCount = 0 }) {
  const [over, setOver] = React.useState(null);
  const [moving, setMoving] = React.useState(null);
  const [expanded, setExpanded] = React.useState({});
  const [sections, setSections] = React.useState({});
  const railId = React.useId();
  const arriving = dragging && notes.find(note => note.clientId === dragging);
  const written = note => `${writtenDay(note)} ${note.capturedAt || note.createdAt || ''}`;
  const newest = list => list.sort((a, b) => written(b).localeCompare(written(a)));
  const leaf = note => <div className="work-shelf-note-row"><button className="work-shelf-note" {...drag(note)} aria-current={current(note) ? 'page' : undefined} onClick={() => onOpen(note.clientId)}><span>{noteTitle(note)}</span><time className="work-sr-only">{displayDay(writtenDay(note), { day: 'numeric', month: 'short' })}</time></button>{onTrash ? <WorkNoteActions note={note} onRename={onRename} onOpen={onOpen} onTrash={onTrash} /> : null}</div>;
  const inbox = newest(notes.filter(note => !placeOf(note)));
  const placeRow = (id, name, contents, onName, menu, kind = 'folder', nested = [], record = null) => {
    const key = `${kind}:${id}`, childrenId = `${railId}-${key}`;
    const active = kind === 'project' ? view === 'project' && place === id : place === id;
    const open = Boolean(query || over === key || (expanded[key] ?? (active || contents.some(current) || nested.some(child => child.reveal))));
    return <div className="work-place" key={key}>
      <div className="work-place-row" aria-current={active && !notes.some(current) ? 'page' : undefined} data-drop={over === key ? true : undefined} onDragOver={event => { if (!dragging && !moving) return; event.preventDefault(); setOver(key); }} onDragLeave={() => setOver(null)} onDrop={event => { event.preventDefault(); setOver(null); if (moving) { setMoving(null); onMoveFolder(moving, id); } else onDropNote(event.dataTransfer.getData('text/plain') || dragging, id); }}>
        <button className="work-place-toggle" aria-label={`${open ? 'Collapse' : 'Expand'} ${name}`} aria-expanded={open} aria-controls={childrenId} onClick={() => setExpanded(previous => ({ ...previous, [key]: !open }))}><WorkIcon name="right" /></button>
        <button className="work-place-name" {...(kind === 'folder' && record ? { draggable: true, onDragStart: event => { event.dataTransfer.setData('text/plain', record._id); event.dataTransfer.effectAllowed = 'move'; setMoving(record); }, onDragEnd: () => setMoving(null) } : {})} onClick={() => { setExpanded(previous => ({ ...previous, [key]: true })); onName(); }}><span>{name}</span></button>
        {!id && contents.length ? <small aria-label={`${contents.length} unfiled`}>{contents.length}</small> : null}{menu}
      </div>
      <div id={childrenId} className="work-place-children" hidden={!open}>
        <ul aria-label={`Notes in ${name}`} className="work-place-notes">
          {arriving && over === key ? <li className="work-shelf-note is-arriving"><span>{noteTitle(arriving)}</span></li> : null}
          {contents.filter(note => matchesQuery(note, query)).map(note => <li key={note.clientId}>{leaf(note)}</li>)}
        </ul>
        {nested.length ? <ul className="work-place-branches" aria-label={`Places in ${name}`}>{nested.map(child => <li key={child.id}>{child.element}</li>)}</ul> : null}
      </div>
    </div>;
  };
  const visibleProjects = projects.filter(item => !item.archivedAt), all = [...visibleProjects, ...folders.filter(item => !item.archivedAt)];
  const parent = record => record.parentFolderId?._id || record.parentFolderId || '', seen = new Set();
  const branch = record => {
    if (seen.has(record._id)) return null;
    seen.add(record._id);
    const kind = visibleProjects.includes(record) ? 'project' : 'folder';
    const nested = all.filter(child => parent(child) === record._id).map(branch).filter(Boolean);
    const contents = newest(notes.filter(note => placeOf(note) === record._id));
    return { id: record._id, reveal: place === record._id || contents.some(current) || nested.some(child => child.reveal), element: placeRow(record._id, record.name, contents, () => onScope(kind, record._id), kind === 'folder' ? <button className="work-place-menu" aria-label={`Manage folder ${record.name}`} onClick={() => onFolderMenu(record)}><WorkIcon name="more" /></button> : <WorkProjectActions record={record} onOpen={id => onScope('project', id)} onAction={onProjectMenu} />, kind, nested, record) };
  };
  const tree = records => records.filter(record => !all.some(candidate => candidate._id === parent(record))).map(branch).filter(Boolean).map(root => root.element);
  const projectTree = tree(visibleProjects), folderTree = tree(folders.filter(item => !item.archivedAt));
  // Orphaned and cyclic legacy records remain reachable instead of disappearing.
  const strays = all.map(branch).filter(Boolean).map(root => root.element);
  const archived = folders.filter(item => item.archivedAt);
  const activeProjects = visibleProjects.filter(item => !item.pausedAt).length;
  const section = (key, title, onOpenSection, count, children, label) => {
    const open = Boolean(query || (sections[key] ?? true)), id = `${railId}-section-${key}`;
    return <nav aria-label={label} className="work-shelf-section"><div className="work-section-heading"><button onClick={() => { setSections(previous => ({ ...previous, [key]: true })); onOpenSection(); }} aria-current={view === key && !notes.some(current) ? 'page' : undefined}><span>{title}</span>{count ? <small>{count}</small> : null}</button><button className="work-place-toggle" aria-label={`${open ? 'Collapse' : 'Expand'} ${title.toLowerCase()}`} aria-expanded={open} aria-controls={id} onClick={() => setSections(previous => ({ ...previous, [key]: !open }))}><WorkIcon name="right" /></button></div><div id={id} hidden={!open}>{children}</div></nav>;
  };
  return <aside className="work-shelf" aria-label="Work notes"><button className="work-mobile-close" onClick={onClose}>Back to writing</button>
    <div className="work-shelf-search-row"><label className="work-shelf-search"><WorkIcon name="search" /><input type="search" aria-label="Search Work notes" placeholder="Search" value={query} onChange={event => onQuery(event.target.value)} /></label><button aria-label="New note" onClick={onCapture}><WorkIcon name="plus" /></button></div>
    {showNavigation ? <WorkNavigation view={notes.some(current) ? '' : view} onScope={onScope} unsorted={unsorted} /> : null}
    {section('projects', 'Projects', () => onScope('projects'), activeProjects, projectTree, 'Projects')}
    {section('notes', 'Notes', () => onScope('notes'), null, <>{placeRow('', 'Inbox', inbox, () => onScope('inbox', ''))}{folderTree}{strays}<button className="work-add-folder" onClick={onNewFolder}><WorkIcon name="plus" /><span>New folder</span></button></>, 'Work folders')}
    {loading ? <p role="status">Opening Work notes…</p> : error ? <div role="alert"><p>{error}</p><button onClick={onRetry}>Retry</button></div> : null}
    <div className="work-shelf-foot">{trashedCount ? <button onClick={() => onScope('trash')}>Deleted ({trashedCount})</button> : null}{archived.length ? <button onClick={() => onScope('archive')}>Archive</button> : null}<button onClick={onTimeZone} aria-label={`Day timezone: ${timeZone}`}>{timeZone.split('/').pop().replace(/_/g, ' ')} time</button><button aria-label="Collapse Work navigation" onClick={onCollapse}><WorkIcon name="previous" /></button></div>
  </aside>;
}
