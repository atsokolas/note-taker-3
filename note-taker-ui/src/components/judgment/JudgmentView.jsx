import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Amendment from '../Amendment';
import {
  getJudgmentLibraryEvidence,
  getWikiPage,
  listReadingProposals,
  proposeJudgmentChange,
  resolveJudgmentChange,
  updateWikiPage
} from '../../api/wiki';
import {
  fileJudgmentEvidence,
  fileReadingProposal,
  recordJudgmentVerdict,
  setJudgmentResolution
} from '../../api/judgmentResolution';
import { useNoeisAgentSurface } from '../../agent/AgentRailContext';
import { rememberOpenedJudgment } from '../reader/folioModel';
import { buildPassagePath, buildSourceOriginPath, isLibraryHref, parseSourceOrigin } from '../../utils/sourceRoutes';
import useEvidenceReturnFocus from '../../hooks/useEvidenceReturnFocus';
import { buildJudgmentSurfaceDescriptor } from '../../pages/judgmentSurfaceModel';
import {
  CONFIDENCE,
  VERDICTS,
  acceptProposalIntoJudgment,
  formatLedgerDate,
  oneSentence,
  parkJudgment,
  projectView,
  resumeJudgment
} from '../../pages/judgmentModel';
import { savedOn } from '../../pages/welcomeModel';

// The View.
//
// One sentence, large. How long you have held it and how sure you are. The
// passages for it and against it, side by side. What would change your mind.
// A record of what happened. Two things you can do: revise it, or say how it
// turned out. Above the passages, a quiet line for each passage a newly saved
// source offered, until you file it or say it is not relevant; one that meets
// what you said would change your mind waits under that line instead. Below
// those, the passages you had already saved that bear on the sentence: the
// library is read against a view the moment it is held, not only when
// something new arrives.

const LIBRARY_PASSAGES = 3;

const UNDO_MS = 6000;

const messageOf = (failure, fallback) => failure?.response?.data?.error || failure?.message || fallback;
const evidenceId = (kind, id) => `judgment-${kind}-${id}`;

/* Undo, not confirm. The action happens at once; for six seconds a line in
   place offers it back. `settle` runs when the window closes unanswered —
   or when the page goes away first. */
export const useUndo = () => {
  const [pending, setPending] = useState(null);
  const pendingRef = useRef(null);
  const timer = useRef(0);

  const close = useCallback((run) => {
    window.clearTimeout(timer.current);
    const current = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    if (current) run(current);
  }, []);

  useEffect(() => () => {
    window.clearTimeout(timer.current);
    pendingRef.current?.settle?.();
  }, []);

  const offer = useCallback((next) => {
    close(previous => previous.settle?.());
    pendingRef.current = next;
    setPending(next);
    timer.current = window.setTimeout(() => close(current => current.settle?.()), UNDO_MS);
  }, [close]);

  const undo = useCallback(() => close(current => current.undo?.()), [close]);
  return { pending, offer, undo };
};

export const UndoLine = ({ pending, onUndo, at }) => (
  pending && pending.at === at ? (
    <p className="judgment-undo" role="status">
      {pending.label} <button type="button" onClick={onUndo}>Undo</button>
    </p>
  ) : null
);

const SourceLink = ({ href, focusId, origin, children }) => {
  if (!href) return <span>{children}</span>;
  if (href.startsWith('/')) {
    return <Link id={focusId} to={href} state={isLibraryHref(href) ? { evidenceOrigin: { to: origin, focusId } } : undefined}>
      {children}
    </Link>;
  }
  return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
};

const PassageColumn = ({ title, passages, origin }) => (
  <section className="judgment-column" aria-label={title}>
    <h2>{title}</h2>
    {passages.length ? (
      <ul>
        {passages.map(passage => {
          const label = passage.source || (passage.href ? 'Open source' : '');
          return <li key={passage.id}>
            <blockquote>{passage.text}</blockquote>
            {label || passage.at ? (
              <p className="judgment-column__cite">
                {label ? (
                  <SourceLink href={passage.href} focusId={evidenceId(title, passage.id)} origin={origin}>{label}</SourceLink>
                ) : null}
                {label && passage.at ? ' · ' : null}
                {passage.at ? <time dateTime={passage.at}>{formatLedgerDate(passage.at)}</time> : null}
              </p>
            ) : null}
          </li>;
        })}
      </ul>
    ) : <p className="judgment-quiet">Nothing yet.</p>}
  </section>
);

