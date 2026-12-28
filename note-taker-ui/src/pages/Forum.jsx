import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api, { hasUsableStoredToken } from '../api';
import { clearLibraryLists } from '../api/folders';
import { getStoredAuthScope } from '../system/authScopedSnapshotCache';
import useSeoMetadata from '../hooks/useSeoMetadata';
import ForumShare from '../components/forum/ForumShare';
import ForumComposer from '../components/forum/ForumComposer';
import ForumPost, { Avatar, Follow, Icon, thread } from '../components/forum/ForumPost';
import { Controls, Discussion, ManageList } from '../components/forum/ForumDiscussion';
import { useForum } from '../components/forum/useForum';
import '../styles/forum.css';

const views = {
  top: 'Top', new: 'New', following: 'Following', saved: 'Saved', mine: 'My posts',
  topics: 'My topics', today: 'Editor’s picks', search: 'Search', hidden: 'Hidden people', reports: 'Moderation'
};
const privateViews = ['following', 'mine', 'saved', 'hidden', 'reports'];
const tools = [['writing', 'pen', 'Write'], ['article', 'book', 'Library'], ['finding', 'edition', 'Editions']];
const address = (view, topic = '', q = '', cursor = '') => {
  const params = new URLSearchParams();
  if (view !== 'top') params.set('view', view);
  if (topic) params.set('topic', topic);
  if (q) params.set('q', q);
  if (cursor) params.set('cursor', cursor);
  return '/forum' + (params.size ? '?' + params : '');
};

function Header({ signedIn, editor, query, view, topic, back }) {
  const navigate = useNavigate();
  const [term, setTerm] = useState(query);
  const menu = useRef(null);
  const searchView = ['new', 'following', 'saved', 'mine'].includes(view) ? view : 'top';
  useEffect(() => {
    const close = event => {
      if (menu.current && (event.key === 'Escape' || !menu.current.contains(event.target))) menu.current.open = false;
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', close);
    };
  }, []);
  return (
    <header className={signedIn ? 'forum-tools' : 'forum-head'}>
      <div className="forum-wrap">
        {signedIn ? back || <span className="forum-title">Forum</span> : (
          <Link className="forum-logo" to="/forum">
            <img width="34" height="34" src="/public-site/mark.svg" alt="" />Noeis<span>Forum</span>
          </Link>
        )}
        <form className={'forum-search' + (term ? ' has-term' : '')} role="search" onSubmit={e => {
          e.preventDefault();
          navigate(address(searchView, topic, term.trim()));
        }}>
          <Icon name="search" />
          <input type="search" aria-label="Search Forum" placeholder="Search Forum" maxLength={100} value={term}
            onChange={e => setTerm(e.target.value)} />
          <button type="button" aria-label="Close search" onClick={e => {
            setTerm('');
            if (query) navigate(address(searchView, topic));
            e.currentTarget.blur();
          }}><Icon name="close" /></button>
        </form>
        {signedIn ? <>
          <Link className="forum-saved" to={address('saved')} aria-label="Saved posts" aria-current={view === 'saved' ? 'page' : undefined}>
            <Icon name="save" /><span>Saved</span>
          </Link>
          <details className="forum-account" ref={menu}>
            <summary aria-label="Forum menu"><Icon name="menu" /></summary>
            <div>
              <Link to="/">My workspace</Link>
              {['mine', 'topics', 'today', 'hidden', ...(editor ? ['reports'] : [])].map(key => <Link key={key} to={address(key)}>{views[key]}</Link>)}
            </div>
          </details>
        </> : <a className="forum-signin" href="/login">Sign in</a>}
      </div>
    </header>
  );
}

function Sidebar({ data, act, view, topic, query }) {
  const { topics = [], people = [], examples = [] } = data;
  return <aside className="forum-sidebar">
    {!!topics.length && <section>
      <h2>Explore topics</h2>
      {['', ...topics].map((name, i) => (
        <Link className="forum-topic" key={name} aria-current={topic === name ? 'page' : undefined}
          to={address(view, name, query)}>
          <span className={'hue-' + (i % 6)} />{name || (view === 'topics' ? 'My topics' : 'All topics')}
          {topic === name && <Icon name="tick" />}
        </Link>
      ))}
    </section>}
    {!!people.length && <section>
      <h2>{act ? 'People to follow' : 'Contributors'}</h2>
      {people.slice(0, 3).map(person => <div className="forum-person" key={person.postId}>
        <Avatar name={person.byline} />
        <Link to={thread(person.postId)}><b>{person.byline}</b><small>{person.topic}</small></Link>
        <Follow post={person} act={act} />
      </div>)}
    </section>}
    {!!examples.length && <section>
      <h2>From the replies</h2>
      {examples.slice(0, 2).map(example => <Link className="forum-example" to={thread(example.postId)} key={example.postId}>
        <span>“{example.body}”</span><small>{example.byline} · {example.topic}</small>
      </Link>)}
    </section>}
    <Link to={address('today')}>Editor’s picks <Icon name="arrow" /></Link>
  </aside>;
}

