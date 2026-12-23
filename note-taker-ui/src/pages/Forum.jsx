import React, { useEffect, useLayoutEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api, { hasUsableStoredToken } from '../api';
import { getStoredAuthScope } from '../system/authScopedSnapshotCache';
import useSeoMetadata from '../hooks/useSeoMetadata';
import KeepPassage from '../components/forum/KeepPassage';
import ForumShare from '../components/forum/ForumShare';
import { kinds, dateOf, useForum } from '../components/forum/useForum';
import '../styles/forum.css';

const views = { today: 'Today', following: 'Following', topics: 'Topics', mine: 'My posts', search: 'Search' };
const lenses = ['today', 'following', 'topics'];
const number = i => String(i + 1).padStart(2, '0');
const thread = post => '/forum/' + post.id;
const address = view => view === 'today' ? '/forum' : '/forum?view=' + view;
const symbols = {
  article: 'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  note: 'm4 16 13-13 4 4-13 13-5 1zM14 6l4 4',
  edition: 'M4 3h16v18H4zM8 7h8M8 11h8M8 15h3m3 0h2',
  wiki: 'M5 6h12a3 3 0 1 1 0 6H7a3 3 0 1 0 0 6h12M4 5v2M20 17v2',
  save: 'M6 4q0-1 1-1h10q1 0 1 1v17l-6-4-6 4z',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3'
};
const Icon = ({ name }) => <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d={symbols[name]} /></svg>;

function Credit({ post, from = 'Forum' }) {
  return <p className="forum-meta">
    {post.author && <>{post.author} · </>}Shared by {post.museum ? <Link id="forum-credit" state={{ forumBack: from }} to={'/museum/' + post.museum}>{post.byline}</Link> : post.byline}
  </p>;
}

function Evidence({ post }) {
  return (
    <>
      {post.passage && <>
        <span className="forum-label">Source excerpt</span>
        <blockquote><mark>“{post.passage}”</mark></blockquote>
      </>}
      {post.boundary && <p>{post.boundary}</p>}
      {post.correction && <p className="forum-correction">Correction · {dateOf(post.correction.at)}<br />{post.correction.text}</p>}
      <div className="forum-actions">
        {post.url && <a id="forum-source" rel="noreferrer" href={post.url}>{post.sourceTitle || new URL(post.url).hostname} →</a>}
        {post.path && <Link id="forum-original" to={post.path}>Read {kinds[post.kind]} →</Link>}
      </div>
    </>
  );
}

function Save({ post, act }) {
  const [saved, setSaved] = useState(false);
  if (!post.url) return null;
  return <span className="forum-actions">
    {saved
      ? <span className="forum-saved" role="status"><Icon name="lock" />Saved privately in Library</span>
      : <button onClick={async () => {
        if (await act(post.id + '/save', {}, '')) setSaved(true);
      }}><Icon name="save" /> Save source privately</button>}
    <KeepPassage post={post} onKept={() => setSaved(true)} />
  </span>;
}

function Discussion({ post, signedIn, act, editor }) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const { remember } = useReadingPlace();
  const [reply, setReply] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const withdraw = async scope => {
    if (await act(post.id + '?scope=' + scope, null, '', 'delete')) navigate('/forum', { replace: true });
  };
  const previewReply = e => {
    e.preventDefault();
    setReply(Object.fromEntries(new FormData(e.target)));
  };
  return (
    <>
      {state?.forumBack
        ? <button className="forum-back" onClick={() => navigate(-1)}>← {state.forumBack}</button>
        : <Link className="forum-back" to="/forum">← Today</Link>}
      <div className="forum-layout forum-thread" onClickCapture={e => remember(e)}>
        <article>
          <span className="forum-label">{kinds[post.kind]} &nbsp; / &nbsp; {post.topic}</span>
          <h1>{post.title}</h1>
          <Credit post={post} from="Discussion" />
          <Evidence post={post} />
          <span className="forum-label">From {post.byline}</span>
          <p className="forum-intro">{post.why}</p>
          {post.reason && <div className="forum-reason">
            <span className="forum-label">{post.counterclaim ? 'Counterclaim' : 'Why today · Editor'}</span>
            <p>{post.reason}</p>
          </div>}
          {signedIn && <Save post={post} act={act} />}
          <section className="forum-discussion">
            <h2>Discussion</h2>
            {post.replies.map((item, i) => <article key={i}>
              <strong>{item.byline}</strong> · {dateOf(item.at)}
              <p>{item.body}</p>
              <a href={item.url} rel="noreferrer">{new URL(item.url).hostname} →</a>
            </article>)}
            {!post.replies.length && <p>What evidence would change this reading?</p>}
            {!signedIn ? <a href="/login">Sign in to respond or save privately →</a> : (
              <details>
                <summary>Respond with evidence</summary>
                <form onSubmit={previewReply} hidden={Boolean(reply)}>
                  <label>Public name<input name="byline" maxLength={80} required /></label>
                  <label>Response<textarea name="body" maxLength={800} required /></label>
                  <label>Source URL<input name="url" type="url" required /></label>
                  <button>Preview reply</button>
                </form>
                {reply && <>
                  <p>Public reply by {reply.byline}</p><p>{reply.body}</p><p>{reply.url}</p>
                  <div className="forum-actions">
                    <button onClick={() => setReply(null)}>Edit</button>
                    <button className="forum-primary" onClick={async () => {
                      if (await act(post.id + '/reply', reply, 'Reply posted.')) setReply(null);
                    }}>Post public reply</button>
                  </div>
                </>}
              </details>
            )}
          </section>
        </article>
        <aside>
          <span className="forum-label">Contributor</span>
          <h2>{post.byline}</h2>
          {post.museum && <Link id="forum-portrait" state={{ forumBack: 'Discussion' }} to={'/museum/' + post.museum}>Visit Museum →</Link>}
          {!post.mine && signedIn && <>
            <p><button className="forum-primary" onClick={() => act(post.id + '/follow', { follow: !post.following }, post.following ? 'Unfollowed.' : 'Following in Noeis.')}>{post.following ? 'Unfollow' : 'Follow'}</button></p>
            <p className="forum-meta">Only public posts. No email.</p>
          </>}
          {post.mine && (!confirm ? <p><button onClick={() => setConfirm(true)}>Withdraw…</button></p> : <>
            <p>Remove this discussion, its replies and all Forum listings? Your private original stays yours. Outside copies may remain.</p>
            {post.kind === 'edition' && <p>Anyone with the Edition link can still read the whole issue if you keep the link.</p>}
            <div className="forum-actions">
              <button onClick={() => setConfirm(false)}>Cancel</button>
              {post.kind === 'edition' ? <>
                <button onClick={() => withdraw('forum')}>Remove from Forum and keep Edition link</button>
                <button onClick={() => withdraw('issue')}>Remove from Forum and revoke Edition link</button>
              </> : <button onClick={() => withdraw('forum')}>Confirm withdrawal</button>}
            </div>
          </>)}
          {editor && <details><summary>Editorial selection</summary>
            <form onSubmit={e => {
              e.preventDefault();
              const fields = new FormData(e.target);
              act(post.id + '/pick', { priority: Number(fields.get('priority')), reason: fields.get('reason'), counterclaim: fields.has('counterclaim') }, 'Selected for Today.');
            }}>
              <label>Priority<input name="priority" type="number" min="1" required /></label>
              <label>Why today? Optional · 8–14 words<textarea name="reason" maxLength={220} defaultValue={post.reason} /></label>
              <label><input type="checkbox" name="counterclaim" defaultChecked={post.counterclaim} /> Independent counterclaim · reason required</label>
              <button>Choose for Today</button>
            </form>
          </details>}
        </aside>
      </div>
    </>
  );
}

