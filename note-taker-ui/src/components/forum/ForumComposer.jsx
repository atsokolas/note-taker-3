import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import { getStoredAuthScope } from '../../system/authScopedSnapshotCache';
import { Byline, Icon, PostBody } from './ForumPost';
import '../../styles/forumComposer.css';

const unconfirmed = 'Publication unconfirmed. Check My posts before trying again.';
const starts = [
  ['writing', 'Write', 'pen'],
  ['article', 'Library', 'book'],
  ['finding', 'Editions', 'edition']
];
const privacy = {
  writing: 'Only what you write here will appear on Forum.',
  article: 'The title, source credit, original link and your words will appear. Your copy, notes, highlights and reading history stay private.',
  finding: 'Only this finding, its limit, source and your words will appear. The rest of the issue and “Why this pick” stay private.',
  quote: 'Your words will appear with the public post. If its author withdraws it, the quoted preview will disappear.'
};

function useSources(kind, directId, query, revision) {
  const [result, setResult] = useState({});
  const params = new URLSearchParams({ kind });
  if (directId) params.set('sourceId', directId);
  if (query) params.set('q', query);
  const url = kind === 'article' || kind === 'finding' ? '/api/forum/sources?' + params : '';
  const scope = getStoredAuthScope();
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    const receive = data => {
      if (!controller.signal.aborted && scope === getStoredAuthScope()) setResult({ url, scope, revision, ...data });
    };
    const timer = setTimeout(() => {
      api.get(url, { signal: controller.signal, timeout: 20000 })
        .then(({ data }) => receive({ sources: data.sources }))
        .catch(e => receive({ error: e.response?.data?.error || 'Could not load sources.' }));
    }, query ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [url, query, revision, scope]);
  return result.url === url && result.scope === scope && result.revision === revision ? result : {};
}

// The private item ID lets us follow a finding if an issue changes order.
// Only the owner’s issue ID and current position go to preview and publish.
const matches = (source, target) => target && source.sourceId === target.sourceId &&
  (target.itemId ? source.itemId === target.itemId : source.selection === Number(target.selection ?? 0));

const changedSource = (source, preview) => ['title', 'url', 'passage', 'boundary'].some(
  key => (source[key] || '') !== (preview[key] || '')
);

function SourcePicker({ kind, source, sources, error, retry, draft, edit }) {
  const article = kind === 'article';
  const label = article ? 'Article from your Library' : 'One finding from your Editions';
  const search = article ? 'Search Library' : 'Search Editions';
  const unavailable = draft.choice && !source;
  const empty = article ? 'No article with a shareable public link here.' : 'No finding with a public source and limit here.';
  const searchField = useRef(null);
  useEffect(() => {
    if (draft.search) searchField.current.focus();
  }, [draft.search]);
  return (
    <div className="fc-source">
      <div className="fc-row">
        <label htmlFor="fc-source">{label}</label>
        {!draft.search && <button type="button" onClick={() => edit({ search: true, choice: null })}>Search</button>}
      </div>
      {draft.search && (
        <input ref={searchField} type="search" aria-label={search} placeholder={search} value={draft.query || ''} maxLength={100}
          onChange={e => edit({ query: e.target.value, choice: null })} />
      )}
      {error ? <p role="alert">{error} <button type="button" onClick={retry}>Try again</button></p>
        : !sources ? <p role="status">Loading sources…</p>
          : !sources.length ? (
            <p role="status">{draft.query ? 'No matches. Try another search.' : empty}</p>
          ) : (
            <>
              <select id="fc-source" required value={source ? sources.indexOf(source) : ''}
                onChange={e => edit({ choice: sources[e.target.value] })}>
                <option value="" disabled>{article ? 'Choose an article' : 'Choose a finding'}</option>
                {sources.map((item, index) => <option key={index} value={index}>{item.title}</option>)}
              </select>
              {unavailable && <p role="status">That selection is unavailable. Choose another source.</p>}
            </>
          )}
      {source && (
        <div className="fc-credit">
          <a href={source.url} target="_blank" rel="noreferrer">{[source.author, new URL(source.url).hostname].filter(Boolean).join(' · ')} ↗</a>
          {article ? <Link to={`/forum/share/article/${source.sourceId}?mode=selection`}>Highlight and Museum options</Link>
            : <>
              <p>{source.passage}</p>
              <p className="fc-limit"><b>Limit</b> · {source.boundary}</p>
            </>}
        </div>
      )}
    </div>
  );
}