function FeedTabs({ data, view, topic, query, act, control }) {
  const navigate = useNavigate();
  const active = ['top', 'new', 'following'];
  const following = data.interests.includes(topic);
  return <>
    <nav aria-label="Forum" className="forum-tabs">
      {active.map(key => <Link key={key} to={address(key, topic, query)} aria-current={view === key ? 'page' : undefined}>{views[key]}</Link>)}
      {view === 'top' && <button className="forum-how" onClick={() => control({ type: 'ranking' })}>How Top works</button>}
      <select aria-label="Topics" value={topic} onChange={e => navigate(address(view, e.target.value, query))}>
        <option value="">{view === 'topics' ? 'My topics' : 'All topics'}</option>
        {data.topics.map(t => <option key={t}>{t}</option>)}
      </select>
    </nav>
    {(!active.includes(view) || topic || query) && <div className="forum-filter">
      <h2>{[!active.includes(view) && views[view], topic, query && '“' + query + '”'].filter(Boolean).join(' · ')}</h2>
      {topic && act && <button onClick={() => act('topic', { topic, follow: !following }, 'Topics updated.', 'put')}>
        {following ? 'Unfollow topic' : 'Follow topic'}
      </button>}
      {(query || topic) && <Link to={address(view)}>Clear</Link>}
      {view === 'today' && <form action="/forum">
        <input type="hidden" name="view" value="today" />
        <label>Archive <input type="date" name="day" defaultValue={data.day} /></label> <button>Open date</button>
      </form>}
    </div>}
  </>;
}

function Empty({ view, filtered, signedIn }) {
  const messages = {
    following: 'Follow someone on a post to see their next idea here.',
    saved: 'Bookmark a post to return to it privately in Forum.',
    today: 'There are no editor’s picks for this day.',
    mine: 'Your public writing, articles and findings will appear here.',
    topics: 'Choose a topic and follow it to build your own reading list.'
  };
  return <div className="forum-empty">
    <h2>{filtered ? 'No matching posts' : messages[view] || 'Start a conversation'}</h2>
    {filtered || messages[view] ? <Link to="/forum">Browse Top <Icon name="arrow" /></Link> :
      <p>Ask a question, share something you read or bring one finding from an Edition.</p>}
    {!signedIn && <a href="/login">Sign in to contribute</a>}
  </div>;
}

