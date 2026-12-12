import EditionPrint from './EditionPrint';
import { BACK_ISSUES } from './editionPages';
import React, { useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { costLine, coverFigure, frontPage, headlineOf, hasNew, issueLine, latestOf, sourcePath, updatedLine, windowLine } from '../../pages/editionModel';
import { LeadReading, SourceLink, Why } from './EditionLayer';

/* Each paper wears its own cover, in the house's own inks. */
const COVERS = ['ink', 'thread', 'living', 'slate', 'danger'];

const issueName = (paper, issue) => issueLine({ ...issue, issueLabel: paper.issueLabel }) || windowLine(issue);
const inkOf = (papers, paper) => COVERS[papers.indexOf(paper) % COVERS.length];
const findingPath = (issue, item) => sourcePath(issue._id, item.itemId);

/* A paper's newest issue, facing out: its strongest figure, its headline,
   and "New" ahead of its date when you have not read it. */
function Cover({ papers, paper, opened, open = false }) {
  const latest = latestOf(paper);
  const figure = coverFigure(opened[latest._id] || latest);
  const face = (
    <>
      <span className="stand__issue">
        {hasNew(paper.issues) ? <b>New · </b> : null}{[issueName(paper, latest), updatedLine(latest)].filter(Boolean).join(' · ')}
      </span>
      <span className="stand__title">{paper.title}</span>
      <EditionPrint profile={paper.title} number={latest.number} />
      {figure ? (
        <span className="stand__figure">
          {figure.value}
          <small>{figure.label}</small>
        </span>
      ) : null}
      {latest.headline || latest.standfirst ? <span className="stand__line">{latest.headline || latest.standfirst}</span> : null}
    </>
  );
  const className = `stand__cover stand__cover--${inkOf(papers, paper)}${open ? ' is-open' : ''}`;
  return open
    ? <div className={className}>{face}</div>
    : <Link className={className} data-noeis-item to={`/editions?open=${encodeURIComponent(paper.profile)}`}>{face}</Link>;
}

/**
 * A magazine, opened: the cover on the left page; on the right, what is in
 * the issue and its feature, the finding with the most you can check. Esc,
 * or the way back, returns it to the rack.
 */
function Spread({ papers, paper, opened }) {
  const navigate = useNavigate();
  const issue = opened[latestOf(paper)._id];
  const { lead } = frontPage([paper], opened);
  useEffect(() => {
    const close = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      navigate('/editions');
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [navigate]);
  return (
    <section className="stand__spread" aria-label={`${paper.title}, opened`}>
      <nav className="stand__spread-nav">
        <Link to="/editions">← Back to the stand</Link>
        <Link to={`/editions?paper=${encodeURIComponent(paper.profile)}`}>Every issue of {paper.title} →</Link>
      </nav>
      <div className="stand__pages">
        <Cover papers={papers} paper={paper} opened={opened} open />
        <div className="stand__page">
          {issue?.items?.length ? (
            <>
              <h2 className="stand__contents-head">In this issue <span>{[updatedLine(issue), costLine(issue.items)].filter(Boolean).join(' · ')}</span></h2>
              <ol className="stand__contents">
                {issue.items.map((item, index) => (
                  <li key={item.itemId}>
                    <span className="stand__number">{String(index + 1).padStart(2, '0')}</span>
                    <Link to={findingPath(issue, item)}>{headlineOf(item)}</Link>
                    <SourceLink item={item} editionId={issue._id} />
                    <Why item={item} brief />
                  </li>
                ))}
              </ol>
              {lead ? (
                <article className="stand__feature">
                  <span className="front-kicker">The feature</span>
                  <h3><Link to={findingPath(issue, lead.item)}>{headlineOf(lead.item)}</Link></h3>
                  <LeadReading issue={issue} item={lead.item} />
                </article>
              ) : null}
            </>
          ) : issue === null ? (
            <p role="alert">The magazine didn’t open. <Link to={'/editions/' + encodeURIComponent(latestOf(paper)._id)}>Try the whole issue</Link></p>
          ) : (
            <p className="front__empty">{issue ? 'There are no findings in this issue.' : 'Opening this issue…'}</p>
          )}
          {issue && <Link className="front__more" to={`/editions/${encodeURIComponent(issue._id)}`}>Read the whole issue →</Link>}
        </div>
      </div>
    </section>
  );
}

/**
 * The newsstand: every paper you keep as a magazine on a rack, its newest
 * issue facing out. Pick one up and it opens; older issues stand below as
 * spines.
 */
export default function EditionNewsstand({ papers, opened }) {
  const [params] = useSearchParams();
  const open = papers.find(paper => paper.profile === params.get('open'));
  if (open) return <Spread papers={papers} paper={open} opened={opened} />;
  const backIssues = papers
    .flatMap(paper => paper.issues.slice(0, -1).map(issue => ({ paper, issue })))
    .sort((left, right) => Date.parse(right.issue.windowStart) - Date.parse(left.issue.windowStart))
    .slice(0, BACK_ISSUES);
  return (
    <section className="stand" aria-label="Newsstand">
      <h1 className="stand__mast">Newsstand</h1>
      <div className="stand__rack">
        {papers.map(paper => <Cover key={paper.profile} papers={papers} paper={paper} opened={opened} />)}
      </div>

      {backIssues.length ? (
        <>
          <h2 className="stand__back">Back issues</h2>
          <div className="stand__archive">
            {backIssues.map(({ paper, issue }) => (
              <Link key={issue._id} to={`/editions/${encodeURIComponent(issue._id)}`}>
                <span>{windowLine(issue)}</span>
                <strong>{issue.headline || issue.standfirst || paper.title}</strong>
                <span>{paper.title} · {issueName(paper, issue)}</span>
              </Link>
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}
