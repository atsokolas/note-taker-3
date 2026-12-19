import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useFirstContent } from '../../navigation/firstContent';
import { setArticlePlacement } from '../../api/articles';
import { declineWriter, orderReading } from '../../api/readingRoom';
import { addWriter, markPieceRead, openPiece, readWriter } from '../../api/writers';
import { ReadingItemMove } from './ReadingMove';
import LibraryPasteLink from './LibraryPasteLink';
import WriterCover from './WriterCover';
import { lastDay } from './Writers';
import { duration, readPath, useReading } from './readingModel';
import { readingSections } from './LibraryLinks';

function Contents({ writer }) {
  const [volume, setVolume] = useState();
  const href = '/library/writers/' + writer._id;
  const open = e => {
    if (e.currentTarget.open && !volume) readWriter(writer._id).then(setVolume, () => setVolume(null));
  };
  const order = volume?.pieces.slice() || [];
  if (writer.newestFirst) order.reverse();
  const ribbon = order.findIndex(piece => piece.index === writer.current.index);
  const pieces = [...order.slice(ribbon + 1), ...order.slice(0, ribbon)].filter(piece => !piece.read);
  return <details className="reading-contents" onToggle={open}>
    <summary>Contents</summary>
    <div>
      <Link to={href}>View all essays</Link>
      <span>{writer.count} pieces. Finish by {lastDay(writer.count - writer.read)} at one essay a day.</span>
      {volume === undefined ? 'Loading essays…' : null}
      {volume === null ? 'Couldn’t load the essays.' : null}
      {pieces.slice(0, 3).map(piece => <Link key={piece.index} to={href + '?piece=' + piece.index}>No. {piece.number}　{piece.title}</Link>)}
    </div>
  </details>;
}

function Invitation({ offer, act }) {
  return <aside className="reading-offer">
    <WriterCover name={offer.name} />
    <div>
      <h2>{offer.name === offer.site ? 'Collect essays from ' + offer.site + '?' : 'Collect essays by ' + offer.name + '?'}</h2>
      <p>{offer.started
        ? <>You’re partway through <cite>{offer.other}</cite>. Add the full collection without losing your place.</>
        : <>You saved <cite>{offer.other}</cite> and <cite>{offer.title}</cite>. Add the full collection to Reading.</>}</p>
      <button type="button" onClick={() => act(() => addWriter(offer.site), 'Writer added to Reading.')}>Collect essays</button>
      <button type="button" onClick={() => act(() => declineWriter(offer.site), 'Essays kept separate.')}>Keep separate</button>
    </div>
  </aside>;
}

function Grip({ item, index, last, move }) {
  const [menu, show] = useState(false);
  const [target, setTarget] = useState(null);
  const targetAt = e => document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-position]');
  const end = e => {
    const at = targetAt(e)?.dataset.position;
    setTarget(null);
    if (at !== undefined && Number(at) !== index) move(index, Number(at));
    else show(!menu);
  };
  return <div className="reading-grip">
    <button type="button" aria-expanded={menu} aria-label={'Reorder ' + item.title}
      onClick={e => { if (!e.detail) show(!menu); }}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); setTarget(index); }}
      onPointerMove={e => { if (target !== null) setTarget(Number(targetAt(e)?.dataset.position)); }}
      onPointerCancel={() => setTarget(null)} onPointerUp={end}>
      <svg width="10" height="18" aria-hidden="true">{[3,8,13].map(y => <path key={y} d={'M1 ' + y + 'h2m3 0h2'} stroke="currentColor" strokeWidth="2" />)}</svg>
    </button>
    {target !== null && Number.isFinite(target) && target !== index && <small>Move to {target + 1}</small>}
    {menu && <div>
      {index > 0 && <button type="button" onClick={() => { show(false); move(index, index-1); }}>Up</button>}
      {!last && <button type="button" onClick={() => { show(false); move(index, index+1); }}>Down</button>}
    </div>}
  </div>;
}

