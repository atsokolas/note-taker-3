import React, { useEffect, useMemo, useRef, useState } from 'react';
import { THEME_CATALOG, themeById } from '../../settings/themeCatalog';
import { LANDSCAPES, PAINTINGS, SKY_STYLES, backdropById, skyId } from '../../settings/backdrops';
import '../../styles/theme-picker.css';

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' }
];

/* 'auto' first, then every named theme in catalog order. */
const ENTRIES = [
  { id: 'auto', label: 'Follow this device', scheme: 'any' },
  ...THEME_CATALOG
];

const labelFor = (id) => ENTRIES.find((entry) => entry.id === id)?.label || id;

/* A theme read the way Strata reads one: its accent, ink, danger and rule
   standing on its own paper. Following the device shows Light and Dark
   side by side. */
export const ThemeSwatch = ({ id }) => {
  if (id === 'auto') {
    return (
      <span className="theme-swatch theme-swatch--split" aria-hidden="true">
        <ThemeSwatch id="light" />
        <ThemeSwatch id="dark" />
      </span>
    );
  }
  const swatch = themeById(id)?.swatch;
  if (!swatch) return null;
  return (
    <span className="theme-swatch" style={{ background: swatch.paper }} aria-hidden="true">
      {[swatch.accent, swatch.ink, swatch.danger, swatch.rule].map((color, index) => (
        // eslint-disable-next-line react/no-array-index-key -- fixed four-bar swatch
        <i key={index} style={{ background: color }} />
      ))}
    </span>
  );
};

/* What hangs around the page, as Avlio's background chooser offers it: a
   plate for a plain wall, one for each landscape and one for each painting,
   then the landscape's styles once a sky is up. Every plate is the choice. */
const Wall = ({ value, onChoose }) => {
  const hung = backdropById(value);
  const style = hung?.style || SKY_STYLES[0].id;
  const plate = (id, label, thumb, pressed) => (
    <button
      key={id || 'plain'}
      type="button"
      className="theme-picker__plate"
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      style={thumb ? { backgroundImage: `url("${thumb}")` } : undefined}
      onClick={() => onChoose?.(id)}
    />
  );

  return (
    <section className="theme-picker__wall" aria-labelledby="theme-picker-wall">
      <h3 id="theme-picker-wall" className="theme-picker__eyebrow">On the wall</h3>
      <div className="theme-picker__plates">
        {plate('', 'Plain', null, !hung)}
        {LANDSCAPES.map((landscape) => plate(
          skyId(landscape.id, style),
          landscape.label,
          backdropById(skyId(landscape.id, style)).thumb,
          hung?.landscape === landscape.id
        ))}
        {PAINTINGS.map((painting) => plate(painting.id, painting.label, painting.thumb, hung === painting))}
      </div>
      {hung?.landscape ? (
        <div className="theme-picker__styles" role="group" aria-label="Style">
          {SKY_STYLES.map((option) => (
            <button
              key={option.id}
              type="button"
              className="theme-picker__filter"
              aria-pressed={option.id === style}
              onClick={() => onChoose?.(skyId(hung.landscape, option.id))}
            >
              {option.label}
            </button>
          ))}
        </div>
      ) : null}
      <p className="theme-picker__caption">
        {!hung ? 'Plain. Nothing hangs around the page.'
          : hung.landscape ? `${hung.label}. The light follows your hour.`
            : `${hung.label}, ${hung.credit}.`}
      </p>
    </section>
  );
};

const STEPS = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 2, ArrowUp: -2 };

/* The theme menu. A choice is the decision: it applies and is kept at once,
   so closing never asks again. The one you came in with stays a click away.
   value is the theme being worn and backdrop what hangs around the page, so
   a save that fails moves the check back. */
