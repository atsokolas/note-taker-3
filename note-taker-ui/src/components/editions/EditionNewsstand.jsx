import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  bySection, coverFigure, hasNew, issueLine, latestOf, plural, publicationOf, readingCount,
  sourcePath, updatedLine, windowLine
} from '../../pages/editionModel';
import { backIssuesOf } from './editionPages';
import { editionIssuePath } from './editionReadingState';
import { ReadingBlurb } from './EditionLayer';
import { ClosingQuestion } from './ClosingQuestion';
import { Revisit } from './Revisit';
import EditionCover from './EditionCover';
import UpNext from './UpNext';
import './edition-newsstand.css';

const issueName = (paper, issue) => issueLine({ ...issue, issueLabel: paper.issueLabel }) || windowLine(issue);
const openPaper = paper => `/editions?open=${encodeURIComponent(paper.profile)}`;
const isRead = item => item.readerStatus === 'opened' || item.wasOpened;

function Story({ issue, item, onSaved }) {
  const date = item.sourceDate?.match(/\b\d{4}\b/)?.[0] || item.sourceDate;
  const source = [publicationOf(item), date, isRead(item) && 'Read', item.savedArticleId && 'Saved'].filter(Boolean);
  return (
    <article className={isRead(item) ? 'stand-story is-read' : 'stand-story'}>
      <h4><Link data-noeis-item to={sourcePath(issue._id, item.itemId)}>{item.title || item.plain}</Link></h4>
      <div className="stand-story__credit">
        <span>{source.join(' · ')}</span>
        <UpNext editionId={issue._id} item={item} onSaved={onSaved} />
      </div>
      <ReadingBlurb item={item} />
    </article>
  );
}

function Section({ issue, section, number, onSaved }) {
  const [expanded, setExpanded] = useState(false);
  const { label, items } = section;
  const heading = <><span>{label}</span><span>{plural(items.length, 'reading')}</span></>;
  return (
    <li className="stand__section">
      <span className="stand__number" aria-hidden="true">{String(number).padStart(2, '0')}</span>
      <div>
        <h3>
          {items.length > 1 ? (
            <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {heading}
            </button>
          ) : heading}
        </h3>
        {(expanded ? items : items.slice(0, 1)).map(item => <Story key={item.itemId} issue={issue} item={item} onSaved={onSaved} />)}
      </div>
    </li>
  );
}

function Contents({ issue }) {
  const [more, setMore] = useState(false);
  // Keep only the confirmed Library marks until the next server refresh.
  // An independent issue update must not replace open sections or the draft.
  const [marks, setMarks] = useState(null);
  const revision = issue.updatedAt || issue._id;
  const onSaved = (item, { articleId, placed }) => {
    setMarks(last => ({
      revision,
      byId: {
        ...(last?.revision === revision && last.byId),
        [item.itemId]: { savedArticleId: articleId, ...(placed && { readerStatus: 'later', wasOpened: isRead(item) }) }
      }
    }));
  };
  const items = marks?.revision === revision
    ? issue.items.map(item => marks.byId[item.itemId] ? { ...item, ...marks.byId[item.itemId] } : item)
    : issue.items || [];
  if (!items.length) return <p className="front__empty">There are no findings in this issue.</p>;
  const sections = bySection({ sections: issue.sections, items }).filter(section => section.items.length);
  const read = items.filter(isRead).length;
  const saved = items.filter(item => item.savedArticleId).length;
  const progress = [`${read} of ${items.length} read`, saved && `${saved} saved to Library`].filter(Boolean);
  const editorial = issue.standfirst || (!issue.throughLine?.trim().endsWith('?') && issue.throughLine);
  const entries = sections.length ? sections : items;
  return (
    <>
      <header className="stand__headline">
        <h2>In this issue</h2>
        <span>{progress.join(' · ')}</span>
      </header>
      {editorial ? <p className="stand__note">{editorial}</p> : null}
      <ol className="stand__contents">
        {entries.slice(0, more ? entries.length : 3).map((entry, index) => sections.length ? (
          <Section key={entry.key || entry.label} number={index + 1} issue={issue} section={entry} onSaved={onSaved} />
        ) : (
          <li key={entry.itemId}><Story issue={issue} item={entry} onSaved={onSaved} /></li>
        ))}
      </ol>
      {entries.length > 3 && (
        <button type="button" className="stand__more" aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? 'Show less' : sections.length ? `All ${sections.length} sections` : `All ${items.length} readings`}
        </button>
      )}
    </>
  );
}