export default function Reading({ shelves }) {
  const navigate = useNavigate();
  const { hash, key } = useLocation();
  const { list, failed, refresh } = useReading();
  const [message, say] = useState('');
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(20);
  useFirstContent(list || failed);
  const ready = Boolean(list);
  const target = Object.values(readingSections).find(entry => '#' + entry.id === hash);
  useEffect(() => {
    if (!ready || !target) return;
    const heading = document.getElementById(target.id);
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView?.({ block: 'start' });
  }, [target, key, ready]);
  const act = async (change, receipt = '') => {
    if (busy) return;
    setBusy(true);
    say('');
    try {
      await change();
      say(receipt);
      refresh();
    } catch (error) {
      say(error.response?.data?.error || 'That change didn’t save. Try again.');
    } finally { setBusy(false); }
  };
  const move = (from, to) => {
    const ids = list.next.map(item => item.id);
    if (to >= ids.length) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    act(() => orderReading(ids), 'Reading order saved.');
  };
  const empty = list && !list.reading.length && !list.next.length && !list.saw.length;
  const section = (lane, rows, placeholder) => {
    const { id, label } = readingSections[lane];
    if (!rows.length && !placeholder) return null;
    return <section className={'reading-section is-' + lane} aria-labelledby={id}>
      <h2 id={id} tabIndex={-1}>{label}</h2>
      {!rows.length ? <p className="reading-hint">{placeholder}</p> : <ol>{rows.map((item, index) => {
        const { id, writer, ratio } = item;
        const menu = <ReadingItemMove item={item} current={readingSections[lane]} onMoved={refresh} />;
        const aging = lane === 'saw' && item.age > .75;
        return <li className="reading-row" key={id} data-fading={aging || undefined} data-position={lane === 'next' ? index : undefined}>
          {lane === 'next' && rows.length > 1 && <Grip item={item} index={index} last={index === rows.length - 1} move={move} />}
          {writer && <Link className="reading-cover" aria-label={writer.name + ' contents'} to={'/library/writers/' + writer._id}><WriterCover name={writer.name} /></Link>}
          <div className="reading-title">
            <Link to={readPath(item)} state={{ resumeReading: true }}>{item.title}</Link>
            <small>{writer ? writer.name + ', No. ' + writer.current.number + ' of ' + writer.count : item.via || item.reason || item.by}
              {aging && ' · ' + Math.floor(item.age * list.sawDays / 7) + ' weeks ago'}</small>
          </div>
          {lane === 'reading' && ratio > 0 && <progress aria-label="Reading progress" value={ratio} max="1" />}
          <span className="reading-time">
            {lane === 'next' && writer && !item.minutes
              ? <button type="button" onClick={() => act(() => openPiece(writer._id, writer.current.index), 'Saved the essay in Library.')}>Get reading time</button>
              : duration(item)}
          </span>
          {lane === 'reading' && <div className="reading-actions">
            <Link to={readPath(item)} state={{ resumeReading: true }}>{ratio || item.book ? 'Resume' : 'Start reading'}</Link>
            {menu}
            {!item.book && <button type="button" onClick={() => act(() => writer ? markPieceRead(writer._id, writer.current.index) : setArticlePlacement(id, 'stream'), 'Marked as read.')}>Mark as read</button>}
          </div>}
          {lane === 'next' && <span className="reading-when">
            {item.minutes ? (item.left || item.minutes) <= list.shortMinutes ? 'tonight' : 'this weekend' : ''}
            {menu}
          </span>}
          {lane === 'saw' && <div className="reading-actions">
            <button type="button" onClick={() => act(() => setArticlePlacement(id, 'later'), 'Added to Up next.')}>Add to Up next</button>
            <button type="button" onClick={() => act(() => setArticlePlacement(id, 'reading'), 'Added to Reading now.')}>Reading now</button>
            <button type="button" onClick={() => act(() => setArticlePlacement(id, 'stream'), 'Moved to Underneath.')}>Archive</button>
          </div>}
          {writer && <Contents writer={writer} />}
        </li>;
      })}</ol>}
    </section>;
  };

  return <div className="library-catalogue-layout">
    {shelves}
    <main className="reading-list">
      <header className="reading-line">
        <h1>Reading</h1>
        <LibraryPasteLink reading onSaved={() => { say(''); refresh(); }} onOpen={id => navigate('/library?articleId=' + id)} />
      </header>
      {failed ? <button type="button" onClick={refresh}>Couldn’t refresh Reading. Retry</button> : !list && <p role="status">Opening Reading…</p>}
      <div role="status">{busy ? 'Saving…' : message}</div>
      {list && <div aria-busy={busy} inert={busy}>
        {list.invitation && <Invitation offer={list.invitation} act={act} />}
        {empty && !target && <div className="reading-empty"><h2>Add your first article</h2><p>Paste a link above to save it in your Inbox. Paste a writer’s site to add their essays to Up next.</p></div>}
        {section('reading', list.reading, target === readingSections.reading && 'No articles in progress.')}
        {(!empty || target === readingSections.next) && section('next', list.next, <>Open your <Link to="#inbox">Inbox</Link> and choose “Add to Up next”.</>)}
        {(!empty || target === readingSections.saw) && section('saw', list.saw.slice(0, shown), 'New links and posts will appear here.')}
        {shown < list.saw.length && <button type="button" onClick={() => setShown(shown + 20)}>Show more</button>}
        {!!list.saw.length && <p className="reading-note">After {list.sawDays} days, Inbox items move to <Link to="/library?scope=underneath">Underneath</Link>.</p>}
        {!!list.finished.length && <details><summary>Completed writers</summary>{list.finished.map(w => <Link key={w.id} to={'/library/writers/' + w.id}>{w.name}</Link>)}</details>}
      </div>}
    </main>
  </div>;
}