// History keeps a reading position, never a copy of the public content.
// The route fetches current visibility before the place can be restored.
function useReadingPlace() {
  const [place] = useState(() => {
    const saved = window.history.state?.forumPlace;
    return saved?.scope === getStoredAuthScope() ? saved : {};
  });
  useLayoutEffect(() => {
    window.scrollTo(0, place.top || 0);
    if (place.focus) document.getElementById(place.focus)?.focus({ preventScroll: true });
  }, [place]);
  const remember = (event, selected, notes) => {
    const link = event.target.closest('a');
    if (!link) return;
    const forumPlace = { selected, notes, top: window.scrollY, scope: getStoredAuthScope(), focus: link.id };
    window.history.replaceState({ ...window.history.state, forumPlace }, '');
  };
  return { place, remember };
}

function Focus({ post, index, view, signedIn, act, inlineNote }) {
  const today = view === 'today';
  return (
    <aside className="forum-focus" id="forum-focus" aria-label="In focus" aria-live="polite">
      <span className="forum-label">In focus &nbsp; / &nbsp; {number(index)}</span>
      <h2>{post.title}</h2>
      <Credit post={post} />
      <Evidence post={post} />
      {(!today || (post.reason && !inlineNote)) && <>
        <hr />
        <span className="forum-label">{today ? (post.counterclaim ? 'Counterclaim' : 'Why today · Editor') : post.byline + ' · ' + dateOf(post.createdAt)}</span>
        <p>{today ? post.reason : post.why}</p>
      </>}
      <div className="forum-actions">
        <Link className="forum-primary" id="forum-open" state={{ forumBack: views[view] }} to={thread(post)}>Open discussion →</Link>
        {signedIn && <Save post={post} act={act} />}
      </div>
    </aside>
  );
}

