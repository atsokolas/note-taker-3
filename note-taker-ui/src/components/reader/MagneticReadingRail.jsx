import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useCssMagneticLerp from '../../hooks/useCssMagneticLerp';
import { useFinePointer, usePrefersReducedMotion } from '../../hooks/useMotionPreferences';
import { timeLeftLine, wordCount } from './readerDress';

const clamp01 = (n) => Math.max(0, Math.min(1, n));

const MagneticReadingRail = ({
  rootRef,
  contentRef,
  returnLink,
  action,
  enabled = true
}) => {
  const railRef = useRef(null);
  const progressRef = useRef(null);
  const reducedMotion = usePrefersReducedMotion();
  const finePointer = useFinePointer();
  const magnet = useCssMagneticLerp('--magnetic-x', 0.2);
  const words = useRef(0);
  const [timeLeft, setTimeLeft] = useState('');

  const motionOk = enabled && !reducedMotion && finePointer;
  const returning = Boolean(returnLink);
  const hasAction = Boolean(action);

  const updateProgress = useCallback(() => {
    const content = contentRef?.current;
    const bar = progressRef.current;
    if (!content || !bar) return;
    const rect = content.getBoundingClientRect();
    const vh = window.innerHeight || 0;
    const total = rect.height + vh * 0.35;
    const seen = clamp01((vh - rect.top) / Math.max(total, 1));
    bar.style.setProperty('--reading-progress', String(seen));
    /* Keep the move menu reachable once the article header scrolls away. */
    railRef.current?.classList.toggle('is-shown', returning || seen >= 0.2 || (hasAction && rect.top < 80));
    setTimeLeft(timeLeftLine(words.current, seen));
  }, [contentRef, returning, hasAction]);

  const handlePointerMove = useCallback((event) => {
    if (!motionOk) return;
    const root = rootRef?.current;
    if (!root) return;
    const rect = root.getBoundingClientRect();
    if (
      event.clientX < rect.left
      || event.clientX > rect.right
      || event.clientY < rect.top
      || event.clientY > rect.bottom
    ) {
      magnet.setTarget(0);
      return;
    }
    const centerX = rect.left + rect.width / 2;
    const maxDrift = Math.min(56, rect.width * 0.12);
    const raw = event.clientX - centerX;
    const drift = Math.max(-maxDrift, Math.min(maxDrift, raw * 0.35));
    magnet.setTarget(drift);
  }, [motionOk, rootRef, magnet]);

  const handlePointerLeave = useCallback(() => {
    magnet.setTarget(0);
  }, [magnet]);

  useEffect(() => {
    if (!motionOk) {
      magnet.reset(0);
      return undefined;
    }
    const root = rootRef?.current;
    if (!root) return undefined;
    root.addEventListener('pointermove', handlePointerMove, { passive: true });
    root.addEventListener('pointerleave', handlePointerLeave);
    return () => {
      root.removeEventListener('pointermove', handlePointerMove);
      root.removeEventListener('pointerleave', handlePointerLeave);
    };
  }, [motionOk, rootRef, handlePointerMove, handlePointerLeave, magnet]);

  useEffect(() => {
    const root = rootRef?.current;
    if (!root) return undefined;
    const countWords = () => { words.current = wordCount(contentRef?.current?.textContent); };
    const syncLayout = () => {
      const rect = root.getBoundingClientRect();
      root.style.setProperty('--magnetic-rail-left', `${Math.max(0, rect.left)}px`);
      root.style.setProperty('--magnetic-rail-width', `${rect.width}px`);
      updateProgress();
    };
    countWords();
    syncLayout();
    /* The piece changes size when its text does; recount then, not per scroll. */
    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => { countWords(); syncLayout(); })
      : null;
    if (ro) ro.observe(root);
    window.addEventListener('scroll', syncLayout, { passive: true, capture: true });
    window.addEventListener('resize', syncLayout);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('scroll', syncLayout, true);
      window.removeEventListener('resize', syncLayout);
    };
  }, [contentRef, rootRef, updateProgress]);

  const scrollTop = useCallback(() => {
    const content = contentRef?.current;
    if (!content) return;
    const top = content.getBoundingClientRect().top + window.scrollY - 24;
    window.scrollTo({ top: Math.max(0, top), behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [contentRef, reducedMotion]);

  const railClass = useMemo(() => (
    ['magnetic-reading-rail', motionOk && 'is-motion', returning && 'has-return'].filter(Boolean).join(' ')
  ), [motionOk, returning]);

  return (
    <div ref={railRef} className={railClass} role="group" aria-label="Reading controls">
      <div className="magnetic-reading-rail__track" ref={progressRef} aria-hidden="true">
        <div className="magnetic-reading-rail__fill" />
      </div>
      <div className="magnetic-reading-rail__pill-outer">
        <div className="magnetic-reading-rail__pill" ref={magnet.elRef}>
          {returnLink || <button
            type="button"
            className="magnetic-reading-rail__btn"
            onClick={scrollTop}
          >
            Top
          </button>}
          <span className="magnetic-reading-rail__hint">{timeLeft || 'Reading'}</span>
          {action}
        </div>
      </div>
    </div>
  );
};

export default MagneticReadingRail;
