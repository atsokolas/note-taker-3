import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ReadingDrag, ReadingRow, ReadingSection } from './ReadingDrag';
import { useFirstContent } from '../../navigation/firstContent';
import { setArticlePlacement } from '../../api/articles';
import { declineWriter, orderReading } from '../../api/readingRoom';
import { addWriter, markPieceRead, openPiece, readWriter } from '../../api/writers';
import { moveReadingItem, ReadingItemMove } from './ReadingMove';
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

export default function Reading({ shelves }) {
  const navigate = useNavigate();
  const { hash, key } = useLocation();
  const { list, failed, refresh, applyOrder } = useReading();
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
  const act = async (change, receipt, onSaved = refresh) => {
    if (busy) return;
    setBusy(true);
    say('');
    try {
      const result = await change();
      say(receipt || result);
      onSaved();
    } catch (error) {
      say(error.response?.data?.error || 'That change didn’t save. Try again.');
      refresh();
    } finally {
      setBusy(false);
    }
  };
  const drop = ({ item, lane, index }, targetLane, to = 0) => {
    const { label, placement } = readingSections[targetLane];
    if (lane === targetLane) {
      if (index === to || lane === 'saw') return;
      const rows = list[lane].slice();
      rows.splice(to, 0, rows.splice(index, 1)[0]);
      return act(
        () => orderReading(lane, rows.map(row => row.id)),
        'Reading order saved.',
        () => applyOrder(lane, rows)
      );
    }
    if (item.book) return;
    act(async () => {
      const articleId = await moveReadingItem(item, placement);
      if (targetLane !== 'saw') {
        const id = targetLane === 'next' && item.writer ? item.writer._id : articleId;
        const ids = list[targetLane].map(row => row.id);
        ids.splice(to, 0, id);
        try {
          await orderReading(targetLane, ids);
        } catch {
          return 'Added to ' + label + '. Drag it again to set the order.';
        }
      }
      return 'Moved to ' + label + '.';
    });
  };
  const empty = list && !list.reading.length && !list.next.length && !list.saw.length;
  const section = (lane, rows, placeholder) => {
    const { id, label } = readingSections[lane];
    if (!rows.length && !placeholder) return null;
    return <ReadingSection lane={lane}>
      <h2 id={id} tabIndex={-1}>{label}</h2>
      {!rows.length ? <p className="reading-hint">{placeholder}</p> : <ol>{rows.map((item, index) => {
        const { id, writer, ratio } = item;
        const menu = <ReadingItemMove item={item} current={readingSections[lane]} onMoved={refresh} />;
        const aging = lane === 'saw' && item.age > .75;
        return <ReadingRow key={id} item={item} lane={lane} index={index} count={rows.length} fading={aging} drop={drop}>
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
        </ReadingRow>;
      })}</ol>}
    </ReadingSection>;
  };

  return <ReadingDrag drop={drop}>
    {shelves}
    <main className="reading-list">
      <header className="reading-line" data-reading-drop="reading">
        <h1>Reading</h1>
        <LibraryPasteLink reading onSaved={() => { say(''); refresh(); }} onOpen={id => navigate('/library?articleId=' + id)} />
      </header>
      {failed ? <button type="button" onClick={refresh}>Couldn’t refresh Reading. Retry</button> : !list && <p role="status">Opening Reading…</p>}
      <div role="status">{busy ? 'Saving…' : message}</div>
      {list && <div aria-busy={busy} inert={busy}>
        {list.invitation && <Invitation offer={list.invitation} act={act} />}
        {empty && !target && <div className="reading-empty"><h2>Add your first article</h2><p>Paste a link above to save it in your Inbox. Paste a writer’s site to add their essays to Up next.</p></div>}
        {section('reading', list.reading, (!empty || target === readingSections.reading) && 'Drag an article here to start reading.')}
        {(!empty || target === readingSections.next) && section('next', list.next, <>Open your <Link to="#inbox">Inbox</Link> and choose “Add to Up next”.</>)}
        {(!empty || target === readingSections.saw) && section('saw', list.saw.slice(0, shown), 'New links and posts will appear here.')}
        {shown < list.saw.length && <button type="button" onClick={() => setShown(shown + 20)}>Show more</button>}
        {!!list.saw.length && <p className="reading-note">After {list.sawDays} days, Inbox items move to <Link to="/library?scope=underneath">Underneath</Link>.</p>}
        {!!list.finished.length && <details><summary>Completed writers</summary>{list.finished.map(w => <Link key={w.id} to={'/library/writers/' + w.id}>{w.name}</Link>)}</details>}
      </div>}
    </main>
  </ReadingDrag>;
}
