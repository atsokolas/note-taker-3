import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { buildCanonicalArticlePath } from '../../utils/sourceRoutes';
import { dateOf, kinds } from './useForum';

const symbols = {
  pen: 'M4 20l5-1L21 7l-5-5L4 14ZM13 5l5 5M4 20h16',
  book: 'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  edition: 'M4 5h16v16H4zM7 9h10M7 13h4v4H7zM14 13h3M14 17h3M7 2h10',
  save: 'M5 3H19V21L12 16 5 21Z',
  search: 'M10 2a8 8 0 1 0 .01 0M16 16l6 6',
  close: 'm5 5 14 14M5 19 19 5',
  plus: 'M4 12H20M12 4V20',
  tick: 'm4 12 5 5L20 6',
  link: 'M10 13a5 5 0 0 0 7 0l4-4a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-4 4a5 5 0 0 0 7 7l2-2',
  lock: 'M5 10H19V21H5ZM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  reply: 'M20 16V7q0-3-3-3H6Q3 4 3 7v9q0 3 3 3h2v3l5-3h4q3 0 3-3z',
  quote: 'M7 7h11q2 0 2 2v5m-10-10-3 3 3 3M4 10v5q0 2 2 2h11m-3-3 3 3-3 3',
  arrow: 'M3 12h18m-6 -6 6 6-6 6',
  back: 'M20 12H4m6-6-6 6 6 6',
  out: 'M5 19 19 5M6 5h13v13',
  menu: 'M4 12h1m6 0h1m6 0h1'
};

export const Icon = ({ name }) => (
  <svg aria-hidden="true" className="forum-icon" width="17" height="17" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth={name === 'menu' ? 3 : 1.7} strokeLinecap="round" strokeLinejoin="round">
    <path d={symbols[name]} />
  </svg>
);

export const thread = id => '/forum/' + id;

