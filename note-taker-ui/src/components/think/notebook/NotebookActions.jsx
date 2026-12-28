import React from 'react';
import HandOff from '../../handoff/HandOff';
import HangInMuseum from '../../museum/HangInMuseum';
import { isMongoObjectId } from '../../../utils/notebookBlocks';

const icons = {
  wording: 'M4 16l-1 5 5-1L21 7l-5-5z M13 5l5 5',
  structure: 'M3 4h18v5H3z M3 13h7v7H3z M14 13h7v7h-7z',
  history: 'M3 11a9 9 0 1 1 3 8 M3 5v6h6 M12 7v5l4 2',
  wiki: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  export: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  recovery: 'M4 4h16v4H4z M6 8v12h12V8 M10 12h4',
  museum: 'M3 4h18v16H3z M3 17l6-6 4 4 3-3 5 5 M15 8h1',
  forum: 'M3 4h18v13H9l-5 4v-4H3z M8 9h8 M8 12h5',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7'
};

const Icon = ({ name }) => (
  <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={icons[name]} />
  </svg>
);

const Group = ({ label, children, className = '' }) => (
  <div role="group" aria-label={label} className={`notebook-actions__group ${className}`}>
    <span aria-hidden="true">{label}</span>
    {children}
  </div>
);

const NotebookActions = ({
  entry, onWording, onStructure, onHistory, settlement, onSettle, onExport, onDownload,
  onDelete, readExcerpt, children
}) => (
  <>
    <div className="notebook-actions__pair">
      <Group label="Writing">
        <button type="button" onMouseDown={event => event.preventDefault()} onClick={onWording}><Icon name="wording" />Try wording</button>
        <button type="button" onClick={onStructure}><Icon name="structure" />Structure</button>
        <button type="button" onClick={onHistory}><Icon name="history" />History</button>
      </Group>
      <Group label="Save elsewhere">
        <button type="button" onClick={onSettle} disabled={settlement.settling}><Icon name="wiki" />{settlement.action}</button>
        <button type="button" onClick={onExport} title="Save and export as Markdown"><Icon name="export" />Export draft</button>
        <button type="button" onClick={onDownload} title="Private recovery file, including your workbench"><Icon name="recovery" />Download a copy</button>
      </Group>
    </div>
    {children && <Group label="Beside the draft" className="notebook-actions__context">{children}</Group>}
    <HandOff key={entry._id} context={{ kind: 'note', id: entry._id, title: entry.title || 'Untitled' }} readExcerpt={readExcerpt} />
    {isMongoObjectId(entry._id) && (
      <Group label="Public sharing" className="notebook-actions__sharing">
        <HangInMuseum kind="note" id={entry._id} className="notebook-actions__museum" icon={<Icon name="museum" />} />
        <a href={`/forum/share/note/${entry._id}`}><Icon name="forum" />Share to Forum</a>
      </Group>
    )}
    {onDelete && (
      <div className="notebook-actions__trash">
        <button type="button" onClick={() => onDelete()}><Icon name="trash" />Move to Trash</button>
      </div>
    )}
  </>
);

export default NotebookActions;
