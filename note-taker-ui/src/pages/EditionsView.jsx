import { useFirstContent } from '../navigation/firstContent';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { backIssuesOf } from '../components/editions/editionPages';
import EditionPowerThrough from '../components/editions/EditionPowerThrough';
import EditionReading from '../components/editions/EditionReading';
import useEditionIssue from '../components/editions/useEditionIssue';
import EditionRun from '../components/editions/EditionRun';
import EditionStand from '../components/editions/EditionStand';
import EditionZoom from '../components/editions/EditionZoom';
import UnderneathIssues from '../components/editions/UnderneathIssues';
import { editionIssuePath, findingHash, useEdition, readingPosition } from '../components/editions/editionReadingState';
import { useNoeisAgentSurface } from '../agent/AgentRailContext';
import EditionPress from '../components/editions/EditionPress';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { hasUsableStoredToken } from '../api';
import { COVER_SNAPSHOT, forgetCovers, getEditionScope, getTokenFingerprint } from '../system/authScopedSnapshotCache';
import { byPaper, coverPreview, hasNew, issueLine, latestOf, windowLine } from './editionModel';
import '../styles/edition-reading.css';

// A full run, a single paper and a selected magazine always wait for their own read.
const previousCovers = () => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(COVER_SNAPSHOT));
    if (!saved) return null;
    if (hasUsableStoredToken() && saved.owner === getTokenFingerprint() && Date.now() < saved.expiresAt) {
      const papers = byPaper(saved.rows);
      if (papers.length > 1 && papers.every(paper => Array.isArray(latestOf(paper).cover))) {
        return { scope: getEditionScope(), rows: saved.rows };
      }
    }
  } catch (_) { /* A blocked or damaged copy costs only the preview. */ }
  forgetCovers();
  return null;
};

/* A path with only the parameters that say something. */
const at = (path, params = {}) => {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString();
  return query ? `${path}?${query}` : path;
};

/**
 * Editions, as one continuous zoom.
 *
 *   Your papers  /editions                      every paper you keep
 *   A paper      /editions?paper=…              one paper's run
 *   An issue     /editions/:id                  an issue
 *   A finding    /editions/:id?item=…           one finding, on its own
 *   The source   /editions/:id?item=…&source=1  the source it rests on
 *
 * ?by= narrows an issue to one agent's hand; ?power=1 reads what is new, one
 * finding at a time. With one paper, the stand is that paper's run.
 */
