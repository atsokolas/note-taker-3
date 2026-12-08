import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import { Extension, Mark, markInputRule, markPasteRule } from '@tiptap/core';
import { BlockIdExtension } from './writingParts';
import { UniqueBlockIds } from '../notebook/uniqueBlockIds';
import { PencilLines } from './pencilLines';

const ListIndentExtension = Extension.create({
  name: 'listIndent',
  addKeyboardShortcuts() {
    return {
      Tab: () => {
        if (this.editor.isActive('bulletList') || this.editor.isActive('orderedList')) {
          return this.editor.commands.sinkListItem('listItem');
        }
        return false;
      },
      'Shift-Tab': () => {
        if (this.editor.isActive('bulletList') || this.editor.isActive('orderedList')) {
          return this.editor.commands.liftListItem('listItem');
        }
        return false;
      }
    };
  }
});


// A highlighter pass over words that matter: ==like this==, or ⌘⇧H on a selection.
const HIGHLIGHT = /(?:^|\s)(==(?!\s)([^=]+)(?<!\s)==)$/, HIGHLIGHTS = /(?:^|\s)(==(?!\s)([^=]+)(?<!\s)==)/g;
export const Highlight = Mark.create({
  name: 'highlight',
  parseHTML: () => [{ tag: 'mark' }],
  renderHTML: ({ HTMLAttributes }) => ['mark', HTMLAttributes, 0],
  addCommands() { return { toggleHighlight: () => ({ commands }) => commands.toggleMark(this.name) }; },
  addKeyboardShortcuts() { return { 'Mod-Shift-h': () => this.editor.commands.toggleHighlight() }; },
  addInputRules() { return [markInputRule({ find: HIGHLIGHT, type: this.type })]; },
  addPasteRules() { return [markPasteRule({ find: HIGHLIGHTS, type: this.type })]; }
});

export const notebookWritingExtensions = () => [
  StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
  Placeholder.configure({ placeholder: 'Start writing…', showOnlyWhenEditable: false }),
  Highlight, ListIndentExtension, BlockIdExtension, UniqueBlockIds, PencilLines
];
