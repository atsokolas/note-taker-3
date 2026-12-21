import { useCallback, useEffect, useState } from 'react';

/**
 * @typedef {Object} SelectionAnchor
 * @property {string} text
 * @property {string} prefix
 * @property {string} suffix
 * @property {number} [startOffsetApprox]
 */

/**
 * @typedef {Object} SelectionState
 * @property {boolean} isOpen
 * @property {string} text
 * @property {DOMRect | null} rect
 * @property {SelectionAnchor | null} anchor
 */

// Controls and private writing can sit inside the reading column. They are
// never part of a quotation or its source offsets, even in a paragraph selection.
const READER_CONTROLS = '[data-reader-control], button, input, textarea';
const sourceText = (fragment) => {
  fragment.querySelectorAll(READER_CONTROLS).forEach(node => node.remove());
  return fragment.textContent || '';
};
const insideControl = (node) => (node?.nodeType === 1 ? node : node?.parentElement)?.closest(READER_CONTROLS);

const buildAnchor = (container, range, rawText, trimmedText, hasControls) => {
  const containerText = hasControls ? sourceText(container.cloneNode(true)) : container.textContent;

  const leadingWhitespace = rawText.length - rawText.trimStart().length;
  const preRange = document.createRange();
  preRange.selectNodeContents(container);
  preRange.setEnd(range.startContainer, range.startOffset);
  const baseOffset = (hasControls ? sourceText(preRange.cloneContents()) : preRange.toString()).length;
  const startOffset = baseOffset + leadingWhitespace;
  const endOffset = startOffset + trimmedText.length;

  const prefix = containerText.slice(Math.max(0, startOffset - 30), startOffset);
  const suffix = containerText.slice(endOffset, endOffset + 30);

  return {
    text: trimmedText,
    prefix,
    suffix,
    startOffsetApprox: startOffset
  };
};

/**
 * @param {Object} params
 * @param {React.RefObject<HTMLElement>} params.containerRef
 * @param {React.RefObject<HTMLElement>} params.menuRef
 * @param {number} [params.minLength]
 */
const startedInsideMenu = (event, menuRef) => {
  const target = event?.target;
  if (!target) return false;
  if (menuRef?.current?.contains?.(target)) return true;
  return Boolean(target.closest?.('.selection-menu'));
};

const useTextSelection = ({ containerRef, menuRef, minLength = 3 }) => {
  const [selectionState, setSelectionState] = useState(/** @type {SelectionState} */ ({
    isOpen: false,
    text: '',
    rect: null,
    anchor: null
  }));

  const clearSelection = useCallback(() => {
    const menuHadFocus = Boolean(menuRef.current?.contains(document.activeElement));
    const top = window.scrollY;
    const left = window.scrollX;
    setSelectionState({ isOpen: false, text: '', rect: null, anchor: null });
    const selection = window.getSelection();
    if (selection) selection.removeAllRanges();
    if (!menuHadFocus) return;
    window.requestAnimationFrame(() => {
      if (Math.abs(window.scrollY - top) > 1 || Math.abs(window.scrollX - left) > 1) {
        window.scrollTo({ top, left, behavior: 'instant' });
      }
    });
  }, [menuRef]);

  const close = useCallback(() => {
    setSelectionState(current => (current.isOpen
      ? { isOpen: false, text: '', rect: null, anchor: null }
      : current));
  }, []);

  const captureSelection = useCallback(() => {
    const container = containerRef.current;
    /* Unmounting, not deselecting. */
    if (!container) return;

    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return close();

    const range = selection.getRangeAt(0);
    if (!container.contains(range.commonAncestorContainer)) return close();

    if (insideControl(range.startContainer)) return close();
    const hasControls = Boolean(container.querySelector(READER_CONTROLS));
    const rawText = hasControls ? sourceText(range.cloneContents()) : range.toString();
    const trimmedText = rawText.trim();
    if (trimmedText.length < minLength) return close();

    const rect = range.getBoundingClientRect();
    const anchor = buildAnchor(container, range, rawText, trimmedText, hasControls);

    return setSelectionState({
      isOpen: true,
      text: trimmedText,
      rect,
      anchor
    });
  }, [close, containerRef, minLength]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleMouseUp = (event) => {
      if (startedInsideMenu(event, menuRef)) return;
      captureSelection();
    };
    const handleKeyUp = () => captureSelection();


    container.addEventListener('mouseup', handleMouseUp);
    container.addEventListener('keyup', handleKeyUp);
    container.addEventListener('touchend', handleMouseUp);

    return () => {
      container.removeEventListener('mouseup', handleMouseUp);
      container.removeEventListener('keyup', handleKeyUp);
      container.removeEventListener('touchend', handleMouseUp);
    };
  }, [captureSelection, clearSelection, containerRef, menuRef]);

  useEffect(() => {
    if (!selectionState.isOpen) return undefined;
    const escape = event => { if (event.key === 'Escape') clearSelection(); };
    const handleClickOutside = (event) => {
      if (startedInsideMenu(event, menuRef)) return;
      if (containerRef.current && containerRef.current.contains(event.target)) return;
      clearSelection();
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', escape);
    window.addEventListener('scroll', clearSelection, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('scroll', clearSelection, true);
    };
  }, [clearSelection, containerRef, menuRef, selectionState.isOpen]);

  return { selectionState, clearSelection };
};

export default useTextSelection;
