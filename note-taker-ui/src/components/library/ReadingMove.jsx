import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { setArticlePlacement } from '../../api/articles';
import { openPiece } from '../../api/writers';
import { readingSections } from './LibraryLinks';

const destinations = [readingSections.next, readingSections.reading, readingSections.saw];

// A writer occupies one queue position, but the decision belongs to the essay.
export async function moveReadingItem({ id, writer }, placement) {
  const articleId = writer && id === writer._id
    ? writer.current.articleId || await openPiece(id, writer.current.index)
    : id;
  const saved = await setArticlePlacement(articleId, placement);
  return { articleId, previousReason: saved?.previousReason };
}

export function ReadingItemMove({ item, current, onMoved }) {
  if (item.book) return null;
  const move = async placement => {
    await moveReadingItem(item, placement);
    onMoved?.();
  };
  return <ReadingMove key={item.id} title={item.title} current={current} onMove={move} />;
}

// The reader bar clips its contents. Keep the choices on the page above it.
function Destinations({ trigger, current, onChoose, onClose }) {
  const strip = useRef(null);
  useLayoutEffect(() => {
    const panel = strip.current;
    const button = trigger.current;
    const anchor = button.getBoundingClientRect();
    const gap = 6;
    const center = anchor.left + (anchor.width - panel.offsetWidth) / 2;
    const below = anchor.bottom + gap;
    const fitsBelow = below + panel.offsetHeight + gap <= window.innerHeight;
    panel.style.left = Math.max(gap, Math.min(center, window.innerWidth - panel.offsetWidth - gap)) + 'px';
    panel.style.top = (fitsBelow ? below : anchor.top - panel.offsetHeight - gap) + 'px';
    panel.firstElementChild.focus({ preventScroll: true });

    const dismiss = () => onClose(false);
    const outside = event => {
      if (!button.contains(event.target) && !panel.contains(event.target)) dismiss();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [trigger, onClose]);

  const navigate = event => {
    const { key, currentTarget, target } = event;
    event.stopPropagation();
    if (key === 'Tab' || key === 'Escape') {
      onClose(true);
      return;
    }
    const items = [...currentTarget.children];
    const index = items.indexOf(target);
    const next = {
      ArrowLeft: index - 1, ArrowUp: index - 1, ArrowRight: index + 1, ArrowDown: index + 1,
      Home: 0, End: items.length - 1
    }[key];
    if (next === undefined) return;
    event.preventDefault();
    items[(next + items.length) % items.length].focus();
  };

  return createPortal(
    <div ref={strip} className="reading-destinations" role="menu" aria-label="Move to"
      aria-orientation="horizontal" data-reader-control onKeyDown={navigate}>
      {destinations.filter(item => item !== current).map(item => (
        <button type="button" role="menuitem" tabIndex={-1} key={item.id} onClick={() => onChoose(item)}>
          {item.label}
        </button>
      ))}
    </div>, document.body
  );
}

export default function ReadingMove({ title, current, placement, onMove }) {
  const trigger = useRef(null);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState(null);
  const busy = status === 'saving';
  const failed = status === 'failed';
  const moved = destinations.find(item => item.placement === status);
  const saved = destinations.find(item => item.placement === placement);
  const close = React.useCallback(restore => {
    setOpen(false);
    if (restore) trigger.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!moved) return undefined;
    const timer = setTimeout(() => setStatus(null), 2400);
    return () => clearTimeout(timer);
  }, [moved]);

  const move = async destination => {
    close(true);
    setStatus('saving');
    try {
      await onMove(destination.placement);
      setStatus(destination.placement);
    } catch {
      setStatus('failed');
    }
  };
  const label = busy ? 'Saving…' : failed ? 'Retry move' : moved?.label || saved?.label || 'Move';
  return <span className="reading-move" data-reader-control>
    <button type="button" ref={trigger} aria-label={'Move ' + title + ' to a reading list' + (saved ? ', currently ' + saved.label : '')}
      aria-haspopup="menu" aria-expanded={open} aria-disabled={busy}
      onClick={() => !busy && setOpen(!open)}>
      {label}
    </button>
    {open && <Destinations trigger={trigger} current={moved || current || saved} onChoose={move} onClose={close} />}
    <span className="sr-only" role="status">{failed ? 'Could not move this article. Try again.' : moved && 'Moved to ' + moved.label}</span>
  </span>;
}
