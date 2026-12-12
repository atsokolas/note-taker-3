import EditionPrint from './EditionPrint';
import React from 'react';
import { issueLine, publicSourceHref, standLayout, windowLine } from '../../pages/editionModel';
import AgentMark from './AgentMark';
import EditionReadings from './EditionReadings';
import { Why } from './EditionLayer';
import SectionSilence from './SectionSilence';

/**
 * The paper a stranger reads, and the preview an owner approves.
 *
 * No save doors, no library counts. Those belong to the owner. This is the
 * editorial object: title, date, the name it was kept under, and every item
 * with the finding and the thing that would limit it.
 */
const paperFinding = text => <p className="edition-item__finding">{text}</p>;

const PaperBoundary = ({ children }) => (
  <p className="edition-item__boundary">
    <span className="edition-item__label">What would limit it</span>
    {children}
  </p>
);

const EditionItemView = ({ item }) => {
  const href = publicSourceHref(item.url);
  return (
    <article className="edition-item">
      <h3 className="edition-item__title">
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer">{item.title}</a>
        ) : item.title}
      </h3>
      {item.sourceLabel || item.sourceDate ? (
        <p className="edition-item__source">{[item.sourceLabel, item.sourceDate].filter(Boolean).join(' · ')}</p>
      ) : null}
      <Why item={item} />
      {item.readings?.length ? (
        <EditionReadings item={item} finding={paperFinding} Boundary={PaperBoundary} plain />
      ) : (
        <>
          {paperFinding(item.finding)}
          <PaperBoundary>{item.boundary}</PaperBoundary>
          {item.note ? <p className="edition-item__note">{item.note}</p> : null}
        </>
      )}
    </article>
  );
};

const EditionPaper = ({ edition, compact = false }) => {
  if (!edition) return null;
  const issue = issueLine(edition);
  const Title = compact ? 'h2' : 'h1';
  const SectionTitle = compact ? 'h3' : 'h2';
  const { columns, looseItems } = standLayout(edition);
  return (
    <div className={`edition-paper${compact ? ' edition-paper--compact' : ''}`}>
      <header className="edition__masthead">
        {!compact && <EditionPrint profile={edition.title} number={edition.number} />}
        <Title className="edition__title">{edition.title}</Title>
        <p className="edition__meta">{[windowLine(edition), issue].filter(Boolean).join(' · ')}</p>
        {edition.ownerDisplayName ? (
          <p className="edition__byline">Kept by {edition.ownerDisplayName}</p>
        ) : null}
        {edition.writtenBy ? (
          <p className="edition__byline">
            Written by <AgentMark runtime={edition.writtenByRuntime} label={edition.writtenBy} plain />
          </p>
        ) : null}
      </header>

      {edition.standfirst ? <p className="edition__standfirst">{edition.standfirst}</p> : null}

      {columns.length ? columns.map((section) => (
        <section key={section.key || section.label} className="edition__section">
          <SectionTitle className="edition__section-title">{section.label}</SectionTitle>
          {section.items.length ? (
            section.items.map(item => <EditionItemView key={item.itemId || item.title} item={item} />)
          ) : (
            <SectionSilence
              className="edition__section-empty"
              silence={edition.silences?.find(silence => silence.key === section.key)}
              fallback="Nothing this week."
              plain
            />
          )}
        </section>
      )) : looseItems.length ? (
        <section className="edition__section edition__section--loose">
          {looseItems.map(item => <EditionItemView key={item.itemId || item.title} item={item} />)}
        </section>
      ) : (
        <p className="editions__quiet" data-testid="edition-columns-silence">No columns set.</p>
      )}

      {edition.throughLine ? (
        <section className="edition__section">
          <SectionTitle className="edition__section-title">Across the week</SectionTitle>
          <p>{edition.throughLine}</p>
        </section>
      ) : null}

      {edition.watchNext?.length ? (
        <section className="edition__section">
          <SectionTitle className="edition__section-title">What to watch next</SectionTitle>
          <ul className="edition__watch">{edition.watchNext.map(line => <li key={line}>{line}</li>)}</ul>
        </section>
      ) : null}
    </div>
  );
};

export default EditionPaper;
