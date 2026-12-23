import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getPublicEdition } from '../api/editions';
import EditionPaper from '../components/editions/EditionPaper';
import PublicShareUnavailable from '../components/PublicShareUnavailable';
import useSeoMetadata from '../hooks/useSeoMetadata';
import { issueLine, windowLine } from './editionModel';
import '../styles/editions.css';

const UNAVAILABLE = 'This paper is not published.';

/**
 * A paper someone published, read by a stranger.
 *
 * The snapshot the owner approved, not the live private issue. The server
 * already stripped the house; this page does not get a chance to hide it.
 */

const SharedEdition = () => {
  const { slug = '' } = useParams();
  const [edition, setEdition] = useState();

  useEffect(() => {
    let cancelled = false;
    setEdition(undefined);
    getPublicEdition(slug)
      .then((found) => { if (!cancelled) setEdition(found ?? null); })
      .catch(() => {
        /* A revoked link deletes its row, so this is the same answer as a
           link that never existed — which is the point of deleting it. */
        if (!cancelled) setEdition(null);
      });
    return () => { cancelled = true; };
  }, [slug]);

  const title = edition ? `${edition.title} · Noeis` : 'Noeis';
  const description = edition
    ? (edition.standfirst
      || [windowLine(edition), issueLine(edition)].filter(Boolean).join(' · ')
      || edition.title)
    : UNAVAILABLE;

  useSeoMetadata({
    title,
    description,
    canonicalPath: `/share/editions/${slug}`,
    robots: 'noindex,nofollow'
  });

  if (!edition) {
    return (
      <main className="edition edition--public" aria-busy={edition === undefined}>
        {edition === undefined
          ? <p className="editions__quiet" role="status">Opening…</p>
          : <PublicShareUnavailable>{UNAVAILABLE}</PublicShareUnavailable>}
      </main>
    );
  }

  return (
    <main className="edition edition--public" data-testid="shared-edition">
      {edition.correction ? <p>Correction · {new Date(edition.correction.at).toLocaleDateString()} · {edition.correction.text}</p> : null}
      <EditionPaper edition={edition} />
      <footer className="edition__colophon">
        <p>
          Every finding says what it doesn’t show. That’s the difference
          between this and a list of links.
        </p>
        <Link className="edition__colophon-cta" to="/register">Keep your own →</Link>
      </footer>
    </main>
  );
};

export default SharedEdition;
