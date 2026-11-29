import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import { getAuthHeaders } from '../../hooks/useAuthHeaders';
import { passageHref, passageOpening, sourceLine } from '../../pages/editionModel';
import EditionPanel from './EditionPanel';
import AgentMark from './AgentMark';
import { EditionBoundary } from './EditionFinding';
import { Passage } from './EditionLayer';
import ThoughtComposer from './ThoughtComposer';
import { buildArticlePassageHref, buildCanonicalArticlePath } from '../../utils/sourceRoutes';

// React renders text, never untrusted article markup. Preserve paragraph breaks.
export const articleParagraphs = (html) => {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  doc.querySelectorAll('script,style,iframe,object,noscript').forEach((node) => node.remove());
  const blocks = [...doc.querySelectorAll('p,h1,h2,h3,h4,li,blockquote')].filter(
    (node) => !node.querySelector('p,li,blockquote')
  );
  return (
    blocks.length ? blocks.map((node) => node.textContent) : [doc.body.textContent]
  ).map(text => text.replace(/\s+/g, ' ').trim()).filter(Boolean);
};

export default function SourcePeek({ item, view, origin, evidenceOrigin, quote, onClose, thoughtProps }) {
  const [tab, setTab] = useState(view);
  const [source, setSource] = useState({ loading: Boolean(item.savedArticleId), paragraphs: [] });
  useEffect(() => {
    let active = true;
    if (item.savedArticleId) {
      api
        .get(`/articles/${encodeURIComponent(item.savedArticleId)}`, getAuthHeaders())
        .then(({ data }) => {
          if (active)
            setSource({
              loading: false,
              paragraphs: articleParagraphs(data?.content)
            });
        })
        .catch(() => {
          if (active) setSource({ loading: false, paragraphs: [], unavailable: true });
        });
    }
    return () => {
      active = false;
    };
  }, [item.savedArticleId]);
  const href = passageHref(item);
  const opening = item.passageCheck === 'found' ? passageOpening(item.passage) : '';
  const text = source.paragraphs.join(' ');
  const start = opening ? text.indexOf(opening) : -1;
  const located = start >= 0 && start === text.lastIndexOf(opening);
  const end = start + opening.length;
  const savedPassage = located && buildArticlePassageHref({
    articleId: item.savedArticleId,
    anchor: { text: opening, prefix: '', suffix: '', startOffsetApprox: start }
  });
  const savedArticle = item.savedArticleId && !source.loading && !source.unavailable && buildCanonicalArticlePath(item.savedArticleId);
  const held = useRef(null);
  useEffect(() => {
    const mark = held.current;
    const active = document.activeElement;
    if (!mark || tab !== 'source' || !active?.matches('.edition-peek > header button, #reading-tab-source')) return;
    mark.focus({ preventScroll: true });
    mark.scrollIntoView?.({ block: 'center', behavior: 'instant' });
  }, [located, tab]);
  let offset = 0;
  const tabs = ['finding', 'source', 'thought'];
  return (
    <EditionPanel title="Beside this reading" origin={origin} onClose={onClose} closeLabel={tab === 'source' ? 'Back to finding' : undefined}>
      <div className="edition-peek-tabs" role="tablist" aria-label="This reading">
        {tabs.map((name, index) => (
          <button
            key={name}
            id={`reading-tab-${name}`}
            role="tab"
            aria-selected={tab === name}
            aria-controls="reading-view"
            tabIndex={tab === name ? 0 : -1}
            onClick={() => setTab(name)}
            onKeyDown={(event) => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
              event.preventDefault();
              const next =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? 2
                    : (index + (event.key === 'ArrowRight' ? 1 : 2)) % 3;
              setTab(tabs[next]);
              document.getElementById(`reading-tab-${tabs[next]}`)?.focus();
            }}
          >
            {name === 'thought' ? 'Your thought' : name === 'source' ? 'Source' : 'Finding'}
          </button>
        ))}
      </div>
      <section id="reading-view" role="tabpanel" aria-labelledby={`reading-tab-${tab}`}>
        <h2>{item.title}</h2>
        {tab === 'finding' ? (
          <>
            <p className="reading-prose">{item.finding}</p>
            <EditionBoundary>{item.boundary}</EditionBoundary>
            {item.filedBy ? <p>Filed by <AgentMark runtime={item.filedByRuntime} label={item.filedBy} /></p> : null}
          </>
        ) : null}
        {tab === 'source' ? (
          <>
            <p className="reading-source">{sourceLine(item)}</p>
            <Passage item={item} />
            {href || savedArticle ? (
              <div className="reading-source-links">
                {href ? <a href={href} target="_blank" rel="noopener noreferrer">Open original ↗</a> : null}
                {savedArticle ? (
                  <Link to={savedPassage || savedArticle} state={evidenceOrigin ? { evidenceOrigin } : undefined}>
                    {savedPassage ? 'Open saved passage in Library' : 'Open saved article in Library'} →
                  </Link>
                ) : null}
              </div>
            ) : null}
            {source.loading ? (
              <p role="status">Opening your saved source…</p>
            ) : source.paragraphs.length ? (
              <div className="reading-source-text">
                <h3>Saved article</h3>
                {opening && !located ? <p>The checked passage could not be located exactly in this copy.</p> : null}
                {source.paragraphs.map((paragraph, index) => {
                  const from = Math.max(0, start - offset);
                  const to = Math.min(paragraph.length, end - offset);
                  const first = start >= offset;
                  offset += paragraph.length + 1;
                  return located && from < to ? (
                    <p key={index}>{paragraph.slice(0, from)}<mark ref={first ? held : undefined} tabIndex={first ? -1 : undefined}>{paragraph.slice(from, to)}</mark>{paragraph.slice(to)}</p>
                  ) : <p key={index}>{paragraph}</p>;
                })}
              </div>
            ) : (
              <p>
                {source.unavailable
                  ? 'Your saved source could not be opened.'
                  : 'Readable article text is not available here.'}
              </p>
            )}
          </>
        ) : null}
        {tab === 'thought' ? (
          <ThoughtComposer
            {...thoughtProps}
            itemId={item.itemId}
            quote={quote}
            label="Your thought"
          />
        ) : null}
      </section>
    </EditionPanel>
  );
}
