import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { getEdition } from '../../api/editions';
import { hasNew, issueLine, latestOf, WATCH_STATUS, watchThreads, windowLine } from '../../pages/editionModel';
import EditionFrontPage from './EditionFrontPage';
import EditionNewsstand from './EditionNewsstand';

const VIEWS = { front: 'Front page', stand: 'Newsstand', follow: 'Follow-ups' };

function FollowUps({ papers }) {
  const rows = papers.flatMap(paper => {
    const { open, settled } = watchThreads(paper.issues);
    return [...settled, ...open].map(thread => ({ ...thread, paper }));
  });
  const groups = [
    ['Answered', rows.filter(row => ['happened', 'dropped'].includes(row.status))],
    ['Still watching', rows.filter(row => ['open', 'not_yet'].includes(row.status))]
  ];
  return (
    <section className="stand-follow">
      <h1 className="stand__mast">What changed?</h1>
      {!rows.length && <p>When a paper names something to watch, you can follow the answers here across issues.</p>}
      {groups.map(([label, threads]) => threads.length ? (
        <section key={label}>
          <h2>{label}</h2>
          {threads.map(({ paper, since, watch, status, note }) => {
            const answer = status !== 'open' && paper.issues[paper.issues.indexOf(since) + 1];
            const link = issue => (
              <Link to={`/editions/${encodeURIComponent(issue._id)}`}>
                {issueLine({ ...issue, issueLabel: paper.issueLabel }) || windowLine(issue)}
              </Link>
            );
            return (
              <article key={`${paper.profile}:${watch}`}>
                <div>
                  <span className="press-label">{paper.title}</span>
                  <h3>{watch}</h3>
                </div>
                <p><b>{WATCH_STATUS[status]}</b>{note && ` · ${note}`}</p>
                <div>{link(since)}{answer && <> → {link(answer)}</>}</div>
              </article>
            );
          })}
        </section>
      ) : null)}
    </section>
  );
}

/* The answer to "anything for me?", in one line, by name and never by
   number. Unknown says nothing. */
const newsLine = (papers) => {
  const said = papers.filter(paper => hasNew(paper.issues) !== null);
  if (!said.length) return '';
  const fresh = said.filter(paper => hasNew(paper.issues)).map(paper => paper.title);
  return fresh.length ? `Something new in ${new Intl.ListFormat('en').format(fresh)}` : 'Every paper read';
};

// A closed cover needs no story text. Fetch only the magazine the reader picked.
const useNewest = (papers, magazine) => {
  const [fetched, setFetched] = useState(null);
  useEffect(() => {
    const closed = papers.map(latestOf).filter(issue =>
      !issue.items && (!issue.cover || issue.profile === magazine)
    );
    if (!closed.length) {
      setFetched(null);
      return undefined;
    }
    let active = true;
    Promise.all(closed.map(async ({ _id }) => [_id, await getEdition(_id).catch(() => null)]))
      .then(rows => {
        if (active) setFetched({ papers, magazine, issues: Object.fromEntries(rows) });
      });
    return () => { active = false; };
  }, [papers, magazine]);
  return useMemo(() => ({
    ...(fetched?.papers === papers && fetched.magazine === magazine && fetched.issues),
    ...Object.fromEntries(papers.map(latestOf).filter(issue => issue.items).map(issue => [issue._id, issue]))
  }), [papers, fetched, magazine]);
};

/**
 * Every paper you keep, read the way you choose: one front page set from all
 * of them, or a newsstand with each paper as a cover. The choice is yours and
 * is remembered on this device.
 */
export default function EditionStand({ papers, resume = null, view: chosen, setView }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  /* A magazine opened by link opens on the newsstand, whichever view is set. */
  const view = params.get('open') ? 'stand' : chosen || 'front';
  const opened = useNewest(papers, params.get('open'));
  const choose = (next) => {
    setView(next);
    if (params.get('open')) navigate('/editions');
  };
  const place = resume?.issueId && papers.some(paper => paper.issues.some(issue => issue._id === resume.issueId))
    ? `/editions/${encodeURIComponent(resume.issueId)}${resume.itemId ? `?item=${encodeURIComponent(resume.itemId)}` : ''}`
    : '';
  const news = newsLine(papers);
  return (
    <div className={`edition-stand edition-stand--${view}`}>
      <div className="edition-stand__bar">
        <div className="edition-stand__views" role="group" aria-label="Read your papers as">
          {Object.entries(VIEWS).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={view === key} onClick={() => choose(key)}>{label}</button>
          ))}
        </div>
        {place ? (
          <Link className="edition-stand__resume" to={place}>
            Back to where you stopped{resume.title ? <i>{resume.title}</i> : null}
          </Link>
        ) : null}
      </div>
      {view === 'follow' ? <FollowUps papers={papers} /> : view === 'stand'
        ? <EditionNewsstand papers={papers} opened={opened} />
        : <EditionFrontPage papers={papers} opened={opened} news={news} />}
    </div>
  );
}
