import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DESKTOP, LANDSCAPES, PAINTINGS, SKY_STYLES, backdropById, skyId } from '../../settings/backdrops';
import { loadOmarchyColors } from '../../settings/omarchyColors';
import { applyUiSettingsToRoot, wallHangsHere } from '../../settings/uiPreferences';
import '../../styles/wall-walk.css';

/* Stepping back from the wall, as Avlio does it: the page shrinks to a
   miniature in front of each sky and painting in turn, so each one is judged
   on your own page. Hang it keeps one; Cancel or Escape puts the old one back. */

/* The walk: every landscape, then every painting, then the plain wall, and
   the desktop last where the window can show it. */
const DESKTOP_STOP = { id: DESKTOP.id };
const stopsFor = (clear) => [
  ...LANDSCAPES.map((landscape) => ({ landscape: landscape.id })),
  ...PAINTINGS.map((painting) => ({ id: painting.id })),
  { id: '' },
  ...(clear ? [DESKTOP_STOP] : [])
];

const stopOf = (stops, id) => {
  const landscape = backdropById(id)?.landscape;
  return stops.findIndex((stop) => (landscape ? stop.landscape === landscape : stop.id === id));
};

/* The walk's rooms, each named by where it begins. */
const roomsFor = (stops) => [
  ['Skies', stops[0]], ['Paintings', { id: PAINTINGS[0].id }], ['Plain', { id: '' }],
  ...(stops.includes(DESKTOP_STOP) ? [[DESKTOP.label, DESKTOP_STOP]] : [])
];
const roomOf = (stop) => (stop.landscape ? 'Skies' : stop === DESKTOP_STOP ? DESKTOP.label : stop.id ? 'Paintings' : 'Plain');

/* The museum label for what hangs. */
export const labelOf = (id) => {
  const hung = backdropById(id);
  if (!hung) return { title: 'Plain wall', by: 'Your theme’s own ground' };
  if (hung.landscape) return { title: hung.label, by: 'A painted sky. It follows your hour.' };
  return { title: hung.label, by: hung.credit };
};

const WallWalk = ({ settings, onHang, onCancel }) => {
  const [stops] = useState(() => stopsFor(loadOmarchyColors().clear));
  const [trying, setTrying] = useState(() => (wallHangsHere(settings.backdrop) ? settings.backdrop : ''));
  const [style, setStyle] = useState(backdropById(settings.backdrop)?.style || SKY_STYLES[0].id);
  const dialog = useRef(null);
  const swipeFrom = useRef(0);

  // The page stands at its top while you walk and returns to your place after.
  useEffect(() => {
    const root = document.documentElement;
    const place = window.scrollY;
    root.setAttribute('data-walking', '');
    window.scrollTo?.(0, 0);
    if (dialog.current.showModal) dialog.current.showModal(); else dialog.current.setAttribute('open', '');
    return () => {
      root.removeAttribute('data-walking');
      window.scrollTo?.(0, place);
    };
  }, []);

  useEffect(() => {
    applyUiSettingsToRoot(document.documentElement, { ...settings, backdrop: trying });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only what is being tried changes the wall
  }, [trying]);

  const at = (stop, withStyle = style) => (stop.landscape ? skyId(stop.landscape, withStyle) : stop.id);
  const walk = (by) => setTrying(at(stops[(stopOf(stops, trying) + by + stops.length) % stops.length]));
  const cancel = () => {
    applyUiSettingsToRoot(document.documentElement, settings);
    onCancel();
  };
  const restyle = (next) => {
    setStyle(next);
    setTrying(skyId(backdropById(trying).landscape, next));
  };

  const { title, by } = labelOf(trying);
  const here = stops[stopOf(stops, trying)];
  const sky = backdropById(trying)?.landscape;

  // Outside #root, which is the page that steps back.
  return createPortal(
    <dialog
      ref={dialog}
      className="wall-walk"
      aria-label="On the wall"
      onCancel={(event) => { event.preventDefault(); cancel(); }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); cancel(); return; }
        const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!by) return;
        event.preventDefault();
        walk(by);
      }}
      onPointerDown={(event) => { swipeFrom.current = event.clientX; }}
      onPointerUp={(event) => {
        const swiped = event.clientX - swipeFrom.current;
        if (Math.abs(swiped) > 48) walk(swiped < 0 ? 1 : -1);
      }}
    >
      <div className="wall-walk__rooms" role="group" aria-label="Collections">
        {roomsFor(stops).map(([name, start]) => (
          <button key={name} type="button" aria-pressed={roomOf(here) === name} onClick={() => setTrying(at(start))}>
            {name}
          </button>
        ))}
      </div>
      <div className="wall-walk__actions">
        <button type="button" onClick={cancel}>Cancel</button>
        {/* eslint-disable-next-line jsx-a11y/no-autofocus -- Avlio's walk lands on Hang it */}
        <button type="button" className="wall-walk__hang" autoFocus onClick={() => onHang(trying)}>Hang it</button>
      </div>
      <div className="wall-walk__plaque">
        <button type="button" className="wall-walk__step" aria-label="Previous" onClick={() => walk(-1)}>‹</button>
        <p aria-live="polite"><b>{title}</b><small>{by}</small></p>
        <button type="button" className="wall-walk__step" aria-label="Next" onClick={() => walk(1)}>›</button>
        {sky ? (
          <div className="wall-walk__styles" role="group" aria-label="Painting style">
            {SKY_STYLES.map((option) => (
              <button key={option.id} type="button" aria-pressed={option.id === style} onClick={() => restyle(option.id)}>
                {option.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </dialog>,
    document.body
  );
};

/* The label in the margin names what hangs and opens the walk. */
export const WallLabel = ({ backdrop, onOpen }) => {
  if (!wallHangsHere(backdrop)) return null;
  const { title, by } = labelOf(backdrop);
  return (
    <button type="button" className="wall-label" onClick={onOpen} aria-label={`Change what hangs on the wall. Now: ${title}`}>
      <b>{title}</b>
      <small>{by}</small>
    </button>
  );
};

export default WallWalk;