function IssueLinks({ issue, paper, resume }) {
  const path = editionIssuePath(issue._id);
  const place = resume?.issueId === issue._id && issue.items?.find(item => item.itemId === resume.itemId);
  const names = [...new Set([issue.writtenBy, ...(issue.items || []).map(item => item.filedBy)].filter(Boolean))];
  const dates = [...new Set([issueName(paper, issue), windowLine(issue), updatedLine(issue)].filter(Boolean))];
  return (
    <div className="stand__actions">
      <Link className="stand__read" to={place ? `${path}?item=${encodeURIComponent(place.itemId)}` : path}>
        {place ? 'Continue reading' : 'Read the whole issue'} →
      </Link>
      <details>
        <summary>Issue details</summary>
        <div>
          {issue.headline && <strong>{issue.headline}</strong>}
          <p>{dates.join(' · ')}</p>
          {names.length ? <p>Filed by {names.join(', ')}</p> : null}
          {place && <Link to={path}>Read the whole issue →</Link>}
          <Link to={`/editions?paper=${encodeURIComponent(paper.profile)}`}>Every issue of {paper.title} →</Link>
        </div>
      </details>
    </div>
  );
}

function OtherPaper({ paper, issue, illustrated }) {
  const figure = coverFigure(issue);
  return (
    <Link className="stand__other" to={openPaper(paper)} data-noeis-item>
      {illustrated && <EditionCover paper={paper} issue={issue} />}
      <span>
        <strong>{paper.title}</strong>
        <span className="stand__issue">
          {hasNew(paper.issues) ? <b>New · </b> : null}
          {[issueName(paper, issue), updatedLine(issue), figure && `${figure.value} ${figure.label}`].filter(Boolean).join(' · ')}
        </span>
        {(issue.headline || issue.standfirst) && <span>{issue.headline || issue.standfirst}</span>}
      </span>
    </Link>
  );
}

export default function EditionNewsstand({ papers, paper, opened, resume }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [archive, setArchive] = useState(false);
  const explicit = Boolean(params.get('open'));
  const latest = latestOf(paper);
  const issue = opened[latest._id];
  const cover = issue || latest;
  const index = papers.indexOf(paper);
  const count = readingCount(cover);
  const sections = cover.sections?.length;
  const back = papers.some(row => row.issues.length > 1);
  useEffect(() => {
    if (!explicit && !archive) return;
    const close = event => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      if (archive) setArchive(false);
      else navigate('/editions');
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [navigate, explicit, archive]);
  return (
    <section className="stand" aria-label="Newsstand">
      <div className="stand__top">
        <h1 className="stand__mast">Newsstand</h1>
        <nav aria-label="Choose a paper">
          {back && <button type="button" aria-label="Back issues" aria-expanded={archive} onClick={() => setArchive(!archive)}>
            <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
              <path d="M2 3h16v4H2zM4 7v10h12V7M8 10h4" />
            </svg>
            <span>Back issues</span>
          </button>}
          <Link aria-label="Previous paper" to={openPaper(papers[(index + papers.length - 1) % papers.length])}>‹</Link>
          <span>{index + 1} / {papers.length}</span>
          <Link aria-label="Next paper" to={openPaper(papers[(index + 1) % papers.length])}>›</Link>
        </nav>
      </div>
      {archive && (
        <div className="stand__archive">
          {backIssuesOf(papers).map(({ paper: series, issue: older }) => (
            <Link key={older._id} to={editionIssuePath(older._id)}>
              <span>{windowLine(older)}</span>
              <strong>{older.headline || older.standfirst || series.title}</strong>
              <span>{series.title} · {issueName(series, older)}</span>
            </Link>
          ))}
        </div>
      )}
      <section key={latest._id} className="stand__spread" aria-label={`${paper.title}, opened`}>
        <div className="stand__cover-page">
          <Link className="stand__face" to={editionIssuePath(latest._id)}>
            <EditionCover paper={paper} issue={cover} />
            <span className="stand__caption">
              <span className="stand__issue">
                {hasNew(paper.issues) && <b>New · </b>}{issueName(paper, cover)}
              </span>
              <strong>{paper.title}</strong>
              {[count != null && plural(count, 'reading'), sections && plural(sections, 'section')].filter(Boolean).join(' · ')}
            </span>
          </Link>
          <IssueLinks issue={cover} paper={paper} resume={resume} />
        </div>
        <div className="stand__page">
          {issue ? <Contents issue={issue} /> : issue === null ? (
            <p role="alert">The magazine didn’t open. <Link to={editionIssuePath(latest._id)}>Try the whole issue</Link></p>
          ) : <p role="status">Opening this issue…</p>}
        </div>
        {issue && (
          <div className="stand__closing">
            <Revisit issue={issue} paper={paper} />
            <ClosingQuestion issue={issue} paper={paper} />
          </div>
        )}
      </section>
      <section className="stand__others" aria-label="Also on the stand">
        <h2>Also on the stand</h2>
        <div>
          {papers.filter(other => other !== paper).map((other, i) => (
            <OtherPaper key={other.profile} paper={other} issue={opened[latestOf(other)._id] || latestOf(other)} illustrated={i < 6} />
          ))}
        </div>
      </section>
    </section>
  );
}