/* "Ben Carlson, Oct 1, argues against this:" and the passage, verbatim. A
   passage that meets a test says the words you wrote first. */
const ReadingLine = ({ proposal, origin, busy, onFile, onDismiss }) => {
  const { stance, author, publishedAt, articleId, falsifier } = proposal.provenance || {};
  const against = stance === 'challenge';
  const who = author || proposal.sourceLabel;
  const file = [
    { field: 'against', label: 'Add as “against”' },
    { field: 'why', label: 'Add as “for”' }
  ];
  return (
    <li className="judgment-reading__line">
      {falsifier ? <p>You said you’d change your mind if “{falsifier}”</p> : null}
      <p>
        <SourceLink href={buildPassagePath({ articleId, text: proposal.provenance?.after })} focusId={evidenceId('reading', proposal.id)} origin={origin}>
          {who || (articleId ? 'Open source' : null)}
        </SourceLink>
        {publishedAt ? `, ${formatLedgerDate(publishedAt)}` : ''}, {falsifier ? 'meets it' : `argues ${against ? 'against' : 'for'} this`}:
      </p>
      <blockquote>{proposal.provenance?.after}</blockquote>
      <span className="judgment-actions">
        {(against ? file : [...file].reverse()).map(option => (
          <button key={option.field} type="button" onClick={() => onFile(proposal, option.field)} disabled={busy}>
            {option.label}
          </button>
        ))}
        <button type="button" className="is-quiet" onClick={() => onDismiss(proposal)} disabled={busy}>Not relevant</button>
      </span>
    </li>
  );
};

/* A passage you had already saved, found by the words or meaning it shares
   with the view. Retrieval cannot tell which side it is on; you say. */
const LibraryLine = ({ candidate, origin, busy, onFile, onSetAside }) => {
  const href = buildSourceOriginPath(candidate.id, '', candidate.text);
  const who = candidate.sourceLabel || 'A source you saved';
  const when = savedOn(candidate.savedAt);
  return (
    <li className="judgment-reading__line">
      <p>
        <SourceLink href={href} focusId={evidenceId('library', candidate.id)} origin={origin}>{who}</SourceLink>
        {when ? `, ${when}` : ''}:
      </p>
      <blockquote>{candidate.text}</blockquote>
      <span className="judgment-actions">
        <button type="button" onClick={() => onFile(candidate, 'why')} disabled={busy}>Add as “for”</button>
        <button type="button" onClick={() => onFile(candidate, 'against')} disabled={busy}>Add as “against”</button>
        <button type="button" className="is-quiet" onClick={() => onSetAside(candidate)} disabled={busy}>Not about this</button>
      </span>
    </li>
  );
};

const toDateInput = (value) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
};

