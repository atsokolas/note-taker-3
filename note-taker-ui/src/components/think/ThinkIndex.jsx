import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { questionSources } from '../../api/readingRoom';
import { ReadingItemMove } from '../library/ReadingMove';
import { readPath, duration } from '../library/readingModel';
import '../../styles/reading.css';
import ThinkMark from './ThinkMark';
import { STAGES, dayLabel, stageLine } from './notebook/notebookStages';

const PAGE_SIZE = 50;
const SENSE = {
  trash: 'Restore a note to the place you left it.',
  ...Object.fromEntries(STAGES.map(({ key, sense }) => [key, sense])),
  concept: 'The ideas you’ve named, and what you know about each.',
  question: 'What you are still asking, and what you settled.'
};
const EMPTY = {
  trash: 'Trash is empty.',
  in_progress: 'Nothing underway. Open an idea and choose Working under its title.',
  idea: 'No ideas yet. Choose New idea and write a line.',
  done: 'Nothing closed yet.',
  concept: 'No concepts yet.',
  question: 'No questions yet.'
};
const NAMING = {
  concept: { kind: 'concept', label: 'Name a concept', limit: 80 },
  question: { kind: 'question', label: 'Ask a question', limit: 500 }
};

/* One way of looking at Think, as a ruled list: Working, Ideas, Closed,
   Concepts or Questions. Concepts and questions are started from here. */
const ThinkIndex = ({ view, items, onOpen, onName, creating, restoring }) => {
  const naming = NAMING[view.mark];
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [draft, setDraft] = useState('');
  const [saying, setSaying] = useState('');

  const [sources, setSources] = useState({});
  const [failed, setFailed] = useState(false);
  const questions = view.mark === 'question';
  const ids = questions ? items.slice(0, visible).map(item => item.id).join(',') : '';
  useEffect(() => {
    if (!ids) return undefined;
    let live = true;
    setFailed(false);
    const batches = [];
    const pending = ids.split(',');
    while (pending.length) batches.push(questionSources(pending.splice(0, PAGE_SIZE)));
    Promise.all(batches).then(results => {
      if (live) setSources(Object.assign({}, ...results));
    }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [ids]);

  const name = async (event) => {
    event.preventDefault();
    const words = draft.trim();
    if (!words) return;
    setSaying('');
    try {
      if (await onName(naming.kind, words)) setDraft('');
    } catch (_error) {
      setSaying(`Could not start that ${naming.kind}. Try again in a moment.`);
    }
  };

  return (
    <section className="think-index" aria-labelledby="think-index-title">
      <header className="think-index__head">
        <h1 id="think-index-title">{questions ? 'My questions' : <>{view.label} <small>{items.length}</small></>}</h1>
        <p>{SENSE[view.mark]}</p>
      </header>
      {naming ? (
        <form className="think-index__name" onSubmit={name}>
          <input aria-label={naming.label} placeholder={naming.label} maxLength={naming.limit} value={draft} disabled={creating} onChange={event => setDraft(event.target.value)} />
          {saying ? <p role="status">{saying}</p> : null}
        </form>
      ) : null}
      {failed && <p role="status">The linked reading couldn’t be loaded.</p>}
      {questions && items.length ? (
        <ul className="question-reading">
          {items.slice(0, visible).map(item => (
            <li key={item.id}>
              <button type="button" onClick={() => onOpen(item)}>{item.title}{item.settled && <small>Settled</small>}</button>
              {!!sources[item.id]?.length && <div>
                <svg className="question-brace" viewBox="0 0 36 140" preserveAspectRatio="none" aria-hidden="true">
                  <path d="M35 1Q18 1 18 15V56Q18 70 1 70Q18 70 18 84V125Q18 139 35 139" fill="none" stroke="var(--noeis-thread)" vectorEffect="non-scaling-stroke" />
                </svg>
                {sources[item.id].map(source => (
                  <span className="reading-line" key={source.id}>
                    <Link to={readPath(source)} state={{ resumeReading: true }}>
                      <span>{source.title}<small>{source.reason || source.by}</small></span>
                      <small>{duration(source)}</small>
                    </Link>
                    <ReadingItemMove item={source} />
                  </span>
                ))}
                <button type="button" onClick={() => onOpen(item)}>Add a thought</button>
              </div>}
            </li>
          ))}
        </ul>
      ) : items.length ? (
        <ul className="think-index__list">
          {items.slice(0, visible).map(item => (
            <li key={`${item.kind}:${item.id}`}>
              <button type="button" disabled={view.key === 'trash' && restoring} onClick={() => onOpen(item)}>
                <ThinkMark mark={item.kind === 'note' ? item.stage : item.kind} />
                <span>{item.title}</span>
                <small>{view.key === 'trash' ? 'Restore' : stageLine(item) || (item.settled ? 'settled' : dayLabel(item.updatedAt))}</small>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="think-index__empty">{EMPTY[view.mark]}</p>}
      {items.length > visible && (
        <button type="button" className="think-desk__more" onClick={() => setVisible(count => count + PAGE_SIZE)}>
          Show {Math.min(PAGE_SIZE, items.length - visible)} more
        </button>
      )}
    </section>
  );
};

export default ThinkIndex;
