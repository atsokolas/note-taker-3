import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getEditionHeld } from '../../api/editions';
import { buildCanonicalArticlePath, buildPassagePath } from '../../utils/sourceRoutes';
import { barsOf, dekOf, sourceNote, sourcePath, summaryOf, whyOf } from '../../pages/editionModel';
import AgentMark from './AgentMark';
import { agentOf } from './editionAgent';

/**
 * The reader's layer of a finding: the numbers that carry it, the words in
 * the source it rests on, and what you already hold that it touches. All are
 * optional, and a finding without them reads exactly as it always did.
 */

// Match the filed spelling. A missing or ambiguous Library title stays prose.
function Reason({ text, references }) {
  if (!references?.length) return text;
  const parts = [];
  let start = 0;
  for (const { title, articleId } of references) {
    const at = text.indexOf(title, start);
    if (at < 0 || !articleId || !title) continue;
    parts.push(text.slice(start, at), <Link key={at} to={buildCanonicalArticlePath(articleId)}>{title}</Link>);
    start = at + title.length;
  }
  return <>{parts}{text.slice(start)}</>;
}

export function ReadingBlurb({ item, headline = item.title }) {
  const summary = summaryOf(item, headline);
  const reason = whyOf(item);
  return (
    <>
      {summary && summary !== headline && summary !== reason ? <p className="reading-summary">{summary}</p> : null}
      {reason ? (
        <p className="reading-pick"><span>Why this pick</span>{' '}
          <Reason text={reason} references={item.references} />
        </p>
      ) : null}
    </>
  );
}

/* Why the agent picked it for this reader, signed by the agent. Set brief,
   a line of the finding stands in when there is no reason, unsigned. */
export function Why({ item, brief = false }) {
  const why = whyOf(item);
  const text = why || (brief ? dekOf(item) : '');
  if (!text) return null;
  const agent = why && agentOf({ runtime: item.filedByRuntime, label: item.filedBy });
  return (
    <p className={why ? 'reading-why' : 'reading-why reading-why--finding'}>
      <Reason text={text} references={item.references} />
      {agent ? <cite>{agent.name}</cite> : null}
    </p>
  );
}

/* The source opens in Noeis. The publisher's original stays available in the reader. */
export function SourceLink({ item, editionId }) {
  const name = item.plain ? item.title : 'Read the source';
  const note = sourceNote(item);
  return (
    <p className="reading-source">
      <Link to={sourcePath(editionId, item.itemId)}>{name}</Link>
      {note ? <span>{note}</span> : null}
    </p>
  );
}

/* Keep the short agent line directly under the link on the lead story too.
   When it came from the finding, print just the remaining sentences below. */
export function LeadReading({ issue, item }) {
  const note = dekOf(item);
  const body = String(item.finding || '').trim();
  const remaining = note && body.startsWith(note) ? body.slice(note.length).trim() : body;
  return (
    <>
      <SourceLink item={item} editionId={issue._id} />
      <Why item={item} brief />
      <Figures figures={item.figures} />
      {remaining ? <p className="front__body">{remaining}</p> : null}
      <Passage item={item} />
    </>
  );
}

/* Up to three numbers. Shares of the same kind are drawn against each other
   on one scale; anything else is set large, each with what it counts. */
export function Figures({ figures = [] }) {
  if (!figures.length) return null;
  const bars = barsOf(figures);
  if (bars) {
    return (
      <dl className="reading-bars">
        {bars.map(({ label, value, share }) => (
          <div key={`${label}:${value}`}>
            <dt>{label}</dt>
            <dd>
              <span className="reading-bars__track" aria-hidden="true"><span style={{ width: `${share}%` }} /></span>
              {value}
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  return (
    <dl className="reading-figures">
      {figures.map(({ label, value }) => (
        <div key={`${label}:${value}`}>
          <dd>{value}</dd>
          <dt>{label}</dt>
        </div>
      ))}
    </dl>
  );
}

/**
 * The passage a finding rests on. Only a passage found word for word in the
 * source is set as a quotation; one not yet checked says so, and one the
 * source does not contain says that, which is worth knowing before you keep it.
 */
export function Passage({ item }) {
  if (!item.passage) return null;
  const by = item.filedBy ? <AgentMark runtime={item.filedByRuntime} label={item.filedBy} /> : 'The agent';
  if (item.passageCheck === 'found') {
    return (
      <figure className="reading-passage">
        <blockquote>{item.passage}</blockquote>
        <figcaption>In the source, checked word for word</figcaption>
      </figure>
    );
  }
  return (
    <p className={`reading-passage-note reading-passage-note--${item.passageCheck}`}>
      {by}{' '}
      {item.passageCheck === 'missing'
        ? 'quoted a passage the source does not contain. Read the finding with that in mind.'
        : 'quoted a passage. It is checked against the source when you keep it.'}
    </p>
  );
}

/**
 * What you already hold that a finding touches: one highlight of yours, when
 * one clears the server's bar, asked for only once the finding is in focus.
 * Nothing qualifies, or the search could not run: nothing is said.
 */
export function Held({ editionId, itemId }) {
  const [held, setHeld] = useState(null);
  useEffect(() => {
    let active = true;
    getEditionHeld(editionId, itemId)
      .then(({ held: found }) => { if (active) setHeld(found); })
      .catch(() => {});
    return () => { active = false; };
  }, [editionId, itemId]);
  if (!held) return null;
  return (
    <div className="reading-held">
      <h3>Already in your library</h3>
      <Link to={buildPassagePath(held)}>“{held.text}”</Link>
      {held.articleTitle ? <small>{held.articleTitle}</small> : null}
    </div>
  );
}