/* What would change my mind: one line, and an optional date by which to ask. */
const TheTest = ({ test, onSave, children }) => {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(test.text);
  const [by, setBy] = useState(toDateInput(test.by));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const open = () => {
    setText(test.text);
    setBy(toDateInput(test.by));
    setError('');
    setEditing(true);
  };

  const save = async (event) => {
    event.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await onSave({ criteria: text.trim(), horizonAt: by ? new Date(`${by}T12:00:00`).toISOString() : null });
      setEditing(false);
    } catch (failure) {
      setError(messageOf(failure, 'That did not save.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="judgment-test" aria-labelledby="judgment-test-title">
      <h2 id="judgment-test-title">What would change my mind</h2>
      {editing ? (
        <form className="judgment-test__form" onSubmit={save}>
          <input
            aria-label="In one line"
            value={text}
            autoFocus
            placeholder="Two quarters of falling renewals."
            onChange={event => setText(event.target.value)}
          />
          <label>
            By when <span className="judgment-quiet">(optional)</span>
            <input type="date" value={by} onChange={event => setBy(event.target.value)} />
          </label>
          <span className="judgment-actions">
            <button type="submit" disabled={busy || !text.trim()}>{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" className="is-quiet" onClick={() => setEditing(false)} disabled={busy}>Never mind</button>
          </span>
          {error ? <p className="judgment-error" role="alert">{error}</p> : null}
        </form>
      ) : (
        <button type="button" className={`judgment-test__line${test.text ? '' : ' is-empty'}`} onClick={open}>
          {test.text || 'Say what would change your mind.'}
          {test.text && test.by ? <span className="judgment-test__by"> By {formatLedgerDate(test.by)}.</span> : null}
        </button>
      )}
      {children}
    </section>
  );
};

const Record = ({ lines, origin }) => {
  const days = lines.map(line => new Date(line.at).toDateString());
  const count = new Map();
  days.forEach(day => count.set(day, (count.get(day) || 0) + 1));
  return (
    <ol className="judgment-record">
      {lines.map((line, index) => (
        <li key={line.id}>
          <time dateTime={line.at}>
            {formatLedgerDate(line.at)}
            {count.get(days[index]) > 1 && !/^\d{4}-\d{2}-\d{2}$/.test(line.at) ? (
              <span>{new Date(line.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span>
            ) : null}
          </time>
          <div>
            <span>{line.text}</span>
            {line.amendment?.before && line.amendment.after ? (
              <Amendment before={line.amendment.before} after={line.amendment.after}>
                {line.amendment.evidence ? (
                  <div className="judgment-amendment-source">
                    <small>Passage behind this change</small>
                    <blockquote>{line.amendment.evidence.text}</blockquote>
                    {line.amendment.evidence.href ? <SourceLink origin={origin} focusId={`amendment-${line.id}`} href={line.amendment.evidence.href}>
                      {line.amendment.evidence.source || 'Open source'}
                    </SourceLink> : null}
                  </div>
                ) : null}
              </Amendment>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
};

const JudgmentView = ({ pageId, initialPage = null }) => {
  const { pathname, search, state } = useLocation();
  const origin = pathname + search;
  const [page, setPage] = useState(initialPage);
  const [reading, setReading] = useState([]);
  const [library, setLibrary] = useState([]);
  const [loading, setLoading] = useState(!initialPage);
  const [error, setError] = useState('');
  const [revising, setRevising] = useState(false);
  const [draft, setDraft] = useState('');
  const [draftEvidence, setDraftEvidence] = useState('');
  // Unasked, a view that has come due opens on its question.
  const [resolving, setResolving] = useState(null);
  const [busy, setBusy] = useState(false);
  const { pending, offer, undo } = useUndo();
  const pageRef = useRef(page);
  pageRef.current = page;

  useEffect(() => { rememberOpenedJudgment(pageId); }, [pageId]);

  // Passages are read against the sentence and its test; when either changes,
  // the old readings go at once and only the latest list may bring any back.
  // A passage set aside stays aside while its undo is still on offer.
  const readingAsk = useRef(0);
  const dismissed = useRef(new Set());
  const rereadPassages = useCallback(() => {
    const ask = ++readingAsk.current;
    setReading([]);
    setLibrary([]);
    getJudgmentLibraryEvidence(pageId, { limit: LIBRARY_PASSAGES })
      .then(found => { if (ask === readingAsk.current) setLibrary(found.candidates); })
      .catch(() => {});
    return listReadingProposals(pageId)
      .then(rows => { if (ask === readingAsk.current) setReading(rows.filter(row => !dismissed.current.has(row.id))); })
      .catch(() => {});
  }, [pageId]);

  useEffect(() => {
    let cancelled = false;
    getWikiPage(pageId, { reader: 1 })
      .then(loaded => { if (!cancelled) setPage(loaded); })
      .catch(failure => { if (!cancelled) setError(messageOf(failure, 'Could not open this view.')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    rereadPassages();
    return () => { cancelled = true; readingAsk.current += 1; };
  }, [pageId, rereadPassages]);

  const view = useMemo(() => (page ? projectView(page) : null), [page]);
  const returnId = state?.evidenceFocusId;
  const waitingForSource = [['reading', reading], ['library', library]].some(([kind, rows]) => (
    returnId?.startsWith(evidenceId(kind, '')) && !rows.some(row => evidenceId(kind, row.id) === returnId)
  ));
  useEvidenceReturnFocus(Boolean(view) && !waitingForSource);
  const mergeJudgment = useCallback((judgment) => {
    if (judgment) setPage(current => ({ ...current, judgment }));
  }, []);

  /* The page shows the write before the server answers; a write that does not
     land puts the page back and says so. */
  const commit = useCallback(async (judgment) => {
    const before = pageRef.current?.judgment;
    setError('');
    mergeJudgment(judgment);
    try {
      const saved = await updateWikiPage(pageId, { judgment });
      if (saved?.judgment) mergeJudgment(saved.judgment);
    } catch (failure) {
      mergeJudgment(before);
      setError(messageOf(failure, 'That did not save.'));
      throw failure;
    }
  }, [mergeJudgment, pageId]);

  const run = useCallback(async (action) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (failure) {
      setError(messageOf(failure, 'That did not save.'));
    } finally {
      setBusy(false);
    }
  }, [busy]);

  const choose = (value) => commit({ ...pageRef.current.judgment, confidence: value }).catch(() => {});

  const revise = (event) => {
    event.preventDefault();
    const next = oneSentence(draft);
    if (!next || next === view.claim) {
      setRevising(false);
      return;
    }
    run(async () => {
      const proposal = await proposeJudgmentChange(pageId, next, draftEvidence);
      const resolved = await resolveJudgmentChange(pageId, proposal.id, 'accept');
      if (resolved?.page) setPage(resolved.page);
      setRevising(false);
      rereadPassages();
    });
  };

  const resolve = (result) => run(async () => {
    const saved = await recordJudgmentVerdict({ pageId, expectedClaim: view.claim, result });
    mergeJudgment(saved.judgment);
    setResolving(false);
  });

  const saveTest = async ({ criteria, horizonAt }) => {
    const saved = await setJudgmentResolution({ pageId, expectedClaim: view.claim, criteria, horizonAt });
    mergeJudgment(saved.judgment);
    rereadPassages();
  };

  const setAside = () => run(async () => {
    await commit(parkJudgment(pageRef.current));
    offer({
      at: 'record',
      label: 'Set aside.',
      undo: () => commit(resumeJudgment(pageRef.current)).catch(() => {})
    });
  });
  const pickUp = () => run(() => commit(resumeJudgment(pageRef.current)));
  /* A changed mind, made public: the old sentence struck, the new one, and the
     passage it met, on the view's public page. */
  const share = shared => run(async () => {
    const saved = await updateWikiPage(pageId, { visibility: shared ? 'shared' : 'private' });
    setPage(current => ({ ...current, visibility: saved?.visibility || current.visibility }));
  });

  const fileReading = (proposal, field) => run(async () => {
    await fileReadingProposal({ pageId, proposalId: proposal.id, field });
    setReading(rows => rows.filter(row => row.id !== proposal.id));
    setPage(await getWikiPage(pageId, { reader: 1 }));
  });

  const fileLibrary = (candidate, field) => run(async () => {
    const { articleId, highlightId } = parseSourceOrigin(candidate.id);
    const saved = await fileJudgmentEvidence({
      pageId,
      expectedClaim: view.claim,
      field,
      articleId,
      highlightId,
      quote: candidate.text
    });
    mergeJudgment(saved?.judgment);
    setLibrary(rows => rows.filter(row => row.id !== candidate.id));
  });

  const setLibraryAside = (candidate) => run(async () => {
    const judgment = pageRef.current.judgment || {};
    await commit({ ...judgment, notAboutIds: [...(judgment.notAboutIds || []), candidate.id] });
    setLibrary(rows => rows.filter(row => row.id !== candidate.id));
  });

  const dismissReading = (proposal) => {
    dismissed.current.add(proposal.id);
    setReading(rows => rows.filter(row => row.id !== proposal.id));
    // Taken back, the passage returns only if it still reads against the view.
    const putBack = () => {
      dismissed.current.delete(proposal.id);
      rereadPassages();
    };
    offer({
      at: proposal.provenance?.falsifier ? 'test' : 'reading',
      label: 'Not relevant.',
      undo: putBack,
      settle: () => resolveJudgmentChange(pageId, proposal.id, 'reject')
        .then(resolved => mergeJudgment(resolved?.page?.judgment))
        .catch(failure => {
          putBack();
          setError(messageOf(failure, 'That did not save.'));
        })
    });
  };

  useNoeisAgentSurface(
    'agent-surface.judgment',
    buildJudgmentSurfaceDescriptor({ page, pageId }),
    { subject: view?.claim || '' },
    { onAccept: (proposal, field) => commit(acceptProposalIntoJudgment(pageRef.current, proposal, field)) }
  );

  const readingLines = (rows, at) => (
    <>
      <ul>
        {rows.map(proposal => (
          <ReadingLine key={proposal.id} proposal={proposal} origin={origin} busy={busy} onFile={fileReading} onDismiss={dismissReading} />
        ))}
      </ul>
      <UndoLine pending={pending} onUndo={undo} at={at} />
    </>
  );
  const met = reading.filter(proposal => proposal.provenance?.falsifier);
  const offered = reading.filter(proposal => !proposal.provenance?.falsifier);

  if (loading) {
    return <main className="judgment" aria-busy="true"><p className="judgment-quiet" role="status">Opening the view…</p></main>;
  }

  if (!view?.claim) {
    return (
      <main className="judgment">
        <Link className="judgment-back" to="/judgment">← Views</Link>
        <p className="judgment-quiet">{error || 'There is no view on this page.'}</p>
      </main>
    );
  }

  return (
    <main className="judgment judgment-view" aria-labelledby="judgment-sentence">
      <Link className="judgment-back" to="/judgment">← Views</Link>

      <header className="judgment-view__head">
        {revising ? (
          <form className="judgment-view__revise" onSubmit={revise}>
            <textarea
              id="judgment-sentence"
              aria-label="The view, revised"
              className="judgment-view__sentence"
              rows={2}
              value={draft}
              autoFocus
              onChange={event => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) revise(event);
                if (event.key === 'Escape') setRevising(false);
              }}
            />
            {['why', 'against'].some(field => page.judgment?.[field]?.some(line => line.text && line.reasonId)) ? (
              <label className="judgment-amendment-pick">Passage behind this change
                <select value={draftEvidence} onChange={event => setDraftEvidence(event.target.value)}>
                  <option value="">Choose a filed passage (optional)</option>
                  {['why', 'against'].flatMap(field => (page.judgment?.[field] || []).filter(line => line.text && line.reasonId).map(line => (
                    <option key={`${field}:${line.reasonId}`} value={`${field}:${line.reasonId}`}>
                      {line.sourceLabel ? `${line.sourceLabel} · ` : ''}{line.text.slice(0, 95)}
                    </option>
                  )))}
                </select>
              </label>
            ) : null}
            <span className="judgment-actions">
              <button type="submit" disabled={busy || !oneSentence(draft)}>{busy ? 'Holding it…' : 'Hold this instead'}</button>
              <button type="button" className="is-quiet" onClick={() => setRevising(false)} disabled={busy}>Never mind</button>
            </span>
          </form>
        ) : (
          <h1 id="judgment-sentence" className="judgment-view__sentence">{view.claim}</h1>
        )}
        <div className="judgment-view__standing">
          <span>{view.parked ? 'Set aside' : view.heldSince ? `Held since ${formatLedgerDate(view.heldSince)}` : 'Held'}</span>
          <p role="status">
            <span>{view.shared ? 'Shared by link' : 'Private view'}</span>
            {view.resolved ? <span>Verdict recorded: {view.resolved}</span> : null}
          </p>
        </div>
        <div className="judgment-view__sure" role="group" aria-label="How sure you are">
          {CONFIDENCE.map(option => (
            <button
              key={option.word}
              type="button"
              aria-pressed={view.confidence === option.word}
              onClick={() => choose(option.value)}
            >
              {option.word}
            </button>
          ))}
        </div>
      </header>

      {offered.length || pending?.at === 'reading' ? (
        <section className="judgment-reading" aria-label="From your reading">
          {readingLines(offered, 'reading')}
        </section>
      ) : null}

      {library.length ? (
        <section className="judgment-reading" aria-labelledby="judgment-library-title">
          <h2 id="judgment-library-title">Already in your library</h2>
          <ul>
            {library.map(candidate => (
              <LibraryLine
                key={candidate.id}
                candidate={candidate}
                origin={origin}
                busy={busy}
                onFile={fileLibrary}
                onSetAside={setLibraryAside}
              />
            ))}
          </ul>
        </section>
      ) : null}

      <div className="judgment-view__columns">
        <PassageColumn title="For" passages={view.forPassages} origin={origin} />
        <PassageColumn title="Against" passages={view.againstPassages} origin={origin} />
      </div>

      <TheTest key={`${view.test.text}:${view.test.by}`} test={view.test} onSave={saveTest}>
        {met.length || pending?.at === 'test' ? (
          <section className="judgment-reading judgment-test__met" aria-label="A source meets it">
            {readingLines(met, 'test')}
          </section>
        ) : null}
      </TheTest>

      <section className="judgment-view__record" aria-labelledby="judgment-record-title">
        <h2 id="judgment-record-title">Record</h2>
        <Record lines={view.record} origin={origin} />
        <UndoLine pending={pending} onUndo={undo} at="record" />
        {pending?.at === 'record' ? null : (
          <p className="judgment-view__record-foot">
            {view.parked
              ? <button type="button" onClick={pickUp} disabled={busy}>Pick it back up</button>
              : <button type="button" onClick={setAside} disabled={busy}>Set aside</button>}
          </p>
        )}
      </section>

      {resolving ?? view.due ? (
        <div className="judgment-view__resolve" role="group" aria-label="How it turned out">
          <span>{view.due ? `You said you would know by ${formatLedgerDate(view.test.by)}. ` : ''}Did it hold up?</span>
          {VERDICTS.map(option => (
            <button key={option.result} type="button" onClick={() => resolve(option.result)} disabled={busy}>
              {option.word}
            </button>
          ))}
          <button type="button" className="is-quiet" onClick={() => setResolving(false)} disabled={busy}>Too early to say</button>
        </div>
      ) : (
        <div className="judgment-view__actions">
          <button type="button" onClick={() => { setDraft(view.claim); setDraftEvidence(''); setRevising(true); }} disabled={busy || revising}>Revise</button>
          <button type="button" onClick={() => setResolving(true)} disabled={busy}>Resolve</button>
        </div>
      )}

      {view.shared || view.revised || page.judgment?.resolutionCriteria?.trim() ? (
        <section className="judgment-view__sharing" aria-labelledby="judgment-sharing-title">
          <h2 id="judgment-sharing-title">Sharing</h2>
          <p id="judgment-sharing-audience">{view.shared ? 'Anyone with the link can open this Wiki page.' : 'Sharing makes this Wiki page, its public sources, your test and recorded verdicts available to anyone with the link.'}</p>
          <div className="judgment-view__record-foot">
            {view.shared ? (
              <a href={`/share/wiki/${encodeURIComponent(pageId)}`} target="_blank" rel="noopener noreferrer">Public page</a>
            ) : null}
            <button type="button" onClick={() => share(!view.shared)} aria-describedby="judgment-sharing-audience" disabled={busy}>
              {view.shared ? 'Stop sharing' : view.revised ? 'Share how this changed' : 'Share this view'}
            </button>
          </div>
        </section>
      ) : null}

      {error ? <p className="judgment-error" role="alert">{error}</p> : null}
    </main>
  );
};

export default JudgmentView;
