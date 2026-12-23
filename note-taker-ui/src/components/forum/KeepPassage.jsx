import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import { buildCanonicalHighlightPath } from '../../utils/sourceRoutes';
import { dateOf } from './useForum';

export default function KeepPassage({ post, onKept }) {
  const dialog = useRef(null);
  const [saved, setSaved] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  if (!post.passageVersion) return null;
  if (saved) return <Link to={buildCanonicalHighlightPath(saved)}>Open passage in Library →</Link>;

  async function keep(event) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    setPending(true);
    setError('');
    try {
      const { data } = await api.post('/api/forum/' + post.id + '/capture', {
        version: post.passageVersion, includeWhy: fields.has('includeWhy'), note: fields.get('note')
      });
      dialog.current?.close();
      setSaved(data);
      onKept();
    } catch (e) {
      setError(e.response?.data?.error || 'Could not confirm this save. Your words are still here. Try again.');
    } finally { setPending(false); }
  }
  return <>
    <button type="button" aria-haspopup="dialog" onClick={() => dialog.current.showModal()}>Keep passage…</button>
    <dialog className="forum-keep" aria-labelledby="keep-title" ref={dialog} onCancel={e => { if (pending) e.preventDefault(); }}>
      <form onSubmit={keep}>
        <span className="forum-label">Private Library · Preview</span>
        <h2 id="keep-title">Keep this passage</h2>
        <p className="forum-meta">{post.title} · {post.author || new URL(post.url).hostname}</p>
        <blockquote>“{post.passage}”</blockquote>
        <label className="forum-framing">
          <input type="checkbox" name="includeWhy" />
          <span>Include {post.byline}’s words<q>{post.why}</q></span>
        </label>
        <label>Your thought (optional)
          <textarea name="note" maxLength={700} placeholder="What would you check next?" />
        </label>
        <p className="forum-meta">Shared by {post.byline} · {dateOf(post.createdAt)} · {new URL(post.url).hostname}</p>
        <p className="forum-meta">Only you see this copy. It keeps the source, discussion link, version and dates, even if the post changes or disappears.</p>
        {error && <p role="alert">{error}</p>}
        <div className="forum-actions">
          <button type="submit" className="forum-primary" disabled={pending}>{pending ? 'Saving…' : 'Keep privately'}</button>
          <button type="button" disabled={pending} onClick={() => dialog.current.close()}>Cancel</button>
        </div>
      </form>
    </dialog>
  </>;
}
