import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { createEditionProfile, listEditionProfiles } from '../../api/editions';
import EditionPrint from './EditionPrint';

const sections = [
  { key: 'changes', label: 'What changed' },
  { key: 'counterevidence', label: 'The case against' },
  { key: 'watch', label: 'Worth watching' }
];

const newProfileKey = () => {
  const words = window.crypto.getRandomValues(new Uint32Array(4));
  return 'paper_' + Array.from(words, word => word.toString(16).padStart(8, '0')).join('');
};

const briefFor = paper => [
  `Research “${paper.title}” for the current issue of my ${paper.cadence} paper in Noeis.`,
  `Use list_edition_profiles and list_editions to check the sections and current dates for profile ${paper.key}. In followUps, repeat the previous watch question exactly and explain what changed. Only include material changes.`,
  'If the current issue already exists, append with file_edition_items. Never replace an existing issue. For a new issue with findings, use create_edition with a headline, a short standfirst tying the selections together and one concrete closing question in watchNext. If unsure, use file_edition_items.',
  'For every link, give a one-sentence summary in plain. In why, name something I already saved or wrote by its exact title in quotation marks, and say what this adds to it or cuts against. Never restate the finding. Link the original source, quote the exact passage, explain why it matters and say what it cannot establish. Look for evidence against the leading view. Skip repeats and report checked sections using file_edition_items if nothing qualifies. Keep the issue private.'
].join('\n\n');

function Brief({ paper, onClose }) {
  const [state, setState] = useState('');
  const field = useRef(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(field.current.value);
      setState('copied');
    } catch {
      field.current.focus();
      field.current.select();
      setState('manual');
    }
  };
  return (
    <div className="press-form">
      <p className="press-label">Your {paper.cadence} paper</p>
      <h2>{paper.title}</h2>
      <p>Give this brief to an agent with write access to Noeis. Issues appear here when the agent files its research.</p>
      <textarea ref={field} aria-label="Agent brief" readOnly value={briefFor(paper)} rows="5" />
      <div className="press-actions">
        <button type="button" className="press-cta" onClick={copy}>{state === 'copied' ? 'Copied ✓' : 'Copy brief'}</button>
        <Link to="/connections#agents">Connect an agent</Link>
        <button type="button" onClick={onClose}>Done</button>
      </div>
      <p role="status" className="press-note">
        {state === 'manual' ? 'Select and copy the brief above.' : state === 'copied'
          ? 'Paste it into your agent to get started.' : 'For recurring delivery, schedule the brief in your agent.'}
      </p>
    </div>
  );
}

