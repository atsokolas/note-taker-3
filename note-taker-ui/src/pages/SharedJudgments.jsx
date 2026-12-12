import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { getPublicWikiPage } from '../api/wiki';
import { PublicWikiMasthead, PublicWikiUnavailable, usePublicShareScrollSurface } from '../components/wiki/PublicWikiChrome';
import useSeoMetadata from '../hooks/useSeoMetadata';
import { formatDay } from './PublicCasebook';
import RouteLoadingFallback from '../layout/RouteLoadingFallback';

// The URL is a reading list, never a grant. Recheck each page through the
// public casebook endpoint even when the visitor happens to be signed in.
export default function SharedJudgments() {
  usePublicShareScrollSurface();
  const { hash = '' } = useLocation();
  const [result, setResult] = useState(null);
  useSeoMetadata({ title: 'Judgment ledger · Noeis', canonicalPath: '/share/judgments', robots: 'noindex,nofollow' });
  useEffect(() => {
    let live = true;
    const ids = [...new Set(hash.slice(1).split(',').filter(id => /^[a-f0-9]{24}$/i.test(id)))].slice(0, 5);
    Promise.all(ids.map(async id => {
      try {
        const { casebook } = await getPublicWikiPage(id, { ledger: true });
        const day = formatDay(casebook?.claim?.bornAt);
        if (!day || !casebook?.claim?.text || !casebook?.criterion) return null;
        const verdict = casebook.verdicts?.filter(row => row.label && formatDay(row.recordedAt)
          && new Date(row.recordedAt) >= new Date(casebook.claim.bornAt)).at(-1);
        return { id, day, text: casebook.claim.text, test: casebook.criterion, verdict };
      } catch {
        return null;
      }
    })).then(rows => { if (live) setResult({ hash, rows: rows.filter(Boolean) }); });
    return () => { live = false; };
  }, [hash]);
  const rows = result?.hash === hash ? result.rows : null;
  return (
    <main className="shared-wiki-page is-casebook">
      <PublicWikiMasthead sharePath={rows?.length ? '/share/judgments#' + rows.map(row => row.id).join(',') : ''} />
      {!rows ? <RouteLoadingFallback label="Loading judgments" /> : !rows.length ? <PublicWikiUnavailable /> : (
        <article className="public-casebook public-judgments">
          <header className="public-casebook__hero"><h1>Judgment ledger</h1></header>
          {rows.map(row => (
            <section key={row.id}>
              <h2>Held {row.day}</h2>
              <p><Link to={`/share/wiki/${row.id}`}>{row.text}</Link></p>
              <p>What would change my mind</p>
              <blockquote>{row.test}</blockquote>
              {row.verdict && <p><strong>{row.verdict.label}</strong> · {formatDay(row.verdict.recordedAt)}</p>}
            </section>
          ))}
        </article>
      )}
    </main>
  );
}
