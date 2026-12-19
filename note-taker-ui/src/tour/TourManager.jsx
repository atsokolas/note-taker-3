import React, { useContext, useEffect, useRef } from 'react';
import TourContext, { TourButton } from './TourContext';
import { stops } from './TourProvider';
import './tour.css';

export default function TourManager() {
  const tour = useContext(TourContext);
  const { step, message, source } = tour;
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus(); }, [step]);
  useEffect(() => {
    if (step == null) return undefined;
    function escape(event) {
      if (event.key === 'Escape' && !event.defaultPrevented) tour.end();
    }
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [step, tour]);

  if (message) return (
    <aside className="tour-bar tour-saved">
      <span role="status">{message}</span>
      <TourButton source={source}>Show me around →</TourButton>
      <button type="button" aria-label="Dismiss" onClick={tour.dismiss}>×</button>
    </aside>
  );
  if (step == null) return null;
  const stop = stops[step];
  const next = stops[step + 1];
  const detail = source && [
    '“' + source.title + '” is in your Library. Open it from here whenever you like.',
    'Write a new idea below and choose Keep. Your note will link back to “' + source.title + '”.'
  ][step];
  return (
    <aside className="tour-bar" aria-label="Quick tour">
      <div className="tour-row">
        <small>Quick tour · {step + 1} of {stops.length}</small>
        <button type="button" onClick={tour.end}>End tour ×</button>
      </div>
      <h2 ref={heading} tabIndex={-1}>{stop.title}</h2>
      <p>{detail || stop.detail}</p>
      <div className="tour-row">
        {step > 0 && <button type="button" onClick={() => tour.go(step - 1)}>← Back</button>}
        <button type="button" className="tour-next" onClick={() => next ? tour.go(step + 1) : tour.end()}>
          {next ? 'Next · ' + next.name + ' →' : tour.reading ? 'Back to reading' : 'Finish tour'}
        </button>
      </div>
    </aside>
  );
}
