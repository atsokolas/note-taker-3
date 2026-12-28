import React, { useEffect, useRef } from 'react';
import { NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { Extension, Node, mergeAttributes } from '@tiptap/core';
import HighlightBlock from '../../blocks/HighlightBlock';
import SaveMark from '../../SaveMark';
import { buildCanonicalHighlightPath } from '../../../utils/sourceRoutes';

// The pieces every Think entry is written with — a note, a concept, a
// question. One editor shell; these are its shared parts.

export const BlockIdExtension = Extension.create({
  name: 'blockId',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading', 'blockquote', 'listItem', 'codeBlock'],
        attributes: {
          blockId: {
            default: null,
            parseHTML: element => element.getAttribute('data-block-id'),
            renderHTML: attributes => (
              attributes.blockId ? { 'data-block-id': attributes.blockId } : {}
            )
          },
          highlightId: {
            default: null,
            parseHTML: element => element.getAttribute('data-highlight-id'),
            renderHTML: attributes => (
              attributes.highlightId ? { 'data-highlight-id': attributes.highlightId } : {}
            )
          }
        }
      },
      {
        types: ['blockquote'],
        attributes: {
          sourcePath: {
            default: null,
            parseHTML: element => element.getAttribute('data-source-path'),
            renderHTML: attributes => (
              attributes.sourcePath ? { 'data-source-path': attributes.sourcePath } : {}
            )
          },
          articleId: {
            default: null,
            parseHTML: element => element.getAttribute('data-article-id'),
            renderHTML: attributes => (
              attributes.articleId ? { 'data-article-id': attributes.articleId } : {}
            )
          },
          articleTitle: {
            default: '',
            parseHTML: element => element.getAttribute('data-article-title') || '',
            renderHTML: attributes => (
              attributes.articleTitle ? { 'data-article-title': attributes.articleTitle } : {}
            )
          }
        }
      }
    ];
  }
});

export const HighlightRefNode = Node.create({
  name: 'highlightRef',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      highlightId: {
        default: null,
        parseHTML: element => element.getAttribute('data-highlight-id'),
        renderHTML: attributes => (
          attributes.highlightId ? { 'data-highlight-id': attributes.highlightId } : {}
        )
      },
      highlightText: {
        default: '',
        parseHTML: element => element.getAttribute('data-highlight-text') || '',
        renderHTML: attributes => (
          attributes.highlightText ? { 'data-highlight-text': attributes.highlightText } : {}
        )
      },
      articleTitle: {
        default: '',
        parseHTML: element => element.getAttribute('data-article-title') || '',
        renderHTML: attributes => (
          attributes.articleTitle ? { 'data-article-title': attributes.articleTitle } : {}
        )
      },
      articleId: {
        default: '',
        parseHTML: element => element.getAttribute('data-article-id') || '',
        renderHTML: attributes => (
          attributes.articleId ? { 'data-article-id': attributes.articleId } : {}
        )
      },
      tags: {
        default: '',
        parseHTML: element => element.getAttribute('data-highlight-tags') || '',
        renderHTML: attributes => (
          attributes.tags ? { 'data-highlight-tags': attributes.tags } : {}
        )
      },
      sourcePath: {
        default: '',
        parseHTML: element => element.getAttribute('data-source-path') || '',
        renderHTML: attributes => (
          attributes.sourcePath ? { 'data-source-path': attributes.sourcePath } : {}
        )
      },
      blockId: {
        default: null,
        parseHTML: element => element.getAttribute('data-block-id'),
        renderHTML: attributes => (
          attributes.blockId ? { 'data-block-id': attributes.blockId } : {}
        )
      }
    };
  },
  parseHTML() {
    return [
      { tag: 'blockquote[data-highlight-id]' }
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return ['blockquote', mergeAttributes(HTMLAttributes)];
  },
  addNodeView() {
    return ReactNodeViewRenderer(({ node, extension }) => {
      const saved = extension.options.getHighlightById(node.attrs.highlightId);
      const highlight = {
        ...saved,
        id: node.attrs.highlightId,
        text: saved?.text || node.attrs.highlightText || 'Highlight',
        tags: saved?.tags || (node.attrs.tags ? node.attrs.tags.split(',').filter(Boolean) : []),
        articleTitle: node.attrs.articleTitle || saved?.articleTitle || '',
        articleId: node.attrs.articleId || saved?.articleId || ''
      };
      return (
        <NodeViewWrapper
          className="highlight-ref-node notebook-source-quote"
          contentEditable={false}
          aria-label={highlight.articleTitle ? `Source quotation from ${highlight.articleTitle}` : 'Source quotation'}
        >
          <HighlightBlock highlight={highlight} compact />
        </NodeViewWrapper>
      );
    });
  }
});

