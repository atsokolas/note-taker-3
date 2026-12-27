import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { createNotebookEntry } from '../../api/notebook';
import { issueLine, windowLine } from '../../pages/editionModel';
import { editionIssuePath, useEdition } from './editionReadingState';
import './edition-closing.css';

export const isQuestion = line => line?.trim().endsWith('?');

export function closingQuestion(issue) {
  const filed = [...(issue.watchNext || []), issue.throughLine].find(isQuestion);
  if (filed) return filed;
  const items = issue.items || [];
  for (const item of items) {
    if (isQuestion(item.why)) return item.why.trim().split(/[.!?]\s+/).pop();
  }
  const [first, second] = items.slice(0, 2).map(item => item.title || item.plain);
  if (!first) return '';
  if (second && (first.length + second.length > 100 || /[?!]$/.test(second))) {
    return `What changed your mind about “${first}” as you read the rest of this issue?`;
  }
  return second && first !== second
    ? `What do you notice when you read “${first}” alongside “${second}”?`
    : `What would you like to check after reading “${first}”?`;
}

export function ClosingQuestion({ issue, paper, question = closingQuestion(issue) }) {
  if (!question || !issue._id) return null;
  const credit = [
    paper?.title || issue.profileLabel || issue.title,
    issueLine({ ...issue, issueLabel: paper?.issueLabel || issue.issueLabel }) || windowLine(issue)
  ].filter(Boolean).join(' · ');
  return <Answer key={issue._id} id={issue._id} prompt={question} credit={credit} />;
}

function Answer({ id, prompt, credit }) {
  const [answer, setAnswer] = useEdition(id, 'answer');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // A new filing can change the question while someone is writing.
  const question = answer?.question || prompt;
  const text = answer?.text || '';
  const save = async () => {
    if (busy || !text.trim()) return;
    setBusy(true);
    setError('');
    try {
      const note = await createNotebookEntry({
        source: 'edition-answer',
        title: credit ? `After ${credit}` : question,
        blocks: [
          { type: 'quote', text: question, articleTitle: credit, sourcePath: editionIssuePath(id) },
          { type: 'paragraph', text: text.trim() }
        ]
      });
      if (!note?._id) throw new Error('Missing note');
      setAnswer(current => current?.text === text ? { question, entryId: note._id } : current);
    } catch (err) {
      setError(err?.response?.status === 409
        ? 'This answer is in Trash. Restore it in Think or write a different answer.'
        : 'Couldn’t confirm the save. Your draft is still here. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="edition-closing" aria-label="Closing question">
      <div className="press-label">Closing question</div>
      <h2>{question}</h2>
      <div className="reading-thought">
        {answer?.entryId ? (
          <div role="status">
            <Link to={`/think?tab=notebook&entryId=${encodeURIComponent(answer.entryId)}`}>Open answer in Think →</Link>
            <button type="button" onClick={() => setAnswer(null)}>
              {question === prompt ? 'Write another answer' : 'Answer the new question'}
            </button>
          </div>
        ) : (
          <>
            <textarea
              aria-label={question} disabled={busy} rows={2} maxLength={6000}
              placeholder="Your answer…" value={text}
              onChange={event => {
                setAnswer(event.target.value ? { question, text: event.target.value } : null);
                setError('');
              }}
            />
            <div>
              <button type="button" disabled={busy || !text.trim()} onClick={save}>
                {busy ? 'Saving…' : 'Save answer to Think'}
              </button>
              <small role="status">{text ? 'Draft kept' : 'Private · optional'}</small>
            </div>
            {error && <p role="alert">{error}</p>}
          </>
        )}
      </div>
    </section>
  );
}
