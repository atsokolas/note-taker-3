import React, { useEffect, useRef } from 'react';
import { usePrefersReducedMotion } from '../../hooks/useMotionPreferences';

/* Escher's staircase at the foot of Home. Keep going down past the last
   step, or take the stairs, and you come out at the top of the page again:
   Underneath is not a floor. The drawing is a Penrose stair. */
const STEPS = 4;
const RISE = 5;
const CENTRE = [75, 58];
const ISO = [[0.866, -0.5], [0.866, 0.5], [-0.866, 0.5], [-0.866, -0.5]];
// How far the wheel has to keep pushing at the bottom before the stair turns.
const PAST_THE_BOTTOM = 240;

// Every riser goes up and every tread gives the height back, so the ring closes.
const corners = (side) => {
  let [x, y] = [CENTRE[0] - 0.866 * side, CENTRE[1]];
  return ISO.flatMap(([dx, dy]) => Array.from({ length: STEPS }, () => [
    [x, y -= RISE],
    [x += dx * side / STEPS, y += dy * side / STEPS + RISE],
  ]).flat());
};

const at = (point) => point.map(n => n.toFixed(1)).join(',');
const OUTER = corners(64);
const INNER = corners(36);
const RUNGS = OUTER.filter((_, i) => i % 2 === 0).map((point, i) => `M${at(point)}L${at(INNER[i * 2])}`).join('');

const atTheBottom = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;

export default function EscherStair({ onClimb }) {
  const still = usePrefersReducedMotion();
  const pushed = useRef(0);
  const climb = () => {
    pushed.current = 0;
    window.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
    onClimb();
  };
  const latest = useRef(climb);
  latest.current = climb;

  useEffect(() => {
    const wheel = (event) => {
      if (event.deltaY <= 0 || !atTheBottom()) { pushed.current = 0; return; }
      pushed.current += event.deltaY;
      if (pushed.current > PAST_THE_BOTTOM) latest.current();
    };
    window.addEventListener('wheel', wheel, { passive: true });
    return () => window.removeEventListener('wheel', wheel);
  }, []);

  return (
    <button type="button" className="home__stair" onClick={climb}>
      <svg viewBox="0 0 150 110" aria-hidden="true">
        <polygon points={OUTER.map(at).join(' ')} />
        <polygon points={INNER.map(at).join(' ')} />
        <path d={RUNGS} />
      </svg>
      <span>Keep going down</span>
    </button>
  );
}
