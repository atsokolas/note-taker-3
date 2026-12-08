import React, { useRef, useState } from 'react';
import { useEditor } from '@tiptap/react';
import Placeholder from '@tiptap/extension-placeholder';
import EditorDraftShell from '../components/think/editor/EditorDraftShell';
import { notebookWritingExtensions } from '../components/think/editor/notebookWriting';
import { handleEditorStructureShortcut } from '../components/think/editor/editorShortcuts';
import useSlashCommands from '../components/think/editor/useSlashCommands';
import { boardOf } from './workProjects';
import { dayInZone, displayDay } from './workPlannerModel';
import '../styles/think-writing.css';

// The board you leave up overnight: one open page, written with the same editor as every note, so bold,
// highlight, lists and headings work the same. It is kept on this computer for now, a page per project and
// one of your own. A project's page starts from the lines already on its board.
const boardKey = (account, place) => `noeis:work-board:${account}:${place}`;
const remembered = key => { try { return JSON.parse(localStorage.getItem(key) || '{}'); } catch (_) { return {}; } };
const escape = text => text.replace(/[&<>"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[character]));

export const pageOf = (text = '') => boardOf(text).map(column => [
  column.name ? `<h2>${escape(column.name)}</h2>` : '',
  column.lines.length ? `<ul>${column.lines.map(line => `<li><p>${escape(line.text)}</p></li>`).join('')}</ul>` : ''
].join('')).join('') || '<p></p>';

export default function WorkWall({ account, place, name, lines = '', onMakeOpen }) {
  const key = boardKey(account, place), today = dayInZone(new Date());
  const [left] = useState(() => remembered(key).left || '');
  const surface = useRef(null), slashKey = useRef(null);
  const editor = useEditor({
    extensions: [...notebookWritingExtensions().filter(extension => extension.name !== 'placeholder'), Placeholder.configure({ placeholder: 'Write anything. Leave it up for the morning.' })],
    content: remembered(key).page || pageOf(lines),
    editorProps: {
      attributes: { class: 'think-notebook-editor-body', role: 'textbox', 'aria-multiline': 'true', 'aria-label': `${name} board` },
      handleKeyDown: (view, event) => slashKey.current?.(view, event) || handleEditorStructureShortcut({ editor, event }) || false
    },
    onUpdate: ({ editor: current }) => {
      try { localStorage.setItem(key, JSON.stringify({ page: current.getHTML(), left: new Date().toISOString() })); } catch (_) { /* Only this computer keeps it. */ }
    }
  });
  const slash = useSlashCommands({ editor, containerRef: surface });
  slashKey.current = slash.onKeyDown;
  const makeOpen = () => {
    const { from, to } = editor.state.selection, text = editor.state.doc.textBetween(from, to, ' ').trim();
    if (text) onMakeOpen(text);
  };
  const since = left.slice(0, 10) < today && left;

  return <section className="work-wall" aria-label={`${name} board page`}>
    {since ? <p className="work-wall-head">Left for you {displayDay(since.slice(0, 10), { weekday: 'long' })} at {new Date(since).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</p> : null}
    <div className="work-wall-page" ref={surface} onMouseDown={event => { if (event.target === event.currentTarget) { event.preventDefault(); editor?.commands.focus('end'); } }}>
      <EditorDraftShell editor={editor} surfaceRef={surface} contextualToolbar slashCommands={slash} magnetCaretToolbar={false} hideBlockControls onMakeOpen={makeOpen} />
    </div>
  </section>;
}
