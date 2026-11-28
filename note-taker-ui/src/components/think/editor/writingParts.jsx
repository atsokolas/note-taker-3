import React, { useEffect, useRef } from 'react';
import { NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { Extension, Node, mergeAttributes } from '@tiptap/core';
import HighlightBlock from '../../blocks/HighlightBlock';
import { Button } from '../../ui';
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

const timeOf = (value) => {
  const at = value ? new Date(value) : null;
  return at && !Number.isNaN(at.getTime())
    ? at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : '';
};

/* Writing status stays in the same slot as the draft moves through saves. */
export const EntryBar = ({ kind = 'note', saveState = 'idle', savedAt = null, onRetry, children }) => {
  const menu = useRef(null);
  useEffect(() => {
    const closeOutside = event => {
      if (menu.current?.open && !menu.current.contains(event.target)) menu.current.open = false;
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, []);
  return (
    <div className="think-notebook-utility" aria-label="Note utilities">
      <span className="think-notebook-utility__kind">{kind}</span>
      <span className={`think-notebook-save-state is-${saveState}`} role="status" aria-live="polite">
        {saveState === 'saving' ? 'Saving…'
          : saveState === 'error' ? <>Not saved {onRetry ? <Button variant="quiet" onClick={onRetry}>Retry</Button> : null}</>
            : savedAt ? <span title={`Saved at ${timeOf(savedAt)}`}>Saved</span> : null}
      </span>
      {children ? (
        <details ref={menu} className="think-notebook-utility__more" onKeyDown={event => {
          if (event.key !== 'Escape' || !event.currentTarget.open) return;
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')?.focus({ preventScroll: true });
        }}>
          <summary className="ui-quiet-button" aria-label="More">…</summary>
          <div>{children}</div>
        </details>
      ) : null}
    </div>
  );
};