export default function EditionsView({ id, editions: live, feature, rememberIssue, revision, expiresAt, error, view, setView }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [last] = useEdition('last', 'place');
  const resume = id ? null : last;

  const item = params.get('item') || '';
  const by = params.get('by') || '';
  const scope = params.get('paper') || '';
  const powering = params.get('power') === '1';
  const index = !id && !powering && !scope && !params.get('open');
  const rack = index && view === 'stand';
  const [preview, setPreview] = useState(() => rack && !live ? previousCovers() : null);
  const editions = live || (index && preview && preview.scope === revision ? preview.rows : null);
  const listed = id && (feature?._id === id ? feature : editions?.find(row => row._id === id));
  const reader = useEditionIssue(powering ? null : id, listed, item);
  useFirstContent(id && !powering ? reader.edition || reader.error : editions || error);
  // A direct issue can arrive before the stand, or be older than its limit.
  const issue = id ? reader.edition || listed || { _id: id } : null;
  const extra = !listed && reader.edition;
  const papers = useMemo(() => byPaper(extra ? [...(editions || []), extra] : editions), [editions, extra]);
  useEffect(() => {
    if (!live) return;
    setPreview(null);
    if (!rack || Date.now() >= expiresAt || papers.length < 2 || revision !== getEditionScope()) return;
    try {
      if (!hasUsableStoredToken()) return;
      const back = backIssuesOf(papers);
      const snapshot = {
        owner: getTokenFingerprint(), expiresAt,
        rows: [
          ...papers.map(paper => ({ ...coverPreview(latestOf(paper)), newCount: Number(hasNew(paper.issues)) })),
          ...back.map(({ issue }) => coverPreview(issue, true))
        ]
      };
      sessionStorage.setItem(COVER_SNAPSHOT, JSON.stringify(snapshot));
    } catch (_) { forgetCovers(); }
  }, [rack, live, expiresAt, papers, revision]);
  const paper = id
    ? papers.find(row => row.issues.some(issue => issue._id === id))
    : papers.find(row => row.profile === scope) || (papers.length === 1 && !powering ? papers[0] : null);
  const level = id ? (item ? (params.get('source') === '1' ? 0 : 1) : 2) : paper ? 3 : 4;
  useDocumentTitle(issue?.headline || paper?.title, 'Editions');
  const stand = papers.length > 1 ? '/editions' : null;

  const issuePath = id ? editionIssuePath(id) : '';
  const overview = `${at(issuePath, { by })}${item ? findingHash(item) : ''}`;
  const paperPath = paper ? at('/editions', { paper: paper.profile }) : '/editions';
  const news = hasNew(paper ? paper.issues : papers.flatMap(row => row.issues));
  const powerPath = news ? at('/editions', { power: '1', paper: paper?.profile, by }) : '';

  const rungs = [
    { label: 'Your papers', to: stand },
    { label: paper?.title || 'A paper', to: paper ? paperPath : null },
    { label: (id && issueLine({ ...issue, issueLabel: paper?.issueLabel })) || (id && windowLine(issue)) || 'An issue', to: id ? overview : null },
    { label: 'A finding', to: item ? at(issuePath, { item, by }) : null },
    { label: 'The source', to: null }
  ];

  /* The Partner reads the issue on the page: its name, and what it found. */
  useNoeisAgentSurface('agent-surface.editions', {
    room: 'editions',
    objectType: id ? 'edition' : 'editions',
    objectId: id || 'editions',
    title: id ? [paper?.title, rungs[2].label].filter(Boolean).join(' · ') : 'Your papers'
  }, {
    summary: (issue?.items || []).slice(0, 4).map(row => row.plain || row.finding || row.title).filter(Boolean).join(' ')
  });

  /* Closer, from an issue, is the finding you are reading. */
  const intoReading = () => {
    const finding = readingPosition(document.querySelector('[data-testid="edition-read"]'));
    if (finding) navigate(at(issuePath, { item: finding.dataset.readingItem, by }));
  };
  const firstPaper = papers.find(row => hasNew(row.issues)) || papers[0];
  const zoom = {
    4: { out: null, into: firstPaper ? at('/editions', { paper: firstPaper.profile }) : null },
    3: { out: stand, into: paper ? editionIssuePath(paper.issues[paper.current]._id) : null },
    2: { out: paperPath, into: intoReading },
    1: { out: overview, into: at(issuePath, { item, by, source: '1' }) },
    0: { out: at(issuePath, { item, by }), into: null }
  }[level];

  if (powering) {
    const back = scope ? at('/editions', { paper: scope }) : '/editions';
    return (
      <div className="edition-reading edition-reading--power" data-testid="editions-stand">
        <EditionZoom rungs={[{ label: 'Your papers', to: '/editions' }, { label: 'Power through' }]} at={1} out={back} />
        <EditionPowerThrough
          key={`${scope}:${by}`}
          papers={papers}
          paper={scope}
          by={by}
          onScope={next => navigate(at('/editions', { power: '1', paper: scope, by, ...next }), { replace: true })}
          onClose={() => navigate(back)}
        />
      </div>
    );
  }

  const onStand = level === 4 && papers.length > 0;
  const tools = (
    <>
      {level === 4 && editions?.length === 0 ? null : <EditionZoom rungs={rungs} at={4 - level} power={powerPath} {...zoom} />}
      {level >= 3 && editions && <EditionPress papers={papers} />}
    </>
  );

  return (
    <div className={`edition-reading${level >= 3 ? ' edition-reading--index' : ''}`} data-testid="editions-stand">
      {!onStand && tools}
      <div className="edition-reading__page">
        {!id && error ? <p role="alert">{rack && editions ? 'These covers may be out of date. Your papers couldn’t refresh.' : error}</p> : null}
        {!id && !editions && !error ? <p role="status">Opening your papers…</p> : null}
        {onStand && (
          <EditionStand tools={tools} preview={!live} papers={papers} resume={resume} view={live ? view : 'stand'}
            setView={setView} feature={feature} rememberIssue={rememberIssue} />
        )}
        {level === 3 ? <EditionRun paper={paper} resume={resume} /> : null}
        {level >= 3 && editions ? <UnderneathIssues /> : null}
        {issue ? (
          <EditionReading
            issue={issue}
            reader={reader}
            paper={paper}
            overview={overview}
            focusItem={item}
            focusSection={params.get('section') || ''}
            source={level === 0}
            by={by}
            onItem={(itemId, extra, how) => navigate(at(issuePath, { item: itemId, by, ...extra }), how)}
            onBy={hand => navigate(at(issuePath, { item, by: hand }), { replace: true })}
          />
        ) : null}
      </div>
    </div>
  );
}
