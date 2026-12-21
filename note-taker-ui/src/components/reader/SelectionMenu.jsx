import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import useCssMagneticLerp from '../../hooks/useCssMagneticLerp';
import { useFinePointer, usePrefersReducedMotion } from '../../hooks/useMotionPreferences';
import { DEFAULT_HIGHLIGHT_COLOR, HIGHLIGHT_COLOR_OPTIONS } from '../../constants/highlightColors';

/* Clear of the line, not sitting on it. Eight pixels put the menu's bottom
   edge into the sentence you had selected; eighteen still landed it in the
   line above that one, which at this measure is about thirty pixels tall. */
const SELECTION_GAP_PX = 30;

/* A pointer press must not move focus onto the menu. The menu closes as soon
   as the passage is kept, and removing a focused button scrolls the document
   back to the top. */
const keepReadingPlace = (event) => {
  event.preventDefault();
};
const MAX_DRIFT_PX = 14;

/* H, T and A act on a selection (A only where the Partner can read); the
   reader's keyboard in ArticleReader handles them. The menu says so the first
   three times it opens on this device, and then trusts the reader to remember. */
const KEY_HINTS_KEY = 'noeis.reader.selectionKeyHints';
const KEY_HINT_SHOWINGS = 3;
const keyHintShowings = () => {
  try {
    return Number(window.localStorage.getItem(KEY_HINTS_KEY)) || 0;
  } catch (_error) {
    return KEY_HINT_SHOWINGS;
  }
};
const countKeyHintShowing = () => {
  try {
    window.localStorage.setItem(KEY_HINTS_KEY, String(keyHintShowings() + 1));
  } catch (_error) {
    // A browser that cannot remember simply never shows the hints again.
  }
};
const POINTER_INFLUENCE_RADIUS_PX = 280;

const SelectionMenu = React.forwardRef(({
  rect,
  saving,
  onHighlight,
  onThought,
  onAsk,
  onWorkWithPassage,
  onClose,
}, ref) => {
  const reducedMotion = usePrefersReducedMotion();
  const finePointer = useFinePointer();
  const motionOk = !reducedMotion && finePointer && Boolean(rect);
  const magnet = useCssMagneticLerp('--selection-menu-x', 0.22);
  const innerRef = useRef(null);
  /* Above the selection when there is room for it, below when there is not.
     A menu pinned above a selection near the top of the window gets clamped
     to top: 8 and lands on the words instead of near them. */
  const [placeBelow, setPlaceBelow] = useState(false);
  const [center, setCenter] = useState(null);
  const [showKeys] = useState(() => keyHintShowings() < KEY_HINT_SHOWINGS);
  const [showInks, setShowInks] = useState(false);
  useEffect(() => { if (showKeys) countKeyHintShowing(); }, [showKeys]);

  const hint = (key) => (showKeys ? <kbd className="selection-menu__key" aria-hidden="true">{key}</kbd> : null);

  const setRefs = useCallback((node) => {
    innerRef.current = node;
    magnet.elRef.current = node;
    if (typeof ref === 'function') {
      ref(node);
    } else if (ref && typeof ref === 'object') {
      ref.current = node;
    }
  }, [magnet.elRef, ref]);

  useEffect(() => {
    magnet.reset(0);
  }, [rect?.top, rect?.left, rect?.width, magnet]);

  useLayoutEffect(() => {
    if (!rect) return;
    const height = innerRef.current?.offsetHeight || 0;
    setPlaceBelow(rect.top - SELECTION_GAP_PX - height < 12);
    const half = (innerRef.current?.offsetWidth || 0) / 2;
    setCenter(Math.max(half + 12, Math.min(window.innerWidth - half - 12, rect.left + rect.width / 2)));
  }, [rect, showInks]);

  useEffect(() => {
    if (!motionOk) {
      magnet.reset(0);
      return undefined;
    }
    const centerX = rect.left + rect.width / 2;
    const handlePointerMove = (event) => {
      const dx = event.clientX - centerX;
      if (Math.abs(dx) > POINTER_INFLUENCE_RADIUS_PX) {
        magnet.setTarget(0);
        return;
      }
      const drift = Math.max(-MAX_DRIFT_PX, Math.min(MAX_DRIFT_PX, dx * 0.06));
      magnet.setTarget(drift);
    };
    const handlePointerLeave = () => magnet.setTarget(0);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerleave', handlePointerLeave);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
    };
  }, [motionOk, rect?.left, rect?.width, magnet]);

  if (!rect) return null;

  const style = {
    top: placeBelow
      ? rect.top + (rect.height || 0) + SELECTION_GAP_PX
      : rect.top - SELECTION_GAP_PX,
    left: center ?? rect.left + rect.width / 2
  };

  return createPortal(
    <div
      ref={setRefs}
      className={`selection-menu${placeBelow ? ' selection-menu--below' : ''}${motionOk ? ' is-magnetic' : ''}`}
      style={style}
      role="group" aria-label="Passage actions"
    >
      <div className="selection-menu__actions" onMouseDown={keepReadingPlace}>
        <button type="button" onClick={() => onHighlight()} disabled={saving} aria-keyshortcuts="H">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={DEFAULT_HIGHLIGHT_COLOR} strokeWidth="1.7" aria-hidden="true">
            <path d="m4 14 11-11 6 6-11 11zM6 16l-4 5h6l1-2M12 6l6 6M12 22h10" />
          </svg>
          {saving ? 'Saving…' : 'Highlight'}{hint('H')}
        </button>
        <button type="button" aria-label="Choose highlight color" aria-expanded={showInks}
          onClick={() => setShowInks(!showInks)} disabled={saving}>
          <svg width="14" height="14" viewBox="0 0 14 14" stroke="currentColor" fill="none" aria-hidden="true"><path d="m2 5 5 5 5-5" /></svg>
        </button>
        {onThought && <button type="button" onClick={onThought} disabled={saving} aria-label="Leave a thought" aria-keyshortcuts="T">Thought{hint('T')}</button>}
        {onAsk && <button type="button" onClick={onAsk} disabled={saving} aria-keyshortcuts="A">Ask{hint('A')}</button>}
        {onWorkWithPassage && <button type="button" onClick={onWorkWithPassage} disabled={saving} aria-label="Work with this passage" title="Work with this passage">Work</button>}
        {onClose && <button type="button" aria-label="Close selection" onClick={onClose}>✕</button>}
      </div>
      {showInks && (
        <div className="selection-menu__inks" role="group" aria-label="Highlight as" onMouseDown={keepReadingPlace}>
          {HIGHLIGHT_COLOR_OPTIONS.map(({ value, label }) => (
            <button type="button" key={value} style={{ '--ink': value }} title={label} aria-label={`Highlight as ${label.toLowerCase()}`}
              onClick={() => onHighlight(value)} disabled={saving}>{label}</button>
          ))}
        </div>
      )}
    </div>, document.body
  );
});

export default SelectionMenu;