const passageNode = (highlight = {}) => ({
  type: 'highlightRef',
  attrs: {
    highlightId: highlight._id,
    highlightText: highlight.text || '',
    articleTitle: highlight.articleTitle || '',
    articleId: highlight.articleId || '',
    sourcePath: highlight.articleId ? buildCanonicalHighlightPath({ articleId: highlight.articleId, highlightId: highlight._id }) : '',
    tags: (highlight.tags || []).join(',')
  }
});

/* The passage, then an empty line: writing carries on under it rather than over it. */
export const passageContent = (highlight = {}, attrs = {}) => {
  const node = passageNode(highlight);
  return [{ ...node, attrs: { ...node.attrs, ...attrs } }, { type: 'paragraph' }];
};

const dismiss = (menu) => {
  menu.open = false;
  menu.querySelector('summary').focus({ preventScroll: true });
};

const navigateActions = (event) => {
  const menu = event.currentTarget;
  const { key, target } = event;
  if (event.defaultPrevented || event.isComposing || !menu.contains(target)) return;
  if (key === 'Escape' && menu.open) {
    event.preventDefault();
    event.stopPropagation();
    dismiss(menu);
    return;
  }
  // The handoff form owns its input, select and cancellation keys.
  if (target.closest('form') || menu.querySelector('.handoff-form')) return;
  const trigger = target.closest('summary');
  const opening = trigger && !menu.open && (key === 'Enter' || key === ' ');
  if (!opening && !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return;
  if (trigger && ['Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(key)) return;
  const actions = [...menu.querySelectorAll('button:enabled, a[href]')];
  if (!actions.length) return;
  const index = actions.indexOf(target);
  let next = actions[0];
  if (key === 'End') next = actions.at(-1);
  if (key === 'ArrowDown') next = actions[index + 1] || actions[0];
  if (key === 'ArrowUp') next = actions[index - 1] || actions.at(-1);
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const group = target.closest('[role="group"]');
    if (!group) return;
    const step = key === 'ArrowLeft' ? -1 : 1;
    if (group.parentElement.classList.contains('notebook-actions__pair')) {
      const row = [...group.querySelectorAll('button')].indexOf(target);
      const column = step < 0 ? group.previousElementSibling : group.nextElementSibling;
      next = column?.querySelectorAll('button')[row];
    } else {
      next = actions[index + step];
      if (!group.contains(next)) return;
    }
    if (!next || next.disabled) return;
  }
  event.preventDefault();
  menu.open = true;
  next.focus();
};

export const EntryBar = ({ kind = 'note', saveState = 'idle', savedAt = null, onSave, triggerRef, shortcut, children }) => {
  const menu = useRef(null);
  useEffect(() => {
    const closeOutside = event => {
      if (menu.current?.open && !menu.current.contains(event.target)) dismiss(menu.current);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, []);
  return (
    <div className="think-notebook-utility" aria-label="Note utilities">
      <span className="think-notebook-utility__kind">{kind}</span>
      <SaveMark pending={['saving', 'dirty'].includes(saveState)} trouble={saveState === 'error' ? 'Not saved' : ''} savedAt={savedAt} onSave={onSave} />
      <div className="think-notebook-utility__actions">
        {shortcut}
        {children && (
          <details ref={menu} className="think-notebook-utility__more" onKeyDown={navigateActions}
            onBlur={event => {
              if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
            }}
          >
            <summary ref={triggerRef} aria-label="More" onClick={event => event.currentTarget.focus({ preventScroll: true })} />
            <div
              onMouseDown={event => {
                // WebKit can focus the surrounding scroller and close the menu before click.
                if (event.button === 0 && event.target.closest('button, a')) event.preventDefault();
              }}
              onClick={event => {
                const action = event.target.closest('button, a');
                if (action && event.currentTarget.contains(action) && !action.closest('form, .handoff-open')) dismiss(menu.current);
              }}
            >
              {children}
            </div>
          </details>
        )}
      </div>
    </div>
  );
};
