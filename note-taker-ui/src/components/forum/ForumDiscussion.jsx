import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { dateOf, useForum } from './useForum';
import { Avatar, Icon, PostBody, thread } from './ForumPost';

function ReplyForm({ post, parent, cancel, act }) {
  const [preview, setPreview] = useState(null);
  const submit = event => {
    event.preventDefault();
    setPreview(Object.fromEntries(new FormData(event.currentTarget)));
  };
  const publish = async () => {
    if (await act(post.id + '/reply', { ...preview, parentId: parent?.id }, 'Reply posted.')) cancel();
  };
  return <div className="forum-box">
    <form onSubmit={submit} hidden={Boolean(preview)}>
      <label>Public name<input name="byline" required maxLength={80} autoComplete="off" /></label>
      <label>{parent ? 'Reply to ' + parent.byline : 'Your reply'}
        <textarea name="body" maxLength={800} required placeholder="Add a question, an example or another view…" />
      </label>
      <label>Source URL (optional)<input name="url" type="url" maxLength={2000} placeholder="https://" /></label>
      <div className="forum-actions">
        <button type="button" onClick={cancel}>Cancel</button>
        <button className="forum-primary">Preview reply</button>
      </div>
    </form>
    {preview && <>
      <strong>Public reply by {preview.byline}</strong>
      <p className="forum-thought">{preview.body}</p>
      <p>{preview.url}</p>
      <div className="forum-actions">
        <button onClick={() => setPreview(null)}>Edit</button>
        <button className="forum-primary" onClick={publish}>Post public reply</button>
      </div>
    </>}
  </div>;
}

function EditorialPick({ id, act }) {
  return <details className="forum-box">
    <summary>Editorial selection</summary>
    <form onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      act(id + '/pick', { priority: Number(fields.get('priority')), reason: fields.get('reason'), counterclaim: fields.has('counterclaim') }, 'Selected for Today.');
    }}>
      <label>Priority<input name="priority" type="number" min="1" required /></label>
      <label>Why today?<textarea name="reason" maxLength={220} required /></label>
      <label><input type="checkbox" name="counterclaim" /> Independent counterclaim</label>
      <button className="forum-primary">Select for Today</button>
    </form>
  </details>;
}

export function Discussion({ post, act, control, editor }) {
  const [target, setTarget] = useState(null);
  const replies = post.replies || [];
  const children = new Map();
  const ids = new Set(replies.map(r => r.id));
  replies.forEach(reply => {
    const parent = ids.has(reply.parentId) ? reply.parentId : null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(reply);
  });
  const form = parent => <ReplyForm {...{ post, parent, act }} cancel={() => setTarget(null)} />;
  const branch = (parent, depth) => children.get(parent)?.map(reply => (
    <article key={reply.id} className={depth > 0 && depth < 3 ? 'forum-nested' : ''}>
      <div className="forum-byline">
        <strong><Avatar name={reply.byline} />{reply.byline}</strong>
        <time dateTime={reply.at}>{dateOf(reply.at)}</time>
      </div>
      <p className="forum-thought">{reply.body}</p>
      <div className="forum-actions">
        {reply.url && <a href={reply.url} target="_blank" rel="noreferrer">{new URL(reply.url).hostname} <Icon name="out" /></a>}
        {act && <button onClick={() => setTarget(reply.id)}><Icon name="reply" />Reply</button>}
        {act && !reply.mine && <button aria-label="Reply options" onClick={() => control({ type: 'manage', post, reply })}><Icon name="menu" /></button>}
      </div>
      {target === reply.id && form(reply)}
      {branch(reply.id, depth + 1)}
    </article>
  ));
  return (
    <section className="forum-discussion">
      <div className="forum-line">
        <h2>Discussion{replies.length ? ' · ' + replies.length : ''}</h2>
        {act && target !== 'post' && <button className="forum-primary" onClick={() => setTarget('post')}>Reply</button>}
      </div>
      {!act && <a href="/login">Sign in to respond or save privately →</a>}
      {target === 'post' && form(null)}
      {!replies.length && !target && <p>What would you add to this idea?</p>}
      {branch(null, 0)}
      {editor && <EditorialPick id={post.id} act={act} />}
    </section>
  );
}

