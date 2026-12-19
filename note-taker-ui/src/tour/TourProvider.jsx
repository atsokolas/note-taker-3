import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import TourContext from './TourContext';

export const stops = [
  { name: 'Library', path: '/library', title: 'Find what you saved', detail: 'Your sources live here. Open one to read, or use search to find it again.' },
  { name: 'Think', path: '/think', title: 'Keep a thought with its source', detail: 'Think is your notebook. Write a thought here or bring in a passage from your Library.' },
  { name: 'Home', path: '/', title: 'Pick up where you left off', detail: 'Home remembers your place as you read. Look here for recent reading and the things you keep.' }
];

// One history entry for the whole visit. Back, reload and leaving the
// current stop all end it. Nothing can start a tour on a later sign-in.
export default function TourProvider({ children }) {
  const navigate = useNavigate();
  const { state, key: locationKey } = useLocation();
  const sequence = useRef(0);
  const [visit, setVisit] = useState(null);
  const active = visit && visit.key === state?.guide ? visit : null;

  useEffect(() => {
    if (visit && !active && locationKey !== visit.from) setVisit(null);
  }, [active, visit, locationKey]);

  function show(path, next, replace = false) {
    const key = ++sequence.current;
    setVisit({ ...next, key, from: locationKey });
    navigate(path, { replace, state: { guide: key } });
  }

  const tour = {
    ...active,
    saved: (path, source, message) => show(path, { source, message }),
    dismiss: () => setVisit(null),
    start: source => show(stops[0].path, { source, step: 0, reading: !!active?.message }),
    go: step => show(stops[step].path, { ...active, step }, true),
    end: () => {
      setVisit(null);
      navigate(-1);
    }
  };
  return <TourContext.Provider value={tour}>{children}</TourContext.Provider>;
}
