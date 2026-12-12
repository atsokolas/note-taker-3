import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { readEditionItem } from '../../api/editions';
import { passageHref, passageOpening, sourceLine } from '../../pages/editionModel';
import EditionPanel from './EditionPanel';
import AgentMark from './AgentMark';
import { EditionBoundary } from './EditionFinding';
import { Passage, Why } from './EditionLayer';
import ThoughtComposer from './ThoughtComposer';
import { buildArticlePassageHref, buildCanonicalArticlePath } from '../../utils/sourceRoutes';

// React renders text, never untrusted article markup. Preserve paragraph breaks.
export const articleParagraphs = (html) => {
  const template = document.createElement('template');
  template.innerHTML = String(html || '');
  const doc = template.content;
  doc.querySelectorAll('script,style,iframe,object,noscript').forEach((node) => node.remove());
  const blocks = [...doc.querySelectorAll('p,h1,h2,h3,h4,li,blockquote')].filter(
    (node) => !node.querySelector('p,li,blockquote')
  );
  return (
    blocks.length ? blocks.map((node) => node.textContent) : [doc.textContent]
  ).map(text => text.replace(/\s+/g, ' ').trim()).filter(Boolean);
};

// Opening a source never creates an article. Leave the text in place when
// the reader chooses Keep, so a new article ID doesn't reset their position.
function useSource(editionId, itemId, visible) {
  const [source, setSource] = useState(null);
  const retry = () => setSource(null);
  useEffect(() => {
    if (!visible || source) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const read = async () => {
      try {
        const data = await readEditionItem(editionId, itemId, signal);
        if (!signal.aborted) {
          setSource({
            paragraphs: articleParagraphs(data?.content),
            savedArticleId: data?.savedArticleId,
            passageCheck: data?.passageCheck
          });
        }
      } catch (_) {
        if (!signal.aborted) setSource({ paragraphs: [] });
      }
    };
    read();
    return () => controller.abort();
  }, [editionId, itemId, visible, source]);
  return { source: source || { loading: true, paragraphs: [] }, retry };
}

export default function SourcePeek({ editionId, item, itemId = item.itemId, view, ...props }) {
  const [tab, setTab] = useState(view);
  const { source, retry } = useSource(editionId, itemId, tab === 'source');
  // The URL can start a read immediately. Only the issue supplies the
  // finding, its agent note and the controls for keeping it.
  if (!item) return null;
  return <SourcePanel {...props} item={item} tab={tab} setTab={setTab} source={source} retry={retry} />;
}

function SourcePanel({ item, tab, setTab, source, retry, origin, evidenceOrigin, quote, onClose, thoughtProps, onKeep, busy, saveError, receipt }) {
  // A saved link may have become readable since the last visit.
  const canFill = source.paragraphs.length && !source.savedArticleId && !receipt?.kept;
  const savedId = source.savedArticleId || (!canFill && item.savedArticleId);
  const checked = source.passageCheck === undefined ? item : { ...item, passageCheck: source.passageCheck };
  const href = passageHref(checked);
  const opening = checked.passageCheck === 'found' ? passageOpening(item.passage) : '';
  const text = source.paragraphs.join(' ');
  const start = opening ? text.indexOf(opening) : -1;
  const located = start >= 0 && start === text.lastIndexOf(opening);
  const end = start + opening.length;
  const savedPassage = located && source.savedArticleId && buildArticlePassageHref({
    articleId: savedId,
    anchor: { text: opening, prefix: '', suffix: '', startOffsetApprox: start }
  });
  const savedArticle = savedId && buildCanonicalArticlePath(savedId);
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
    <EditionPanel title={tab === 'source' ? 'Reading in Noeis' : 'Edition notes'} origin={origin} onClose={onClose} closeLabel={tab === 'source' ? 'Back to finding' : undefined}>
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
            <Why item={item} brief />
            {!located && !source.loading ? <Passage item={checked} /> : null}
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
              <p role="status">Opening the source…</p>
            ) : source.paragraphs.length ? (
              <div className="reading-source-text">
                <h3>{source.savedArticleId ? 'Saved article' : 'Article'}</h3>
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
              <p className="reading-unavailable" role="status">
                Readable article text is not available here. {href ? 'You can still read the original.' : ''}
                <button type="button" onClick={retry}>Try again</button>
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
      {tab === 'source' ? (
        <footer className="edition-keep">
          {saveError ? <span role="alert">{saveError}</span> : null}
          {savedArticle ? (
            <span role="status">{receipt?.unreadable && !source.savedArticleId ? 'Link kept · Article text was unavailable' : '✓ In your Library'}</span>
          ) : (
            <>
              <button type="button" onClick={onClose} disabled={busy}>Close without saving</button>
              <button type="button" className="edition-keep__save" onClick={onKeep} disabled={busy || source.loading}>
                {busy ? 'Keeping…' : !source.loading && !source.paragraphs.length ? 'Keep link in Library' : 'Keep in Library'}
              </button>
            </>
          )}
        </footer>
      ) : null}
    </EditionPanel>
  );
}
