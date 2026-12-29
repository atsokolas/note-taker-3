import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePrefersReducedMotion } from '../../hooks/useMotionPreferences';
import { scrollParentOf } from './articleReadingPlace';
import { timeLeftLine, wordCount } from './readerDress';

const clamp = value => Math.max(0, Math.min(1, value));

// One mark can span several text nodes. Only the first fragment gets a stop.
function highlightStops(content, bounds) {
  const stops = new Map();
  for (const mark of content.querySelectorAll('mark.highlight[data-highlight-id]')) {
    const id = mark.dataset.highlightId;
    if (stops.has(id) || id.startsWith('highlight-temp-')) continue;
    const rect = mark.getBoundingClientRect();
    if (!rect.height) continue;
    stops.set(id, {
      id, mark, color: mark.style.getPropertyValue('--highlight-color'),
      position: clamp((rect.top - bounds.top) / bounds.height)
    });
  }
  return [...stops.values()];
}

export default function ReadingRail({ contentRef, layoutKey, readFresh, returnLink, action, notice }) {
  const rail = useRef(null);
  const slider = useRef(null);
  const reduced = usePrefersReducedMotion();
  const [stops, setStops] = useState([]);
  const seek = useRef(null);

  useLayoutEffect(() => {
    const content = contentRef.current;
    const track = slider.current;
    const controls = rail.current;
    const labels = controls.querySelectorAll('.reading-rail__label, .reading-rail__compact');
    const scroller = scrollParentOf(content);
    const page = content.closest('.app-shell-new__body');
    const words = wordCount(content.textContent);
    let frame, previous, top, bottom, span;

    const update = (bounds = content.getBoundingClientRect()) => {
      frame = null;
      const start = bounds.top - top;
      controls.classList.toggle('is-away', bounds.top >= bottom || bounds.bottom <= top);

      // Scroll offsets can land on fractional pixels even at the last line.
      const fraction = span > 0 && start + span > 1 ? clamp(-start / span) : 1;
      const percent = fraction === 1 ? 100 : Math.floor(fraction * 100);
      track.value = fraction * 100;
      controls.style.setProperty('--position', fraction * 100 + '%');
      if (percent === previous) return;
      previous = percent;
      const remaining = timeLeftLine(words, fraction);
      track.setAttribute('aria-valuetext', [percent + '%', remaining].filter(Boolean).join(' · '));
      // Update the readouts alongside the slider without rerendering every
      // highlight stop and action menu for each percentage point.
      for (const label of labels) {
        label.firstChild.textContent = percent + '%';
        if (label.lastChild.textContent !== remaining) label.lastChild.textContent = remaining;
      }
    };
    const layout = () => {
      const bounds = content.getBoundingClientRect();
      const edge = Math.min(window.innerWidth, page?.getBoundingClientRect().right ?? window.innerWidth);
      const viewport = scroller === window ? null : scroller.getBoundingClientRect();
      top = Math.max(viewport?.top ?? 0, document.querySelector('.topbar')?.offsetHeight || 0);
      bottom = Math.min(viewport?.bottom ?? Infinity, window.innerHeight - controls.lastElementChild.offsetHeight);
      span = bounds.height - (bottom - top);
      track.parentElement.hidden = span <= 0;
      const nextStops = readFresh || span <= 0 ? [] : highlightStops(content, bounds);
      controls.style.setProperty('--column-center', bounds.left + bounds.width / 2 + 'px');
      controls.style.setProperty('--page-inset', window.innerWidth - edge + 'px');
      controls.classList.toggle('is-narrow', edge - bounds.right < 148);
      setStops(nextStops);
      update(bounds);
    };
    seek.current = (fraction, behavior = 'instant') => {
      const distance = content.getBoundingClientRect().top - top + span * fraction;
      scroller.scrollBy({ top: distance, behavior });
    };
    const scroll = () => {
      if (!frame) frame = window.requestAnimationFrame(() => update());
    };
    const observer = typeof ResizeObserver === 'function' && new ResizeObserver(layout);
    if (observer) {
      observer.observe(content);
      observer.observe(content.parentElement);
      if (page) observer.observe(page);
    }
    layout();
    scroller.addEventListener('scroll', scroll, { passive: true });
    window.addEventListener('resize', layout);
    return () => {
      if (observer) observer.disconnect();
      window.cancelAnimationFrame(frame);
      scroller.removeEventListener('scroll', scroll);
      window.removeEventListener('resize', layout);
    };
  }, [contentRef, layoutKey, readFresh]);

  const label = <><b /><span /></>;
  const behavior = reduced ? 'instant' : 'smooth';
  return createPortal(
    <div ref={rail} className="reading-rail" role="group" aria-label="Reading controls" data-reading-rail>
      <div className="reading-rail__margin">
        <input ref={slider} type="range" aria-label="Article position" aria-orientation="vertical"
          min="0" max="100" step="0.1" defaultValue="0"
          onChange={event => seek.current(Number(event.target.value) / 100)} />
        <span className="reading-rail__label" aria-hidden="true">{label}</span>
        {stops.map(({ id, mark, color, position }) => (
          <button type="button" key={id} className="reading-rail__stop"
            style={{ top: position * 100 + '%', '--ink': color }}
            title={mark.textContent.slice(0, 120)}
            aria-label={'Go to highlight: ' + mark.textContent.slice(0, 120)}
            onClick={() => {
              mark.scrollIntoView({ block: 'center', behavior });
              mark.focus({ preventScroll: true });
            }} />
        ))}
      </div>
      {notice && <div className="reading-rail__notice" role="status">{notice}</div>}
      <div className="reading-rail__actions">
        {returnLink || <button type="button" onClick={() => seek.current(0, behavior)}>Top</button>}
        <span className="reading-rail__compact" aria-hidden="true">{label}</span>
        {action}
      </div>
    </div>, document.body
  );
}