function Compose({ profiles, onSaved, onCancel, onTitle }) {
  const [title, setTitle] = useState('');
  const [cadence, setCadence] = useState('weekly');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const key = useRef('');
  const submit = async event => {
    event.preventDefault();
    const name = title.trim();
    if (!name || saving) return;
    if (profiles.some(row => row.title?.trim().toLowerCase() === name.toLowerCase())) {
      setError('You already have a paper with that name. Choose a different title.');
      return;
    }
    // The profile API upserts by key. Never derive it from the reader’s title
    // or reuse an existing topic. A retry of this submission keeps its key.
    setSaving(true);
    try {
      if (!key.current) key.current = newProfileKey();
      const paper = await createEditionProfile({ key: key.current, title: name, cadence, sections });
      onSaved(paper);
    } catch {
      setError('Couldn’t confirm that your paper was saved. Try again.');
      setSaving(false);
    }
  };
  return (
    <form className="press-form" onSubmit={submit}>
      <label className="press-topic">
        <span>What do you want to follow?</span>
        <input type="text" value={title} required maxLength={100} disabled={saving}
          placeholder="The return of night trains"
          onChange={event => {
            const value = event.target.value;
            setError('');
            key.current = '';
            setTitle(value);
            onTitle(value.trim());
          }} />
      </label>
      <fieldset>
        <legend>Issue frequency</legend>
        {['daily', 'weekly', 'monthly'].map(value => (
          <label key={value}>
            <input type="radio" name="cadence" value={value} checked={value === cadence} disabled={saving} onChange={() => setCadence(value)} />
            <span>{value}</span>
          </label>
        ))}
      </fieldset>
      <div className="press-actions">
        <button type="submit" className="press-cta" disabled={!title.trim() || saving}>
          {saving ? 'Creating…' : 'Create paper →'}
        </button>
        {onCancel ? <button type="button" onClick={onCancel} disabled={saving}>Cancel</button> : <Link to="/connections#agents">Connect an agent</Link>}
      </div>
      <p className="press-note">You’ll get a brief to give your agent. Nothing is sent automatically.</p>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

/* A self-contained, fictional example with its own evidence. As soon as the
   reader supplies a title, show their cover proof instead of sample claims. */
function Proof({ title, columns = sections }) {
  const [inside, setInside] = useState(false);
  const open = !title && inside;
  return (
    <aside className="press-proof" aria-label={title ? 'Cover preview' : 'Sample issue'}>
      <div className="press-proof__sheet">
        <div className="press-proof__folio"><span>Noeis</span><span>{title ? 'Cover preview' : 'Fictional sample'}</span><span>№ 01</span></div>
        {open ? (
          <div className="press-proof__inside">
            <h3>Sold out, with fewer passengers.</h3>
            <p>The night train filled every berth in June. It also ran with one less carriage.</p>
            <p className="press-label">From the operator’s log</p>
            <blockquote>May · 180 of 200 berths sold<br />June · 160 of 160 berths sold</blockquote>
            <p><b>What’s missing?</b> The log doesn’t count people who tried to book after the train sold out.</p>
            <p><b>Next issue</b> Check the waitlist when the carriage returns.</p>
          </div>
        ) : (
          <>
            <h3 className={title.length > 32 ? 'is-long' : ''}>{title || 'Night Trains'}</h3>
            <EditionPrint profile={title || 'weekend'} />
            {title ? <p className="press-proof__sections">{columns.map(section => section.label).join('  ·  ')}</p> : (
              <>
                <div className="press-label">An example finding</div>
                <p className="press-proof__headline">Sold out, with fewer passengers.</p>
              </>
            )}
          </>
        )}
        {!title && (
          <button type="button" className="press-proof__turn" onClick={() => setInside(!inside)} aria-expanded={open}>
            {open ? '← Back to cover' : 'Read the sample →'}
          </button>
        )}
      </div>
    </aside>
  );
}

export default function EditionPress({ papers }) {
  const [profiles, setProfiles] = useState(null);
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState(null);
  const [title, setTitle] = useState('');
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const focus = useRef(null);
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const rows = await listEditionProfiles();
        if (active) setProfiles(rows || []);
      } catch {
        if (active) setUnavailable(true);
      }
    };
    load();
    return () => { active = false; };
  }, [attempt]);
  if (unavailable) {
    return (
      <div role="alert" className="press-toolbar">
        Couldn’t load your paper briefs.
        <button type="button" onClick={() => { setUnavailable(false); setAttempt(value => value + 1); }}>Try again</button>
      </div>
    );
  }
  if (!profiles) return papers.length ? null : <p role="status">Opening your briefs…</p>;
  const first = !papers.length && !profiles.length;
  const waiting = !papers.length && profiles.length > 0;
  const show = first || creating || selected;
  const select = (paper = null) => {
    setCreating(!paper);
    setSelected(paper);
    setTitle('');
    window.requestAnimationFrame(() => focus.current?.focus());
  };
  const done = () => { setCreating(false); setSelected(null); setTitle(''); };
  return (
    <section className="edition-press" aria-label="Create and manage papers">
      {waiting && !show && (
        <header className="press-pending">
          <h1 className="stand__mast">Your papers</h1>
          <p>Send a brief to your connected agent. The first issue will appear here when your agent files its research.</p>
        </header>
      )}
      {!show ? (
        <div className="press-toolbar">
          {!!profiles.length && (
            <details open={waiting} className="press-pending__list">
              <summary>Paper briefs ({profiles.length})</summary>
              {profiles.map(row => (
                <button key={row.key} type="button" onClick={() => select(row)}>
                  {row.title} · View brief
                </button>
              ))}
            </details>
          )}
          <button type="button" className="press-add" onClick={() => select()}>+ New paper</button>
        </div>
      ) : (
        <div className="press-start">
          <div className="press-start__copy" tabIndex={-1} ref={focus}>
            {selected ? (
              <Brief paper={selected} onClose={done} />
            ) : (
              <>
                <h1>{first ? 'Editions' : 'New paper'}</h1>
                <p>Give your agent a question to follow. Each issue brings back what changed, the evidence behind it and what to watch next.</p>
                <Compose profiles={[...profiles, ...papers]} onSaved={paper => {
                  setProfiles(old => [...old.filter(row => row.key !== paper.key), paper]);
                  select(paper);
                }} onCancel={first ? null : done} onTitle={setTitle} />
              </>
            )}
          </div>
          <Proof title={selected?.title || title} columns={selected?.sections} />
        </div>
      )}
    </section>
  );
}
