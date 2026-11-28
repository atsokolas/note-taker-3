import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { resolveSavedMark } from '../../../utils/notebookSavedTrialMarks';
import { buildCanonicalHighlightPath, resolveSavedSourcePath } from '../../../utils/sourceRoutes';

const key = new PluginKey('notebookWorkbenchDecorations');
let activateSavedTrialMark = null;

export const setSavedTrialMarkHandler = (handler) => {
  activateSavedTrialMark = typeof handler === 'function' ? handler : null;
};

const activateFromEvent = (event) => {
  const control = event?.target?.closest?.('[data-saved-trial-id]');
  if (!control) return false;
  const trialId = String(control.getAttribute('data-saved-trial-id') || '');
  if (!trialId || !activateSavedTrialMark) return false;
  event.preventDefault();
  activateSavedTrialMark(trialId);
  return true;
};

const findBlock = (doc, blockId) => {
  const wanted = String(blockId || '');
  if (!wanted) return null;
  let match = null;
  doc.descendants((node, pos) => {
    if (match) return false;
    if (String(node?.attrs?.blockId || '') !== wanted) return undefined;
    match = { node, pos };
    return false;
  });
  return match;
};

// The occurrence nearest `near`, so a repeated word is the one that was meant.
const nearest = (text, passage, near = 0) => {
  let best = -1;
  for (let at = text.indexOf(passage); at >= 0; at = text.indexOf(passage, at + 1)) {
    if (best < 0 || Math.abs(at - near) < Math.abs(best - near)) best = at;
  }
  return best;
};

/* A passage of the note by its words: in its own block when that block still
   carries them, else anywhere. Edits around it never lose it. */
export const locatePassage = (doc, { blockId = '', sentence = '', near = 0 } = {}) => {
  if (!sentence) return null;
  let found = null;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (!node.isTextblock) return undefined;
    const at = blockId && String(node.attrs?.blockId || '') !== blockId ? -1 : nearest(node.textContent, sentence, near);
    if (at >= 0) found = { from: pos + 1 + at, to: pos + 1 + at + sentence.length };
    return false;
  });
  return found || (blockId ? locatePassage(doc, { sentence }) : null);
};

const identity = (mark) => ({
  trialKey: String(mark?.trialKey || ''),
  trialId: String(mark?.trialId || ''),
  blockId: String(mark?.blockId || ''),
  baseText: String(mark?.baseText || ''),
  rangeStart: Number.isInteger(mark?.rangeStart) ? mark.rangeStart : 0,
  rangeEnd: Number.isInteger(mark?.rangeEnd) ? mark.rangeEnd : null
});

