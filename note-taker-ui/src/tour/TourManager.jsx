import React, { useContext, useEffect, useRef, useState } from 'react';
import CopyClip from '../components/CopyClip';
import { ThemeSwatch, WallSwatch } from '../components/settings/ThemePicker';
import { labelOf } from '../components/settings/WallWalk';
import { THEME_OPTIONS } from '../settings/uiPreferences';
import TourContext, { TourButton } from './TourContext';
import { stops } from './TourProvider';
import './tour.css';

function Appearance({ theme, backdrop, onTheme, onWall }) {
  return (
    <div className="tour-choices">
      <button type="button" onClick={onTheme} aria-haspopup="dialog">
        <ThemeSwatch id={theme} />
        <span>Choose theme<strong>{THEME_OPTIONS.find(option => option.value === theme)?.label}</strong></span>
      </button>
      <button type="button" onClick={onWall} aria-haspopup="dialog">
        <WallSwatch backdrop={backdrop} />
        <span>Change wall<strong>{labelOf(backdrop).title}</strong></span>
      </button>
    </div>
  );
}

function AgentGuide({ source }) {
  const [idea, setIdea] = useState(0);
  const questions = [
    source?.title
      ? 'What’s the most surprising claim in “' + source.title + '”? Show me the passage.'
      : 'Which two things I’ve saved disagree? Show me both passages.',
    'Find a passage I might have forgotten. What made you pick that one?',
    'What question keeps coming up in my reading? Give me three examples with links.'
  ];
  const [instructions, setInstructions] = useState(false);
  return (
    <div className="tour-agents">
      <div className="tour-choices" role="group" aria-label="How to connect">
        <button type="button" aria-pressed={!instructions} onClick={() => setInstructions(false)}>By address</button>
        <button type="button" aria-pressed={instructions} onClick={() => setInstructions(true)}>By instructions</button>
      </div>
      {instructions
        ? <p>Choose <b>Connect an agent</b> below. Pick your app, start with Read and copy the instructions into your agent. Match the code it returns before you approve.</p>
        : <p>Choose <b>Copy address</b> below. Paste it into the connector setup in ChatGPT or Claude. Follow the link back to Noeis and check the permissions before you approve.</p>}
      <div className="tour-prompt">
        <p aria-live="polite">{questions[idea]}</p>
        <button type="button" onClick={() => setIdea((idea + 1) % questions.length)}>Another question ↻</button>
        <CopyClip clip={questions[idea]} idleLabel="Copy question" />
      </div>
    </div>
  );
}

export default function TourManager({ theme, backdrop, onTheme, onWall }) {
  const tour = useContext(TourContext);
  const { step, stop, message, source } = tour;
  const heading = useRef(null);
  const map = useRef(null);
  useEffect(() => { heading.current?.focus(); }, [step]);
  useEffect(() => {
    if (!stop) return undefined;
    function escape(event) {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('[aria-modal="true"], dialog[open]')) return;
      if (map.current?.open) {
        map.current.open = false;
        map.current.querySelector('summary').focus();
      } else tour.end();
    }
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [stop, tour]);

  if (message) return (
    <aside className="tour-bar tour-saved">
      <span role="status">{message}</span>
      <TourButton source={source}>Show me around →</TourButton>
      <button type="button" aria-label="Dismiss" onClick={tour.dismiss}>×</button>
    </aside>
  );
  if (!stop) return null;
  const next = stops[step + 1];
  const detail = source?.title && stop.withSource?.(source.title);
  return (
    <aside className="tour-bar" aria-label="Noeis tour" key={step}>
      <div className="tour-row">
        <small>{step + 1} / {stops.length} · {stop.name}</small>
        <button type="button" onClick={tour.end}>End tour ×</button>
      </div>
      <h2 ref={heading} tabIndex={-1}>{stop.title}</h2>
      <p>{detail || stop.detail}</p>
      {stop.name === 'Appearance' && <Appearance theme={theme} backdrop={backdrop} onTheme={onTheme} onWall={onWall} />}
      {stop.name === 'Agents' && <AgentGuide source={source} />}
      <div className="tour-row tour-controls">
        {step > 0 && <button type="button" onClick={() => tour.go(step - 1)}>← Back</button>}
        <details ref={map}>
          <summary>Tour map</summary>
          <nav aria-label="Jump to a stop">
            {stops.map((room, index) => (
              <button type="button" key={room.name} aria-current={step === index ? 'step' : undefined}
                onClick={() => { map.current.open = false; tour.go(index); }}>
                {room.name}
              </button>
            ))}
          </nav>
        </details>
        <button type="button" className="tour-next" onClick={() => next ? tour.go(step + 1) : tour.end()}>
          {next ? 'Next · ' + next.name + ' →' : tour.reading ? 'Back to reading' : 'Finish tour'}
        </button>
      </div>
    </aside>
  );
}