function ForumPage({ id, legacy, view, path, topic, query, start }) {
  const { data, error, signedIn, reload, markInLibrary } = useForum(path);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, compose] = useState(start);
  const [selection, setSelection] = useState(null);
  const navigate = useNavigate();
  const control = value => { setNotice(''); setSelection(value); };
  const act = signedIn && (async (action, body, success = '', method = 'post') => {
    if (busy) return false;
    const scope = getStoredAuthScope();
    setBusy(true);
    try {
      const { data: receipt } = await api({ url: '/api/forum/' + action, method, data: body });
      if (scope !== getStoredAuthScope()) return false;
      setNotice(success);
      if (action.endsWith('/save')) {
        clearLibraryLists();
        if (receipt?.articleId) markInLibrary(action.split('/')[0], receipt.articleId);
        else reload();
      } else if (method !== 'delete' || !id) reload();
      return true;
    } catch (e) {
      setNotice(e.response?.data?.error || 'Please try again.');
      return false;
    } finally { setBusy(false); }
  });
  const actions = { act, control, compose };
  const discussion = id && data?.posts?.[0];
  const onRemoved = () => { if (id) navigate('/forum', { replace: true }); };
  const back = <Link className="forum-back" to="/forum"><Icon name="back" />Forum</Link>;
  const toolbarBack = signedIn && (id || legacy || view === 'hidden' || view === 'reports') ? back : null;

  return (
    <main className="forum">
      <Header {...{ signedIn, view, query, topic }} editor={data?.editor} back={toolbarBack} />
      <div className="forum-wrap">
        {notice && !selection && <div role="status" className="forum-notice">{notice}<button aria-label="Dismiss" onClick={() => setNotice('')}><Icon name="close" /></button></div>}
        {!path ? <p className="forum-empty"><a href="/login">Sign in to continue →</a></p>
          : error ? <div className="forum-empty" role="alert">{error} {!toolbarBack && back}</div>
          : !data ? <p className="forum-empty" role="status">Opening Forum…</p>
          : legacy ? <ForumShare {...legacy} options={data} />
          : ['reports', 'hidden'].includes(view) ? <ManageList {...{ view, data, act }} />
          : id ? <div className="forum-single">
            {!signedIn && back}
            {discussion ? <>
              <ForumPost discussion post={discussion} {...actions} />
              <Discussion post={discussion} {...{ act, control }} editor={data.editor} />
            </> : <p>This discussion is unavailable.</p>}
          </div> : (
            <div className="forum-layout">
              <section className="forum-feed" aria-label="Posts" aria-busy={busy}>
                <h1 className="forum-sr">Forum · {views[view]}</h1>
                {signedIn && <div className="forum-start">
                  <button className="forum-prompt" onClick={() => compose({ kind: 'writing' })}>What are you thinking about?</button>
                  <div>{tools.map(([kind, icon, label]) => <button key={kind} onClick={() => compose({ kind })}><Icon name={icon} />{label}</button>)}</div>
                </div>}
                <FeedTabs {...{ data, view, topic, query, act, control }} />
                {data.posts.map(post => <ForumPost key={post.id} post={post} editorial={view === 'today'} {...actions} />)}
                {!data.posts.length && <Empty {...{ view, signedIn }} filtered={query || topic} />}
                {data.nextCursor && <Link className="forum-next" to={address(view, topic, query, data.nextCursor)}>Older posts <Icon name="arrow" /></Link>}
                <footer><Link to={address('today')}>Editor’s picks</Link>{signedIn && <>
                  <Link to={address('topics')}>My topics</Link><Link to={address('mine')}>My posts</Link>
                </>}</footer>
              </section>
              <Sidebar {...{ data, view, topic, query, act }} />
            </div>
          )}
      </div>
      {draft && signedIn && <ForumComposer start={draft}
        onClose={() => start ? navigate('/forum', { replace: true }) : compose(null)}
        onPublished={postId => navigate(thread(postId), { replace: Boolean(start) })} />}
      {selection && <Controls {...{ selection, act, onRemoved, notice }} close={() => setSelection(null)} />}
    </main>
  );
}

export default function Forum() {
  const { pathname, search, state } = useLocation();
  const { id, kind, sourceId } = useParams();
  const [params] = useSearchParams();
  const view = id || kind ? 'top' : Object.hasOwn(views, params.get('view')) ? params.get('view') : params.has('day') ? 'today' : 'top';
  const topic = params.get('topic') || '';
  const query = params.get('q') || '';
  const filter = new URLSearchParams({ view });
  for (const key of ['topic', 'day', 'q', 'cursor']) if (params.get(key)) filter.set(key, params.get(key));
  const direct = kind === 'finding' || (kind === 'article' && params.get('mode') !== 'selection');
  const legacy = kind && !direct ? { kind, sourceId } : null;
  const compose = tools.find(([key]) => key === params.get('compose'))?.[0];
  const start = direct ? { kind, sourceId, selection: Number(params.get('selection')), itemId: state?.itemId }
    : compose ? { kind: compose } : null;
  const restricted = !hasUsableStoredToken() && (legacy || start || privateViews.includes(view));
  const path = restricted ? null : legacy ? '/options/' + encodeURIComponent(kind) + '/' + encodeURIComponent(sourceId)
    : id ? '?id=' + encodeURIComponent(id) : ['hidden', 'reports'].includes(view) ? '/' + view : '?' + filter;
  useSeoMetadata({ title: 'Forum · Noeis', description: 'Public writing, reading and discussion.', canonicalPath: '/forum', robots: 'noindex,nofollow' });
  useEffect(() => {
    const reset = e => { if (e.persisted || e.key === 'token' || e.key === null) window.location.reload(); };
    window.addEventListener('pageshow', reset);
    window.addEventListener('storage', reset);
    return () => {
      window.removeEventListener('pageshow', reset);
      window.removeEventListener('storage', reset);
    };
  }, []);
  return <ForumPage key={pathname + search + getStoredAuthScope()} {...{ id, legacy, view, path, topic, query, start }} />;
}