function Index({ view, data, act, signedIn }) {
  const [params] = useSearchParams();
  const { place, remember } = useReadingPlace();
  const [selected, select] = useState(place.selected);
  const [notes, setNotes] = useState(Boolean(place.notes));
  const [phone] = useState(() => window.matchMedia('(max-width: 800px)'));
  const [compact, setCompact] = useState(phone.matches);
  useEffect(() => {
    const resize = () => setCompact(phone.matches);
    phone.addEventListener('change', resize);
    return () => phone.removeEventListener('change', resize);
  }, [phone]);
  const { posts, topics, interests, day } = data;
  const topic = params.get('topic');
  const lead = posts.find(post => post.id === selected) || (!compact && posts[0]);
  const focus = lead && <Focus key={lead.id} post={lead} index={posts.indexOf(lead)} inlineNote={compact && notes} {...{ view, signedIn, act }} />;
  const today = view === 'today';
  return (
    <>
      <div className="forum-title">
        <h1>{today && params.has('day') ? 'Archive' : views[view]}</h1>
        <p className="forum-meta">{today ? (params.has('day') ? dateOf(day) : 'One selection for everyone · ' + dateOf(day)) : view === 'following' ? 'People you follow · Newest first' : view === 'topics' ? 'Choose your interests · Newest first' : 'Public contributions'}</p>
        {today && posts.some(post => post.reason) && <button className="forum-notes" aria-pressed={notes} onClick={() => setNotes(!notes)}>
          {notes ? 'Hide editors’ notes' : 'Show editors’ notes'}
        </button>}
      </div>
      {view === 'topics' && (
        <div className="forum-actions forum-topics">
          {signedIn && <Link aria-current={!topic ? 'page' : undefined} to={address('topics')}>My topics</Link>}
          {topics.map(name => <Link key={name} aria-current={topic === name ? 'page' : undefined} to={address('topics') + '&topic=' + encodeURIComponent(name)}>{name}</Link>)}
          {signedIn && topic && <button className="forum-primary" onClick={() => act('topic', { topic, follow: !interests.includes(topic) }, 'Topics updated.', 'put')}>{interests.includes(topic) ? 'Unfollow topic' : 'Follow topic'}</button>}
        </div>
      )}
      {view === 'search' && <form className="forum-actions" action="/forum">
        <input type="hidden" name="view" value="search" />
        <label>Search recent public work<input name="q" type="search" maxLength={100} defaultValue={params.get('q') || ''} /></label><button>Search</button>
      </form>}
      {posts.length ? <div className="forum-layout" onClickCapture={e => remember(e, lead?.id, notes)}>
        <ol>
          {posts.map((post, i) => {
            const active = lead === post;
            return (
              <li key={post.id}>
                <button type="button" className="forum-row" aria-current={active || undefined}
                  aria-expanded={compact ? active : undefined} aria-controls={active ? 'forum-focus' : undefined}
                  onClick={event => {
                    select(compact && active ? null : post.id);
                    if (compact && !active) {
                      const row = event.currentTarget;
                      requestAnimationFrame(() => {
                        const panel = document.getElementById('forum-focus');
                        if (row.getBoundingClientRect().top < 0 || panel?.getBoundingClientRect().bottom > window.innerHeight) {
                          row.scrollIntoView({ block: 'start' });
                        }
                      });
                    }
                  }}>
                  <span>{today ? number(i) : <Icon name={post.kind} />}</span>
                  <span>{today && <Icon name={post.kind} />} {kinds[post.kind]}</span>
                  <strong>{post.title}<small>{kinds[post.kind]} · {compact && active ? '' : post.byline + ' · '}{post.topic}</small>
                    {today && notes && post.reason && <span className="forum-descriptor">{post.reason}</span>}
                  </strong>
                  <span>{active ? '→' : post.topic}</span>
                </button>
                {compact && active && focus}
              </li>
            );
          })}
        </ol>
        {!compact && focus}
      </div> : <p className="forum-empty">{today ? 'No selections for this day yet.' : view === 'topics' ? 'Choose a topic to explore public work.' : view === 'following' ? 'Follow a contributor from their discussion to see new public work here.' : 'No matching contributions.'}</p>}
      <footer className="forum-actions">
        {today && <form action="/forum"><label>Archive <input name="day" type="date" defaultValue={day} /></label> <button>Open date</button></form>}
        <Link to={address('search')}>Search</Link>
        {signedIn && <Link to={address('mine')}>My posts</Link>}
        <Link to="/forum">Today</Link>
      </footer>
    </>
  );
}