function age(timestamp) {
  if (!timestamp) return 'now';
  const minutes = Math.floor((Date.now() - new Date(timestamp)) / 60000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return minutes + 'm';
  if (minutes < 1440) return Math.floor(minutes / 60) + 'h';
  return dateOf(timestamp);
}

export function Avatar({ name }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('');
  return <span aria-hidden="true" className={'forum-avatar hue-' + (name.charCodeAt(0) % 6)}>{initials.toUpperCase()}</span>;
}

export function Follow({ post, act }) {
  if (!act || post.mine) return null;
  const { following, byline } = post;
  return (
    <button className="forum-follow" aria-pressed={following} title={(following ? 'Unfollow ' : 'Follow ') + byline}
      onClick={() => act((post.postId || post.id) + '/follow', { follow: !following }, following ? 'Unfollowed.' : 'Following ' + byline + '.')}>
      <Icon name={following ? 'tick' : 'plus'} />{following ? 'Following' : 'Follow'}
    </button>
  );
}

export function Byline({ post, act }) {
  const { byline, museum, topic, createdAt } = post;
  return (
    <div className="forum-byline">
      <strong><Avatar name={byline} />{museum ? <Link to={'/museum/' + museum}>{byline}</Link> : byline}</strong>
      <time dateTime={createdAt} title={createdAt && dateOf(createdAt)}>{age(createdAt)}</time>
      <span className="forum-category">{post.id ? <Link to={'/forum?topic=' + encodeURIComponent(topic)}>{topic}</Link> : topic}</span>
      <Follow post={post} act={act} />
    </div>
  );
}

function Credit({ post }) {
  const { sourceTitle, author, url, path, kind } = post;
  const reading = kind === 'article';
  return (
    <div className={'forum-credit' + (reading ? ' is-article' : '')}>
      {url && <a href={url} target="_blank" rel="noreferrer">
        <Icon name={reading ? 'book' : 'edition'} />
        {reading ? 'Article' : 'Edition finding'} · {sourceTitle || author || new URL(url).hostname}
        <Icon name="out" />
      </a>}
      {path && <Link to={path}>Read {kinds[kind]} <Icon name="arrow" /></Link>}
    </div>
  );
}

// A writer can cite a source on its own last line. Keep the visible URL
// intact and separate from the discussion link on untitled posts.
function writtenSource(text) {
  const line = text.slice(text.lastIndexOf('\n') + 1);
  if (!line.startsWith('https://') || /\s/.test(line)) return '';
  try {
    const url = new URL(line);
    if (url.username || url.password || !url.hostname.includes('.')) return '';
    return url.href === line || url.href === line + '/' ? line : '';
  } catch {
    return '';
  }
}

export function PostBody({ post, feed = false }) {
  const { title, kind, why, passage, boundary, quote, correction } = post;
  const Title = feed || !post.id ? 'h2' : 'h1';
  const source = kind === 'writing' ? writtenSource(why) : '';
  const body = source ? why.slice(0, -source.length) : why;
  return (
    <div className="forum-text">
      {title && <Title>{feed ? <Link to={thread(post.id)}>{title}</Link> : title}</Title>}
      {(post.url || post.path) && <Credit post={post} />}
      {passage && <blockquote>
        {passage}
        {boundary && <p className="forum-limit"><b>Limit</b> · {boundary}</p>}
      </blockquote>}
      {kind === 'quote' && (quote ? <Link className="forum-quote" to={thread(quote.id)}>
        <b>{quote.byline}</b>{quote.title && <> · {quote.title}</>}
        <p>{quote.why}</p>
        {quote.correction && <small>Corrected · {dateOf(quote.correction.at)}</small>}
      </Link> : <p className="forum-limit">The quoted post is unavailable.</p>)}
      {(!title || why !== passage) && (
        <p className="forum-thought">
          {feed && !title && body ? <Link to={thread(post.id)}>{body}</Link> : body}
          {source && <a href={source} target="_blank" rel="noreferrer ugc">{source}</a>}
        </p>
      )}
      {correction && <p className="forum-correction"><b>Correction · {dateOf(correction.at)}</b> {correction.text}</p>}
    </div>
  );
}

export default function ForumPost({ post, act, compose, control, discussion = false, editorial = false }) {
  const { id, voted, votes, saved, libraryArticleId, mine, replyCount = 0 } = post;
  const replyLabel = replyCount === 1 ? 'reply' : 'replies';
  const replies = replyCount ? replyCount + ' ' + replyLabel : 'Reply';
  const { pathname, search } = useLocation();
  const bookmark = saved ? 'Bookmarked' : 'Bookmark';
  const vote = <><svg aria-hidden="true" width="16" height="12" viewBox="0 0 18 12"><path d="M2 10 9 2l7 8Z" /></svg>{votes || 0}</>;
  return (
    <article className="forum-row" data-post={id}>
      {act && !mine ? <button className="forum-vote" aria-pressed={voted} aria-label={'Recommend · ' + (votes || 0) + ' votes'}
        onClick={() => act(id + '/vote', { vote: !voted })}>{vote}</button>
        : <span className="forum-vote" title={mine ? 'Your post' : 'Sign in to recommend'}>{vote}</span>}
      <div>
        <Byline post={post} act={act} />
        <PostBody post={post} feed={!discussion} />
        {(discussion || editorial) && post.reason && <p className="forum-reason">
          <b>{post.counterclaim ? 'Counterclaim' : 'Why selected'}</b> · {post.reason}
        </p>}
        <div className="forum-actions">
          {!discussion && <Link className="forum-replies" to={thread(id)} aria-label={replies}>
            <Icon name="reply" />{replyCount || ''}<span>{replyCount ? replyLabel : 'Reply'}</span>
          </Link>}
          {act && <>
            {libraryArticleId
              ? <Link className="forum-library" to={buildCanonicalArticlePath(libraryArticleId)}
                state={{ fromForum: pathname + search }} title="Open in Library">
                <Icon name="tick" />In Library
              </Link>
              : <button className="forum-library" onClick={() => act(id + '/save', {}, 'Added to your private Library.')}>
                <Icon name="book" />Add to Library
              </button>}
            <button className="forum-secondary" aria-label={bookmark} title={bookmark + ' in Forum'} aria-pressed={saved}
              onClick={() => act(id + '/bookmark', { save: !saved }, saved ? 'Bookmark removed.' : 'Saved privately in Forum.')}>
              <Icon name="save" /><span>{bookmark}</span>
            </button>
            {post.kind !== 'quote' && <button className="forum-secondary" aria-label="Quote" title="Quote"
              onClick={() => compose({ kind: 'quote', sourceId: id, quote: post })}>
              <Icon name="quote" /><span>Quote</span>
            </button>}
            {mine && post.kind === 'finding' && <button onClick={() => control({ type: 'correct', post })}>Correct</button>}
            {mine ? <button onClick={() => control({ type: 'withdraw', post })}>Withdraw…</button>
              : <button className="forum-more" aria-label="Post options" onClick={() => control({ type: 'manage', post })}><Icon name="menu" /></button>}
          </>}
        </div>
      </div>
    </article>
  );
}
