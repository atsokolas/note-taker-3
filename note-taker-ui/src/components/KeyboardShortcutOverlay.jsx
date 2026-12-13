import React, { useEffect, useRef } from 'react';
import { COMMAND_KEY, NOEIS_GO_TO_SHORTCUTS, NOEIS_MOVES } from '../navigation/appNavigation';

/**
 * KeyboardShortcutOverlay — modal that lists every global shortcut.
 * Triggered globally by `?` (handled in App.js).
 *
 * Go-to destinations and moves are projected from the same contract used by
 * App.js. The overlay describes that behavior; it does not maintain a second list.
 */
const CAPS = { ArrowLeft: '←', ArrowRight: '→' };
const capOf = key => CAPS[key] || (key.length === 1 ? key.toUpperCase() : key);

/* Three moves borrowed from Jason Fried's Write_On, kept on the keyboard so the
   hand never leaves the page: dim what you might cut, set a paragraph aside,
   and turn an underlined passage through its wordings where it stands. Control
   on every platform, as Write_On does; Write_On's Control-/ already opens
   arrangement here, so dimming takes the full stop. The keys themselves are
   handled in think/notebook/writeOn.js; they are listed here so this overlay,
   which loads with every page, never pulls in the editor. */
const WRITE_ON_KEYS = [
  { keys: ['Ctrl', '.'], label: 'Dim the sentence or selection, or bring it back' },
  { keys: ['Ctrl', 'Shift', 'X'], label: 'Set the paragraph or selection aside in the scratchpad' },
  { keys: ['Alt', '↑'], label: 'Previous wording of an underlined passage' },
  { keys: ['Alt', '↓'], label: 'Next wording of an underlined passage' }
];

export const SHORTCUT_SECTIONS = [
  {
    title: 'Anywhere',
    items: [
      { keys: [COMMAND_KEY, 'K'], label: 'Search and jump anywhere' },
      { keys: [COMMAND_KEY, 'J'], label: 'Ask the Partner' },
      { keys: ['?'], label: 'Open this help' },
      { keys: ['Esc'], label: 'Close what is open' }
    ]
  },
  {
    title: 'Go to (press G then…)',
    items: NOEIS_GO_TO_SHORTCUTS.map(item => ({
      keys: ['G', item.key.toUpperCase()],
      label: item.label,
      sequential: true
    }))
  },
  {
    title: 'Moving around',
    items: NOEIS_MOVES.map(item => ({
      keys: [...(item.alt ? ['Alt'] : []), capOf(item.key)],
      label: item.label
    }))
  },
  {
    title: 'Writing in Think',
    items: WRITE_ON_KEYS
  },
  {
    title: 'Reading & highlights',
    items: [
      { keys: ['Drag select'], label: 'Open the highlight menu' },
      { keys: ['H'], label: 'Highlight the selection' },
      { keys: ['T'], label: 'Leave a thought on the selection' },
      { keys: ['A'], label: 'Ask about the selection' },
      { keys: ['J'], label: 'Next paragraph, or next highlight in the highlights view' },
      { keys: ['K'], label: 'Previous paragraph, or previous highlight in the highlights view' },
      { keys: ['N'], label: 'Next piece in the list you opened it from' },
      { keys: ['P'], label: 'Previous piece in the list you opened it from' },
      { keys: ['Enter'], label: 'Open the focused highlight\'s article' },
      { keys: [COMMAND_KEY, 'Enter'], label: 'Open the focused highlight in a notebook' }
    ]
  }
];

const Key = ({ children }) => <kbd className="kbd-overlay__key">{children}</kbd>;

const KeyboardShortcutOverlay = ({ open, onClose }) => {
  const list = useRef(null);
  const close = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement;
    list.current?.focus({ preventScroll: true });
    return () => previous?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Tab') {
        event.preventDefault();
        const next = document.activeElement === list.current ? close : list;
        next.current?.focus();
      }
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose?.();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-overlay modal-overlay--insert kbd-overlay"
      data-testid="keyboard-shortcut-overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div className="modal-content modal-content--insert kbd-overlay__panel" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
        <div className="modal-header">
          <div>
            <h3>Keyboard shortcuts</h3>
            <p className="muted small">Press <kbd className="kbd-overlay__key kbd-overlay__key--inline">?</kbd> anywhere to bring this back.</p>
          </div>
          <button ref={close} className="icon-button" onClick={onClose} aria-label="Close">×</button>
        </div>

        <div ref={list} className="kbd-overlay__sections" tabIndex={0} role="region" aria-label="Shortcut list">
          {SHORTCUT_SECTIONS.map((section) => (
            <section key={section.title} className="kbd-overlay__section">
              <h4 className="kbd-overlay__section-title">{section.title}</h4>
              <ul className="kbd-overlay__list">
                {section.items.map((item) => (
                  <li key={`${item.label}-${item.keys.join('+')}`} className="kbd-overlay__row">
                    <span className="kbd-overlay__row-label">{item.label}</span>
                    <span className="kbd-overlay__row-keys">
                      {item.keys.map((k, i) => (
                        <React.Fragment key={`${item.label}-${i}`}>
                          {i > 0 ? (
                            <span className="kbd-overlay__row-sep" aria-hidden="true">
                              {item.sequential ? 'then' : '+'}
                            </span>
                          ) : null}
                          <Key>{k}</Key>
                        </React.Fragment>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="modal-footer insert-modal__footer">
          <span className="insert-modal__footer-hint">
            <kbd>esc</kbd> to close
          </span>
        </div>
      </div>
    </div>
  );
};

export default KeyboardShortcutOverlay;
