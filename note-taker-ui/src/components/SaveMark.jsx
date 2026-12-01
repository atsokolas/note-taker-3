import React, { useEffect, useRef, useState } from 'react';

/* Words that have waited this long with the hand at rest are worth a word. */
export const SLOW_SAVE_MS = 10000;

const timeOf = (value) => {
  const at = value ? new Date(value) : null;
  return at && !Number.isNaN(at.getTime())
    ? at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : '';
};

const saveKey = event => (event.metaKey || event.ctrlKey) && !event.altKey && event.key?.toLowerCase() === 's';

/**
 * A save that works is not news. Every writing surface shows this one mark:
 * empty while saving works, speaking only when a save failed (`trouble`) or
 * when words are still unsent ten seconds after the last keystroke. It keeps
 * its place either way, so nothing beside it moves. ⌘S saves now.
 */
export default function SaveMark({ pending = false, trouble = '', savedAt = null, onSave, className = '' }) {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (!pending) { setSlow(false); return undefined; }
    let timer;
    const wait = () => {
      window.clearTimeout(timer);
      setSlow(false);
      timer = window.setTimeout(() => setSlow(true), SLOW_SAVE_MS);
    };
    wait();
    document.addEventListener('input', wait, true);
    return () => { window.clearTimeout(timer); document.removeEventListener('input', wait, true); };
  }, [pending]);

  const saveNow = useRef(onSave);
  saveNow.current = onSave;
  const canSave = Boolean(onSave);
  useEffect(() => {
    if (!canSave) return undefined;
    const save = event => { if (saveKey(event)) { event.preventDefault(); saveNow.current?.(); } };
    document.addEventListener('keydown', save);
    return () => document.removeEventListener('keydown', save);
  }, [canSave]);

  const words = trouble || (slow ? 'Not synced yet' : '');
  const at = timeOf(savedAt);
  return (
    <span className={['save-mark', className].filter(Boolean).join(' ')} role="status" aria-live="polite" data-pending={pending ? '' : undefined} data-trouble={words ? '' : undefined} title={at ? `Saved at ${at}` : undefined}>
      {words}
      {words && onSave ? <button type="button" className="save-mark__now" onClick={onSave}>Save now</button> : null}
    </span>
  );
}
