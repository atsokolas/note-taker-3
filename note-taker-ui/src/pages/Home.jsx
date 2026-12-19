import { useFirstContent } from '../navigation/firstContent';
import RouteLoadingFallback from '../layout/RouteLoadingFallback';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { answerThread } from '../api/home';
import { TourButton } from '../tour/TourContext';
import Evening from '../components/home/Evening';
import ThreadPassages from '../components/home/ThreadPassages';
import { ThreadAnswers } from './Thread';
import { CameBack, ForNow, Kept, Underneath, useHome } from '../components/home/Depths';
import EscherStair from '../components/home/EscherStair';
import { formedAcross, pathOf } from '../components/home/homeModel';
import { wikiReadPath } from '../utils/wikiFeatureFlags';
import useDocumentTitle from '../hooks/useDocumentTitle';

/* Home: three depths of the same reading. What you keep for good, what you
   are reading for now, which sinks on its own, and underneath, everything
   else: not gone, only out of sight, and now and then one old mark rises
   beside a new one. Nothing here asks to be done. */
export default function Home() {
  useDocumentTitle('Home');

  const [cameRound, setCameRound] = useState(false);
  const { home, failed, read, keep, putAside } = useHome();
  useFirstContent(home || failed);
  const recent = home?.forNow?.[0];
  return (
    <main className="home home--today">
      <header className="home__masthead">
        <h1>{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</h1>
        <p className="home__round" role="status">{cameRound ? 'You’ve come back to where you started.' : ''}</p>
      </header>
      <Evening shortReads={home?.shortReads} kept={home?.kept}>
        <TourButton source={recent && { _id: recent.articleId, title: recent.title }} />
      </Evening>
      {home?.review && <MorningReview review={home.review} />}
      {home ? !home.shortReads && <Depths home={home} keep={keep} putAside={putAside} read={read} /> : (
        failed ? <p className="home__quiet" role="alert">Home could not be read just now. <button type="button" onClick={read}>Retry</button></p>
          : <RouteLoadingFallback label="Loading your reading" />
      )}
      {home && !home.shortReads && <EscherStair onClimb={() => setCameRound(true)} />}
    </main>
  );
}

function MorningReview({ review: { proposal, book, finished, sunday } }) {
  if (!proposal && !book && !finished) return null;
  return (
    <section className="home__review" aria-labelledby="home-review">
      <h2 id="home-review">{sunday ? 'Sunday review' : 'Worth a look'}</h2>
      {finished > 0 && <p><Link to="/away">{finished} {finished === 1 ? 'handoff finished' : 'handoffs finished'} in the last seven days</Link></p>}
      {book && <p>Your last mark in <Link to={`/books/${book.id}`}>{book.title}</Link> was a week ago.</p>}
      {proposal && <p><Link to={wikiReadPath(proposal.id, 'review=1')}>Review the proposed change to {proposal.title}</Link>
        {' · '}{proposal.days === 1 ? '1 day ago' : `${proposal.days} days ago`}</p>}
    </section>
  );
}

function Depths({ home, keep, putAside, read }) {
  const answer = choice => answerThread(home.forming.threadId, choice).then(read);
  return (
    <div className="home__depths" data-forming={Boolean(home.forming) || undefined}>
      <section className="home__kept" aria-labelledby="home-kept">
        <div className="home__section-head">
          <h2 id="home-kept">Kept</h2>
          <Link to="/library?scope=kept">See all kept <span aria-hidden="true">→</span></Link>
        </div>
        <Kept kept={home.kept} asks={home.asks} onKeep={keep} onNotNow={putAside}
          empty="Nothing kept yet. Keep what matters for good: a whole source, one passage, or a thread when one forms." />
      </section>

      {home.forming && (
        <section className="home__forming" aria-labelledby="home-forming">
          <h2 id="home-forming">Something’s forming <span>{formedAcross(home.forming.marks)}, keep saying one thing.</span></h2>
          <ThreadPassages marks={home.forming.marks.slice(0, 2)} />
          <div className="home__forming-actions">
            <Link to={pathOf({ threadId: home.forming.threadId })}>Open thread <span aria-hidden="true">→</span></Link>
            <ThreadAnswers onAnswer={answer} />
          </div>
        </section>
      )}

      <section className="home__now" aria-labelledby="home-now">
        <div className="home__section-head">
          <h2 id="home-now">For now</h2>
          <Link to="/library?scope=for-now">See recent reading <span aria-hidden="true">→</span></Link>
        </div>
        <ForNow works={home.forNow} empty="Nothing lately. What you read and mark rests here for a while, then sinks." />
      </section>

      <section className="home__under" aria-labelledby="home-under">
        <h2 id="home-under">Underneath</h2>
        <Underneath underneath={home.underneath} />
        <Link to="/library?scope=underneath">Open older reading <span aria-hidden="true">→</span></Link>
        {home.cameBack && <CameBack pair={home.cameBack} onKeep={keep} />}
      </section>
    </div>
  );
}
