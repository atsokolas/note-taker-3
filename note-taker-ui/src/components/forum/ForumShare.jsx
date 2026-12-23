import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api';
import { dateOf, kinds } from './useForum';
import { getStoredAuthScope } from '../../system/authScopedSnapshotCache';

const origin = { article: 'Library', note: 'Think', wiki: 'Wiki', edition: 'Editions' };
const fields = {
  byline: 'Public name', museum: 'Museum', topic: 'Topic', title: 'Title', author: 'Source credit',
  url: 'Original source', path: 'Shared page', sourceTitle: 'Source title', passage: 'Selected words',
  boundary: 'Limit of the finding', why: 'Your introduction', correction: 'Correction'
};

export default function ForumShare({ kind, sourceId, options }) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState({ kind, sourceId, selection: 0, byline: '', topic: '', why: '', linkMuseum: false });
  const [review, setReview] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const edit = changes => setDraft({ ...draft, ...changes });
  const { choices, museum } = options;

  const submit = async event => {
    event.preventDefault();
    const scope = getStoredAuthScope();
    setPending(true);
    setError('');
    try {
      const { data } = review
        ? await api.post('/api/forum/publish', { ...draft, previewHash: review.previewHash })
        : await api.post('/api/forum/preview', draft);
      if (scope !== getStoredAuthScope()) return;
      if (review) navigate('/forum/' + data.id, { replace: true });
      else setReview(data);
    } catch (e) {
      setError(e.response?.data?.error || 'Could not share. Please try again.');
    } finally {
      setPending(false);
    }
  };

  return (
    <form className="forum-share" onSubmit={submit}>
      <span className="forum-label">{origin[kind]} · {review ? 'Visitor preview' : 'Private draft'}</span>
      <h1>{review ? 'Before you publish' : 'Share a selection'}</h1>
      {review ? (
        <>
          <p>Anyone can read and copy this post. Your public name and posting date will appear with it. Followers can see your public posts together, even under different names. It will appear in Topics, Following and search, and may be selected for Today.</p>
          <dl>
            <div><dt>Format</dt><dd>{kinds[kind]}</dd></div>
            {Object.entries(fields).filter(([key]) => review.preview[key]).map(([key, label]) => (
              <div key={key}><dt>{label}</dt><dd>{key === 'correction' ? dateOf(review.preview[key].at) + ' · ' + review.preview[key].text : review.preview[key]}</dd></div>
            ))}
          </dl>
        </>
      ) : (
        <>
          <h2>{choices[draft.selection].title}</h2>
          <label>What to share
            <select value={draft.selection} onChange={e => edit({ selection: Number(e.target.value) })}>
              {choices.map((part, i) => <option key={i} value={i}>{part.passage || (part.path ? 'Shared page with citations' : 'Original link only')}</option>)}
            </select>
          </label>
          {choices[draft.selection].passage && <blockquote>{choices[draft.selection].passage}</blockquote>}
          <div className="forum-fields">
            <label>Public name<input required maxLength={80} disabled={draft.linkMuseum} value={draft.linkMuseum ? museum.name || museum.handle : draft.byline} onChange={e => edit({ byline: e.target.value })} /></label>
            <label>Topic<input required maxLength={40} value={draft.topic} onChange={e => edit({ topic: e.target.value })} /></label>
          </div>
          {museum && <label><input type="checkbox" checked={draft.linkMuseum} onChange={e => edit({ linkMuseum: e.target.checked })} /> Use my Museum name and feature this on my public shelf</label>}
          <label>Why bring this to the Forum?<textarea required maxLength={400} value={draft.why} onChange={e => edit({ why: e.target.value })} /></label>
        </>
      )}
      <p className="forum-meta">Annotations, reading history and connections stay private. {kind === 'wiki' && 'This links to the current shared page, including future public changes. Making it private ends this discussion permanently.'} {kind === 'edition' && 'The link opens the whole published issue. A corrected issue will update this finding.'}</p>
      {error && <p role="alert">{error}</p>}
      <div className="forum-actions">
        <button type="button" onClick={() => review ? setReview(null) : navigate(-1)}>{review ? 'Edit selection' : 'Cancel'}</button>
        <button className="forum-primary" disabled={pending} type="submit">{review ? 'Post to public Forum' : 'Preview public post'}</button>
      </div>
    </form>
  );
}