function Correction({ post, finish }) {
  const { data, error } = useForum('/' + post.id + '/correction');
  return data ? <>
    <PostBody post={data.preview} />
    <form onSubmit={e => {
      e.preventDefault();
      finish('correct', { correction: e.currentTarget.elements.note.value, previewHash: data.previewHash }, 'Finding corrected.');
    }}>
      <label>What changed?<textarea name="note" maxLength={300} required /></label>
      <button className="forum-primary">Publish correction</button>
    </form>
  </> : <p role="status">{error || 'Checking the latest finding…'}</p>;
}

export function Controls({ selection, act, close, onRemoved, notice }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const { type, post, reply } = selection;
  const target = reply || post;
  const finish = async (action, body, message) => {
    if (await act(post.id + '/' + action, { ...body, replyId: reply?.id }, message)) {
      close();
      if (!reply && ['mute', 'block'].includes(action)) onRemoved();
    }
  };
  const withdraw = async scope => {
    if (await act(post.id + '?scope=' + scope, null, 'Post withdrawn.', 'delete')) {
      close();
      onRemoved();
    }
  };
  const titles = { correct: 'Correct this finding', manage: target?.byline, withdraw: 'Withdraw this post?', ranking: 'How Top works' };
  return (
    <dialog className="forum-panel forum-box" ref={ref} aria-labelledby="forum-panel-title" onCancel={close}>
      <div className="forum-line">
        <h2 id="forum-panel-title">{titles[type]}</h2>
        <button aria-label="Close" onClick={close}><Icon name="close" /></button>
      </div>
      {type === 'ranking' && <p>Recent posts rise when readers recommend them or join the discussion. Each person counts once. Switch to New for everything in time order, or Following for the people you choose.</p>}
      {type === 'correct' && <Correction post={post} finish={finish} />}
      {type === 'withdraw' && <>
        <p>The post, its replies and quoted previews will leave Forum. Your private original stays yours. Outside copies may remain.</p>
        {post.kind === 'edition' ? <>
          <button onClick={() => withdraw('forum')}>Remove from Forum and keep Edition link</button>
          <button onClick={() => withdraw('issue')}>Remove from Forum and revoke Edition link</button>
        </> : <button className="forum-primary" onClick={() => withdraw('forum')}>Confirm withdrawal</button>}
        <button onClick={close}>Cancel</button>
      </>}
      {type === 'manage' && <>
        <p>Manage whose posts you see. You can change these choices under Hidden people.</p>
        <div className="forum-actions">
          <button onClick={() => finish('mute', { mute: true }, 'Muted.')}>Mute</button>
          <button onClick={() => finish('block', { block: true }, 'Blocked.')}>Block</button>
        </div>
        <form onSubmit={e => {
          e.preventDefault();
          finish('report', { reason: e.currentTarget.elements.reason.value }, 'Report sent to the moderators.');
        }}>
          <label>Report this {reply ? 'reply' : 'post'} to moderators
            <textarea name="reason" required maxLength={300} placeholder="What should we review?" />
          </label>
          <button className="forum-primary">Send report</button>
        </form>
      </>}
      {notice && <p role="alert">{notice}</p>}
    </dialog>
  );
}

export function ManageList({ view, data, act }) {
  const hidden = view === 'hidden';
  const entries = hidden ? data.people : data.reports;
  return (
    <section className="forum-manage">
      <h2>{hidden ? 'Hidden people' : 'Moderation'}</h2>
      {!entries.length && <p>{hidden ? 'Nobody muted or blocked.' : 'No open reports.'}</p>}
      {entries.map(row => {
        const update = (action, params) => act(row.postId + '/' + action, { ...params, replyId: row.replyId }, 'Updated.');
        return <article key={row.id || row.postId + (row.replyId || '')}>
          <b>{row.byline}</b>
          {!hidden && <>
            <p><Link to={thread(row.postId)}>{row.title || row.why}</Link></p>
            <p>{row.body}</p>
            <p>Reported · {row.reason}</p>
          </>}
          <div className="forum-actions">
            {row.muted && <button onClick={() => update('mute', { mute: false })}>Unmute</button>}
            {row.blocked && <button onClick={() => update('block', { block: false })}>Unblock</button>}
            {!hidden && <>
              <button onClick={() => update('moderate', { decision: 'dismiss' })}>Dismiss report</button>
              <button onClick={() => update('moderate', { decision: 'remove' })}>Remove {row.replyId ? 'reply' : 'post'}</button>
            </>}
          </div>
        </article>;
      })}
    </section>
  );
}
