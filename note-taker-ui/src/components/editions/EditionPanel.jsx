import React, { useEffect, useRef } from 'react';

/** Read without losing the place in the paper. */
export default function EditionPanel({ title, origin, onClose, closeLabel = 'Close', children }) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const panel = ref.current;
    const overflow = document.body.style.overflow;
    if (panel.showModal) panel.showModal();
    else panel.setAttribute('open', '');
    document.body.style.overflow = 'hidden';
    panel.querySelector('button')?.focus({ preventScroll: true });
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
      }
      if (event.key === 'Tab') {
        const nodes = [
          ...panel.querySelectorAll('button:not(:disabled), a[href], textarea, input, select')
        ].filter((el) => !el.hidden && el.tabIndex >= 0);
        const first = nodes[0],
          last = nodes[nodes.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    panel.addEventListener('keydown', onKey);
    return () => {
      panel.close?.();
      document.body.style.overflow = overflow;
      panel.removeEventListener('keydown', onKey);
      if (typeof origin !== 'string') {
        if (origin?.isConnected) origin.focus({ preventScroll: true });
        return;
      }
      requestAnimationFrame(() => {
        const trigger = document.getElementById(origin);
        if (!trigger?.getClientRects().length) return;
        trigger.focus({ preventScroll: true });
        trigger.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
      });
    };
  }, [origin]);
  return (
    <dialog ref={ref} className="edition-peek" aria-label={title}>
      <header>
        <span>{title}</span>
        <button type="button" onClick={onClose}>
          {closeLabel}
        </button>
      </header>
      {children}
    </dialog>
  );
}