export default function ForumComposer({ start, onClose, onPublished }) {
  const dialog = useRef(null);
  const heading = useRef(null);
  const [scope] = useState(getStoredAuthScope);
  const [kind, setKind] = useState(start.kind);
  const [drafts, setDrafts] = useState({
    [start.kind]: { choice: start.sourceId ? start : null, topic: start.quote?.topic || '' }
  });
  const [name, setName] = useState(null);
  const [review, setReview] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState(0);
  const retry = () => setRevision(n => n + 1);
  const draft = drafts[kind] || {};
  const edit = changes => {
    setError('');
    setDrafts({ ...drafts, [kind]: { ...draft, ...changes } });
  };
  const byline = name ?? (start.displayName && !start.displayName.includes('@') ? start.displayName : '');
  const quote = kind === 'quote' && start.quote;
  const writing = kind === 'writing';
  const picker = kind === 'article' || kind === 'finding';
  const directId = kind === start.kind && !draft.search ? start.sourceId : '';
  const choices = useSources(kind, directId, draft.query?.trim(), revision);
  const source = choices.sources?.find(item => matches(item, draft.choice));
  const ready = byline.trim() && draft.topic?.trim() && draft.why?.trim() && (!picker || source);

  useEffect(() => {
    const node = dialog.current;
    const origin = document.activeElement;
    const overflow = document.body.style.overflow;
    if (node.showModal) node.showModal();
    else node.setAttribute('open', '');
    document.body.style.overflow = 'hidden';
    return () => {
      node.close?.();
      document.body.style.overflow = overflow;
      if (origin?.isConnected) origin.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    dialog.current.scrollTop = 0;
    heading.current.focus({ preventScroll: true });
  }, [review]);

  const submit = async event => {
    event.preventDefault();
    if (pending || (!review && !ready) || scope !== getStoredAuthScope()) return;
    const body = review ? review.payload : {
      kind, byline, topic: draft.topic, why: draft.why,
      ...(writing ? { title: draft.title?.trim() || '' }
        : { sourceId: picker ? source.sourceId : quote.id, selection: picker ? source.selection : 0 })
    };
    setPending(true);
    setError('');
    try {
      const { data } = await api.post(review ? '/api/forum/publish' : '/api/forum/preview', body, { timeout: 20000 });
      if (!dialog.current || scope !== getStoredAuthScope()) return;
      if (review) {
        if (data.id) onPublished(data.id);
        else setError(unconfirmed);
        return;
      }
      if (!data.preview || !data.previewHash) return setError('Preview unavailable. Please try again.');
      if (source && changedSource(source, data.preview)) {
        retry();
        setError('The source changed. Check the updated selection and preview it again.');
        return;
      }
      setReview({ post: data.preview, payload: { ...body, previewHash: data.previewHash } });
    } catch (e) {
      if (!dialog.current || scope !== getStoredAuthScope()) return;
      if ([404, 409].includes(e.response?.status)) {
        setReview(null);
        retry();
      }
      setError(e.response?.data?.error || (review ? unconfirmed : 'Could not prepare a preview. Please try again.'));
    } finally {
      setPending(false);
    }
  };

  return (
    <dialog ref={dialog} className="forum-compose-dialog" aria-labelledby="fc-title"
      onCancel={e => { e.preventDefault(); if (!pending) onClose(); }}>
      <div className="fc-row fc-heading">
        <h2 id="fc-title" ref={heading} tabIndex={-1}>{review ? 'Public preview' : quote ? 'Quote a post' : 'Start a discussion'}</h2>
        <button type="button" disabled={pending} aria-label="Close" onClick={onClose}><Icon name="close" /></button>
      </div>
      <form onSubmit={submit} autoComplete="off">
        {review ? (
          <>
            <Byline post={review.post} />
            <PostBody post={review.post} />
          </>
        ) : (
          <fieldset disabled={pending}>
            {quote ? <div className="fc-credit">{quote.byline} · {quote.title || quote.why}</div>
              : <div className="fc-modes" role="group" aria-label="Start with">
                {starts.map(([key, label, icon]) => (
                  <button type="button" key={key} aria-pressed={key === kind} onClick={() => { setKind(key); setError(''); }}>
                    <Icon name={icon} />{label}
                  </button>
                ))}
              </div>}
            {picker && <SourcePicker {...choices} {...{ kind, source, retry, draft, edit }} />}
            {writing && <label>Title (optional)
              <input value={draft.title || ''} maxLength={180} placeholder="A question or a title"
                onChange={e => edit({ title: e.target.value })} />
            </label>}
            <label>{writing || quote ? 'Your post' : 'Why is this worth sharing?'}
              <textarea required rows={3} maxLength={650} value={draft.why || ''}
                placeholder={writing ? 'Write an idea, observation or question…' : 'Add your own take or question…'}
                onChange={e => edit({ why: e.target.value })} />
            </label>
            <div className="fc-fields">
              <label>Public name<input required maxLength={80} value={byline} onChange={e => setName(e.target.value)} /></label>
              <label>Topic<input required maxLength={40} value={draft.topic || ''} onChange={e => edit({ topic: e.target.value })} /></label>
            </div>
          </fieldset>
        )}
        <p className="fc-info"><Icon name="lock" />{review
          ? 'Anyone can read and copy this post. Followers can see your posts together even if you use different names.'
          : privacy[kind]}</p>
        {error && <p role="alert">{error}</p>}
        <div className="fc-row fc-end">
          {review ? <button className="fc-edit" type="button" disabled={pending} onClick={() => { setReview(null); setError(''); }}>
            <Icon name="back" />Edit
          </button> : <span>{draft.why?.length || 0} / 650</span>}
          <button className="fc-primary" type="submit" disabled={pending || (!review && !ready)}>
            {review ? pending ? 'Posting…' : 'Post to Forum' : pending ? 'Preparing…' : 'Preview post'}<Icon name="arrow" />
          </button>
        </div>
      </form>
    </dialog>
  );
}