const decorations = (doc, state = {}) => {
  const rows = [];
  doc.forEach((node, offset) => {
    if (node.type.name !== 'blockquote') return;
    const { articleId, highlightId, blockId, articleTitle } = node.attrs;
    const href = articleId && highlightId
      ? buildCanonicalHighlightPath({ articleId, highlightId })
      : resolveSavedSourcePath(node.attrs);
    if (!href) return;
    rows.push(Decoration.widget(offset + node.nodeSize, () => {
      const link = document.createElement('a');
      link.href = href;
      link.className = 'notebook-passage-citation';
      link.textContent = highlightId ? 'Open exact passage' : 'Open cited passage';
      if (articleTitle) link.title = articleTitle;
      return link;
    }, { key: `citation-${blockId}-${href}`, side: -1 }));
  });
  const held = findBlock(doc, state.targetBlockId);
  if (held) {
    const start = Number(state.targetRange?.rangeStart);
    const end = Number(state.targetRange?.rangeEnd);
    const scoped = Number.isInteger(start) && Number.isInteger(end) && end > start && end <= String(held.node.textContent || '').length;
    if (scoped) {
      rows.push(Decoration.inline(held.pos + 1 + start, held.pos + 1 + end, { class: 'notebook-held-range' }));
    } else if (!state.targetRange) {
      rows.push(Decoration.node(held.pos, held.pos + held.node.nodeSize, { class: 'notebook-held-target' }));
    }
  }
  const preview = state.preview?.blockId && state.preview?.text ? findBlock(doc, state.preview.blockId) : null;
  if (preview) {
    rows.push(Decoration.node(preview.pos, preview.pos + preview.node.nodeSize, { class: 'notebook-trial-original' }));
    rows.push(Decoration.widget(preview.pos, () => {
      const passage = document.createElement('div');
      passage.className = 'notebook-trial-preview-prose';
      if (Number.isInteger(state.preview.rangeStart) && Number.isInteger(state.preview.rangeEnd)) {
        passage.append(document.createTextNode(state.preview.text.slice(0, state.preview.rangeStart)));
        const wording = document.createElement('span');
        wording.className = 'notebook-trial-preview-wording';
        wording.textContent = state.preview.text.slice(state.preview.rangeStart, state.preview.rangeEnd);
        passage.append(wording, document.createTextNode(state.preview.text.slice(state.preview.rangeEnd)));
        passage.classList.add('is-scoped');
      } else passage.textContent = state.preview.text;
      passage.contentEditable = 'false';
      passage.setAttribute('aria-label', `Trial preview: ${state.preview.text}`);
      return passage;
    }, { key: `trial-${state.preview.blockId}-${state.preview.text}`, side: -1 }));
  }
  (state.savedMarks || []).forEach((mark) => {
    const saved = identity(mark);
    const located = resolveSavedMark(doc, saved);
    if (!located) return;
    rows.push(Decoration.inline(located.from, located.to, { class: 'notebook-saved-alternatives__range' }));
    rows.push(Decoration.widget(located.to, () => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'notebook-saved-alternatives__mark';
      button.dataset.savedTrialId = saved.trialId;
      button.dataset.savedTrialKey = saved.trialKey;
      button.setAttribute('aria-label', 'Saved wording options');
      return button;
    }, { key: `saved-mark-${saved.trialKey}`, side: 1 }));
  });
  (state.dimmed || []).forEach((passage) => {
    const located = locatePassage(doc, { blockId: passage.blockId, sentence: passage.text, near: passage.offset });
    if (located) rows.push(Decoration.inline(located.from, located.to, { class: 'notebook-dimmed' }));
  });
  const target = state.returnTarget;
  const returned = target ? findBlock(doc, target.blockId) : null;
  if (target?.baseText && returned?.node.isTextblock && returned.node.textContent === target.baseText
    && returned.node.content.size === target.baseText.length) {
    const words = [...target.baseText.matchAll(/\S+/gu)];
    const word = words.find(part => part.index + part[0].length >= target.offset) || words.at(-1);
    if (word) {
      const from = returned.pos + 1 + word.index;
      rows.push(Decoration.inline(from, from + word[0].length, { class: 'notebook-return-mark' }));
    }
  }
  const opposite = locatePassage(doc, state.opposite || {});
  if (opposite) rows.push(Decoration.inline(opposite.from, opposite.to, { class: 'notebook-opposite-sentence' }));
  return DecorationSet.create(doc, rows);
};

export const NotebookWorkbenchDecorations = Extension.create({
  name: 'notebookWorkbenchDecorations',
  addProseMirrorPlugins() {
    return [new Plugin({
      key,
      state: {
        init: () => ({ targetBlockId: '', targetRange: null, preview: null, savedMarks: [], dimmed: [], returnTarget: null, opposite: null }),
        apply: (tr, previous) => tr.getMeta(key) || previous
      },
      props: {
        decorations: (state) => decorations(state.doc, key.getState(state)),
        handleClick: (_view, _pos, event) => activateFromEvent(event),
        handleKeyDown: (_view, event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return false;
          if (!event.target?.closest?.('[data-saved-trial-id]')) return false;
          return activateFromEvent(event);
        }
      }
    })];
  }
});

export const setNotebookWorkbenchDecorations = (editor, state = {}) => {
  if (!editor?.state?.tr || !editor?.view?.dispatch) return false;
  const rangeStart = Number(state.targetRange?.rangeStart);
  const rangeEnd = Number(state.targetRange?.rangeEnd);
  editor.view.dispatch(editor.state.tr.setMeta(key, {
    targetBlockId: String(state.targetBlockId || ''),
    targetRange: Number.isInteger(rangeStart) && Number.isInteger(rangeEnd)
      ? { rangeStart, rangeEnd }
      : null,
    preview: state.preview?.blockId && state.preview?.text ? {
      blockId: String(state.preview.blockId),
      text: String(state.preview.text),
      rangeStart: state.preview.rangeStart,
      rangeEnd: state.preview.rangeEnd
    } : null,
    savedMarks: Array.isArray(state.savedMarks) ? state.savedMarks.map(identity) : [],
    dimmed: Array.isArray(state.dimmed) ? state.dimmed : [],
    returnTarget: state.returnTarget || null,
    opposite: state.opposite?.sentence
      ? { blockId: String(state.opposite.blockId || ''), sentence: String(state.opposite.sentence) }
      : null
  }));
  return true;
};