function ForumPage({ id, kind, sourceId, view, path }) {
  const { data, error, signedIn, reload } = useForum(path);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (action, body, success, method = 'post') => {
    if (busy) return false;
    setBusy(true);
    try {
      await api({ url: '/api/forum/' + action, method, data: body });
      setNotice(success);
      if (method !== 'delete' && !action.endsWith('/save')) reload();
      return true;
    } catch (e) {
      setNotice(e.response?.data?.error || 'Please try again.');
      return false;
    } finally { setBusy(false); }
  };
  if (!signedIn && (kind || ['following', 'mine'].includes(view))) return <p className="forum-empty"><a href="/login">Sign in to continue →</a></p>;
  if (error) return <p className="forum-empty" role="alert">{kind ? 'There is no eligible selection. Use a saved reading, an inked note, a shared Wiki page or a published Edition.' : error} <Link to="/forum">Return to Today</Link></p>;
  if (!data) return <p role="status">Opening…</p>;
  if (kind) return <ForumShare kind={kind} sourceId={sourceId} options={data} />;
  return <>
    {notice && <div className="forum-notice" role="status">{notice}</div>}
    {id ? <Discussion post={data.posts[0]} signedIn={signedIn} act={act} editor={data.editor} /> : <Index {...{ view, data, act, signedIn }} />}
  </>;
}

export default function Forum() {
  const { search, pathname } = useLocation();
  const { id, kind, sourceId } = useParams();
  const [params] = useSearchParams();
  const view = Object.hasOwn(views, params.get('view')) ? params.get('view') : 'today';
  const query = new URLSearchParams({ view });
  for (const key of ['topic', 'day', 'q']) if (params.get(key)) query.set(key, params.get(key));
  const path = kind ? '/options/' + encodeURIComponent(kind) + '/' + encodeURIComponent(sourceId)
    : id ? '?id=' + encodeURIComponent(id) : '?' + query;
  const signedIn = hasUsableStoredToken();
  useSeoMetadata({ title: 'Forum · Noeis', description: 'Public readings and discussion.', canonicalPath: '/forum', robots: 'noindex,nofollow' });
  useEffect(() => {
    const reset = e => { if (e.persisted || e.key === 'token' || e.key === null) window.location.reload(); };
    window.addEventListener('pageshow', reset);
    window.addEventListener('storage', reset);
    return () => {
      window.removeEventListener('pageshow', reset);
      window.removeEventListener('storage', reset);
    };
  }, []);
  return (
    <main className="forum">
      <header>
        <div className="forum-wrap">
          <Link className="forum-logo" to="/forum"><img width="28" height="28" src="/public-site/mark.svg" alt="" />Noeis</Link>
          <span className="forum-room">Forum</span>
          <nav aria-label="Forum">{lenses.map(name => <Link key={name} aria-current={!kind && !id && view === name ? 'page' : undefined} to={address(name)}>{views[name]}</Link>)}</nav>
          <a className="forum-desk" href={signedIn ? '/' : '/login'}><Icon name="lock" /> {signedIn ? 'My workspace' : 'Sign in'}</a>
        </div>
      </header>
      <div className="forum-wrap">
        <ForumPage key={pathname + search + getStoredAuthScope()} {...{ id, kind, sourceId, view, path }} />
      </div>
    </main>
  );
}