const ThemePicker = ({ open, value = 'auto', backdrop = '', onChoose, onBackdrop, onClose }) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [origin, setOrigin] = useState(value);
  const dialogRef = useRef(null);
  const searchRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const returnFocus = document.activeElement;
    setOrigin(value);
    setQuery('');
    setFilter('all');
    const frame = window.requestAnimationFrame(() => searchRef.current?.focus());
    return () => {
      window.cancelAnimationFrame(frame);
      if (returnFocus instanceof HTMLElement && document.contains(returnFocus)) returnFocus.focus();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- remember the theme the menu opened on, once per opening
  }, [open]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return ENTRIES.filter((entry) => (
      (filter === 'all' || entry.scheme === filter)
      && (!needle || entry.label.toLowerCase().includes(needle))
    ));
  }, [query, filter]);

  if (!open) return null;

  const choose = (id) => onChoose?.(id);

  /* Arrows walk the grid without changing anything; Enter or a click chooses. */
  const moveFocus = (event) => {
    const options = Array.from(dialogRef.current?.querySelectorAll('[role="radio"]') || []);
    const at = options.indexOf(document.activeElement);
    const last = options.length - 1;
    const next = event.key === 'Home' ? 0
      : event.key === 'End' ? last
        : Math.min(last, Math.max(0, at + STEPS[event.key]));
    event.preventDefault();
    options[next]?.focus();
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (query) setQuery('');
      else onClose?.();
      return;
    }
    if (event.key === 'Tab') {
      const focusable = Array.from(dialogRef.current?.querySelectorAll('button, input') || [])
        .filter((node) => !node.disabled && node.tabIndex !== -1);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
      return;
    }
    if (event.target === searchRef.current) {
      if (event.key === 'Enter' && visible.length) {
        event.preventDefault();
        choose(visible[0].id);
      } else if (event.key === 'ArrowDown' && visible.length) {
        event.preventDefault();
        dialogRef.current?.querySelector('[role="radio"][tabindex="0"]')?.focus();
      }
      return;
    }
    if (event.target?.closest?.('.theme-picker__list') && (STEPS[event.key] || event.key === 'Home' || event.key === 'End')) {
      moveFocus(event);
    }
  };

  const tabStop = visible.some((entry) => entry.id === value) ? value : visible[0]?.id;

  return (
    <div className="theme-picker" role="presentation" onMouseDown={onClose}>
      <div
        ref={dialogRef}
        className="theme-picker__dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="theme-picker-title"
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <header className="theme-picker__head">
          <div>
            <p className="theme-picker__eyebrow">Make yourself at home</p>
            <h2 id="theme-picker-title" className="theme-picker__title">A different light to read by.</h2>
            <p className="theme-picker__lede">
              Noeis’s own, ten community favorites by way of Strata, and Omarchy, which wears your desktop’s colours. Pick one; every room changes with it.
            </p>
          </div>
          <button type="button" className="theme-picker__close" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </header>

        <label className="theme-picker__search">
          <span className="theme-picker__search-icon" aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find your favorite theme…"
            aria-label="Find a theme"
          />
          <kbd aria-hidden="true">esc</kbd>
        </label>

        <div className="theme-picker__filters">
          <div role="group" aria-label="Show">
            {FILTERS.map((option) => (
              <button
                key={option.value}
                type="button"
                className="theme-picker__filter"
                aria-pressed={filter === option.value}
                onClick={() => setFilter(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <span className="theme-picker__count">
            {visible.length} {visible.length === 1 ? 'theme' : 'themes'}
          </span>
        </div>

        <div className="theme-picker__list" role="radiogroup" aria-label="Themes">
          {visible.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="radio"
              aria-checked={entry.id === value}
              tabIndex={entry.id === tabStop ? 0 : -1}
              className="theme-picker__option"
              onClick={() => choose(entry.id)}
            >
              <ThemeSwatch id={entry.id} />
              <span className="theme-picker__name">{entry.label}</span>
              {entry.id === value ? <span className="theme-picker__check" aria-hidden="true">✓</span> : null}
            </button>
          ))}
          {!visible.length ? (
            <p className="theme-picker__none">No theme goes by that name.</p>
          ) : null}
        </div>

        <Wall value={backdrop} onChoose={onBackdrop} />

        <footer className="theme-picker__foot" aria-live="polite">
          <span className="theme-picker__status">
            <strong>{labelFor(value)}</strong> · kept on your account
          </span>
          {value !== origin ? (
            <button type="button" className="theme-picker__back" onClick={() => choose(origin)}>
              Back to {labelFor(origin)}
            </button>
          ) : null}
        </footer>
      </div>
    </div>
  );
};

export default ThemePicker;
