import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { buildCanonicalUrl } from '../../seo/siteMetadata';
import '../../styles/public-wiki-reading.css';

export const usePublicShareScrollSurface = () => {
  useEffect(() => {
    document.documentElement.classList.add('noeis-public-share');
    document.body.classList.add('noeis-public-share');
    return () => {
      document.body.classList.remove('noeis-public-share');
      document.documentElement.classList.remove('noeis-public-share');
    };
  }, []);
};

export function PublicWikiMasthead({ sharePath }) {
  const [copyStatus, setCopyStatus] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(buildCanonicalUrl(sharePath));
      setCopyStatus('Link copied');
    } catch (_) {
      setCopyStatus('Copy the page link from your browser’s address bar.');
    }
  };
  return (
    <nav className="shared-wiki-page__topbar public-wiki-masthead" aria-label="Shared wiki navigation">
      <Link to="/" className="shared-wiki-page__brand">Noeis</Link>
      <span className="public-wiki-masthead__label">Public Wiki</span>
      <Link to="/" className="shared-wiki-page__home">Open Noeis</Link>
      {sharePath ? <button type="button" onClick={copy}>Copy page link</button> : null}
      <span aria-live="polite">{copyStatus}</span>
    </nav>
  );
}

export function PublicWikiUnavailable({ collectionPath, collectionTitle }) {
  return (
    <section className="shared-wiki-page__state public-wiki-unavailable">
      <h1>This share is unavailable.</h1>
      <p>If someone sent you this link, ask them for a current one.</p>
      <Link className="public-wiki-unavailable__browse" to="/examples">Browse public Wikis <span aria-hidden="true">→</span></Link>
      {collectionPath ? (
        <Link className="public-wiki-reading__back" to={collectionPath}>Back to {collectionTitle}</Link>
      ) : null}
    </section>
  );
}
