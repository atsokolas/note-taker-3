import React from 'react';
import { Link } from 'react-router-dom';
import { publicSourceHref, sureLine } from '../../pages/editionModel';
import { editionClip, FINDING_LIMIT, findingAnchor, findingSourceAnchor } from './editionReadingState';
import CopyClip from '../CopyClip';
import AgentMark from './AgentMark';
import EditionReadings from './EditionReadings';
import { Figures, Held, Passage, SourceLink, Why } from './EditionLayer';
import { buildCanonicalArticlePath } from '../../utils/sourceRoutes';
import { InUpNext, UP_NEXT } from './UpNext';

export const EditionBoundary = ({ children }) => (
  <aside className="reading-boundary">
    <span>{FINDING_LIMIT}</span>
    <p>{children}</p>
  </aside>
);

const HANDS = ['', 'one', 'two', 'three', 'four'];

/**
 * One finding, led by what it means for you: the plain line is the heading,
 * the numbers carry it, the agent's finding and its limit follow, and the
 * margin says where it comes from and how sure to be. The choices are the
 * reader's: keep it, read the source, add it to Up next, or set it aside.
 */
export default function EditionFinding({ editionId, issueIndex, item, number, section = '', late = false, zoomed, busy, receipt, onAct, onPeek, selectionTools, clippingCredit }) {
  const href = publicSourceHref(item.url);
  const heading = item.plain || item.title;
  if (item.readerStatus === 'dismissed') {
    return (
      <article className="edition-finding is-set-aside" id={findingAnchor(item.itemId)} data-reading-item={item.itemId} tabIndex={-1}>
        <p>
          Set aside: {heading}{' '}
          <button type="button" disabled={Boolean(busy)} onClick={() => onAct(item.itemId, 'new')}>Undo</button>
        </p>
      </article>
    );
  }
  /* The first reading is the passage a thought can quote from. */
  const prose = (text, first = true) => (
    <div className="reading-prose" data-finding-text={item.itemId} data-lead-reading={first ? '' : undefined}>
      <p>{text}</p>
    </div>
  );
  const readings = Boolean(item.readings?.length);
  const sure = sureLine(item);
  const clip = editionClip(item, editionId, clippingCredit);
  return (
    <article
      className={`edition-finding${zoomed ? ' is-zoomed' : ''}`}
      id={findingAnchor(item.itemId)}
      data-reading-item={item.itemId}
      tabIndex={-1}
    >
      <div className="edition-finding__main">
        {number ? (
          <p className="edition-finding__kicker">
            <span className="edition-finding__number">{String(number).padStart(2, '0')}</span>
            {section ? ` · ${section}` : ''}
            {late ? <span className="edition-finding__late">Late edition</span> : null}
          </p>
        ) : null}
        <h2>{heading}</h2>
        <Why item={item} />
        <Figures figures={item.figures} />
        {readings ? (
          <EditionReadings item={item} finding={prose} Boundary={EditionBoundary} />
        ) : (
          <>
            {prose(item.finding)}
            <EditionBoundary>{item.boundary}</EditionBoundary>
            {item.note ? <p className="reading-editorial-note">{item.note}</p> : null}
          </>
        )}
        {selectionTools}
        <Passage item={item} />
        <div className="reading-actions">
          <button id={findingSourceAnchor(item.itemId)} className="reading-open" onClick={() => onPeek(item, 'source')}>
            Read the source
          </button>
          {item.savedArticleId ? (
            <Link className="reading-kept" to={buildCanonicalArticlePath(item.savedArticleId)}>
              ✓ Kept in your Library
            </Link>
          ) : (
            <button className="reading-keep" disabled={Boolean(busy)} onClick={() => onAct(item.itemId, 'keep')}>
              {busy === `${item.itemId}:keep` ? 'Keeping…' : 'Keep'}
            </button>
          )}
          {item.readerStatus === 'later' ? (
            <InUpNext />
          ) : (
            <button disabled={Boolean(busy)} onClick={() => onAct(item.itemId, 'later')}>
              {busy === `${item.itemId}:later` ? 'Adding…' : `+ ${UP_NEXT}`}
            </button>
          )}
          {item.savedArticleId ? null : (
            <button disabled={Boolean(busy)} onClick={() => onAct(item.itemId, 'dismissed')}>Not for me</button>
          )}
          {href && item.title && item.finding && item.boundary && issueIndex >= 0 && (
            <Link to={`/forum/share/finding/${editionId}?selection=${issueIndex}`} state={{ itemId: item.itemId }}>
              Discuss in Forum
            </Link>
          )}
          <button onClick={(event) => onPeek(item, 'thought', event.currentTarget)}>Your thought</button>
        </div>
        {receipt?.unreadable ? (
          <p className="reading-receipt" role="status">
            Saved the link. Article text wasn’t available.{' '}
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                Open original
              </a>
            ) : null}
          </p>
        ) : null}
        {receipt?.kept ? (
          <button className="reading-reason" onClick={(event) => onPeek(item, 'thought', event.currentTarget)}>
            What made it worth keeping?
          </button>
        ) : null}
        {clip ? <div className="edition-clipping"><CopyClip clip={clip} idleLabel="Copy clipping" /></div> : null}
      </div>
      <aside className="edition-finding__margin" aria-label="About this finding">
        <div>
          <h3>Source</h3>
          <SourceLink item={item} editionId={editionId} />
        </div>
        {sure ? (
          <div>
            <h3>How sure to be</h3>
            <p>{sure}</p>
          </div>
        ) : null}
        {zoomed ? <Held editionId={editionId} itemId={item.itemId} /> : null}
        {readings ? (
          <p className="edition-finding__quiet">Read on their own by {HANDS[item.readings.length + 1] || item.readings.length + 1} hands</p>
        ) : item.filedBy && !item.why ? (
          <p className="edition-finding__quiet">
            Picked by <AgentMark runtime={item.filedByRuntime} label={item.filedBy} />
          </p>
        ) : null}
      </aside>
    </article>
  );
}
