import React, { useEffect, useRef } from 'react';
import { useEditor } from '@tiptap/react';
import Placeholder from '@tiptap/extension-placeholder';
import EditorDraftShell from '../components/think/editor/EditorDraftShell';
import { notebookWritingExtensions } from '../components/think/editor/notebookWriting';
import { handleEditorStructureShortcut } from '../components/think/editor/editorShortcuts';
import useSlashCommands from '../components/think/editor/useSlashCommands';
import { boardOf } from './workProjects';
import { dayInZone, displayDay } from './workPlannerModel';
import { boardIntent } from './workSession';
import '../styles/think-writing.css';

// The board you leave up overnight: one open page, written with the same editor as every note, so bold,
// highlight, lists and headings work the same. It is a Work record like a note, a page per project and one
// of your own, so it saves, waits offline and follows you to every device the way a note does.
// A project's page starts from the lines already on its board.
const escape = text => text.replace(/[&<>"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[character]));
// Boards were once kept only in the browser they were written in; whatever one still holds joins the saved board.
const legacyKey = (account, place) => `noeis:work-board:${account}:${place}`;
const legacyPage = key => { try { return JSON.parse(localStorage.getItem(key) || '{}').page || ''; } catch (_) { return ''; } };
const joined = (saved, other) => !saved ? other : !other || saved.includes(other) ? saved : `${saved}<hr>${other}`;

export const pageOf = (text = '') => boardOf(text).map(column => [
  column.name ? `<h2>${escape(column.name)}</h2>` : '',
  column.lines.length ? `<ul>${column.lines.map(line => `<li><p>${escape(line.text)}</p></li>`).join('')}</ul>` : ''
].join('')).join('') || '<p></p>';

export default function WorkWall({ session, place, project = null, name, lines = '', onMakeOpen }) {
  const board = session.board(place), legacy = legacyKey(session.account, place);
  const surface = useRef(null), slashKey = useRef(null), timer = useRef(0);
  const write = page => {
    const intent = boardIntent(place);
    if (!session.board(place)) session.capture({ workItem: { kind: 'board' }, project, title: `${name} board`, content: '' }, { id: intent, intent });
    const id = session.board(place).clientId;
    session.edit(id, { content: page });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => session.flush(id).then(saved => { if (saved) localStorage.removeItem(legacy); }), 850);
  };
  const editor = useEditor({
    extensions: [...notebookWritingExtensions().filter(extension => extension.name !== 'placeholder'), Placeholder.configure({ placeholder: 'Write anything. Leave it up for the morning.' })],
    content: joined(board?.content, legacyPage(legacy)) || pageOf(lines),
    editorProps: {
      attributes: { class: 'think-notebook-editor-body', role: 'textbox', 'aria-multiline': 'true', 'aria-label': `${name} board` },
      handleKeyDown: (view, event) => slashKey.current?.(view, event) || handleEditorStructureShortcut({ editor, event }) || false
    },
    onUpdate: ({ editor: current }) => write(current.getHTML())
  });

  // Once Work has loaded, a page this browser kept on its own goes up to the saved board.
  const loaded = !session.loading();
  useEffect(() => {
    const kept = legacyPage(legacy);
    if (!editor || !loaded || !kept) return;
    const page = joined(session.board(place)?.content, kept);
    editor.commands.setContent(page, false); write(page);
  }, [editor, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // Written on another device: the newer board replaces this one unless you are writing on it here.
  const shown = board?.content, clientId = board?.clientId;
  useEffect(() => {
    if (!editor || shown == null || editor.isFocused || session.pending().some(([id]) => id === clientId) || editor.getHTML() === shown) return;
    editor.commands.setContent(shown, false);
  }, [editor, shown]); // eslint-disable-line react-hooks/exhaustive-deps

  // Both devices wrote before either saw the other: keep both, the other device's first.
  const clash = clientId && session.conflict(clientId);
  useEffect(() => {
    if (!editor || !clash) return;
    const page = joined(clash.content, editor.getHTML());
    session.useServer(clientId); editor.commands.setContent(page, false); write(page);
  }, [editor, clash]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { window.clearTimeout(timer.current); if (session.board(place)) session.flush(session.board(place).clientId); }, [session, place]);

  const slash = useSlashCommands({ editor, containerRef: surface });
  slashKey.current = slash.onKeyDown;
  const makeOpen = () => {
    const { from, to } = editor.state.selection, text = editor.state.doc.textBetween(from, to, ' ').trim();
    if (text) onMakeOpen(text);
  };
  const left = board?.updatedAt || '';
  const since = left && dayInZone(new Date(left)) < dayInZone(new Date()) && left;

  return <section className="work-wall" aria-label={`${name} board page`}>
    {since ? <p className="work-wall-head">Left for you {displayDay(dayInZone(new Date(since)), { weekday: 'long' })} at {new Date(since).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</p> : null}
    <div className="work-wall-page" ref={surface} onMouseDown={event => { if (event.target === event.currentTarget) { event.preventDefault(); editor?.commands.focus('end'); } }}>
      <EditorDraftShell editor={editor} surfaceRef={surface} contextualToolbar slashCommands={slash} magnetCaretToolbar={false} hideBlockControls onMakeOpen={makeOpen} />
    </div>
  </section>;
}
