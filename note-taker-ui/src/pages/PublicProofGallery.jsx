import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getPublicProofRegistry, getPublicWikiComparison } from '../api/wiki';
import PublicSite from '../components/public/PublicSite';
import useSeoMetadata from '../hooks/useSeoMetadata';
import { buildCanonicalUrl, CANONICAL_HOST, SITE_NAME } from '../seo/siteMetadata';
import HOME from '../seo/homeCopy.json';
import { PUBLIC_PROOF_PRIVACY_STATEMENT, normalizePublicProofRegistry, publicComparisonId } from '../utils/maintenanceProof';
import ForkableWikis from '../onboarding/ForkableWikis';

export const buildPublicProofGallerySchema = (items = []) => ({
  '@context': 'https://schema.org',
  '@type': 'CollectionPage',
  name: 'Living Research Dossiers',
  headline: 'Living Research Dossiers',
  description: 'Public Noeis proof pages showing maintained source-grounded research dossiers.',
  url: buildCanonicalUrl('/proof'),
  mainEntityOfPage: buildCanonicalUrl('/proof'),
  isAccessibleForFree: true,
  inLanguage: 'en',
  publisher: {
    '@type': 'Organization',
    name: SITE_NAME,
    url: CANONICAL_HOST
  },
  mainEntity: {
    '@type': 'ItemList',
    numberOfItems: items.length,
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.title,
      url: buildCanonicalUrl(item.href || item.proofGrade.comparisonUrl),
      description: item.description,
      ...(item.maintenanceProof?.lastReviewedAt
        ? { dateReviewed: item.maintenanceProof.lastReviewedAt }
        : {}),
      ...(Array.isArray(item.page?.sourceRefs) && item.page.sourceRefs.length
        ? {
          citation: item.page.sourceRefs.slice(0, 8).map((source) => ({
            '@type': 'CreativeWork',
            name: source.title || source.url || 'Source',
            ...(source.url ? { url: source.url } : {})
          }))
        }
        : {})
    }))
  }
});

const initial = {
  items: [],
  registryState: 'loading',
  privacyStatement: PUBLIC_PROOF_PRIVACY_STATEMENT
};

const isProven = item => item.proofGrade?.grade === 'proven';
const isCandidate = item => item.proofGrade?.grade === 'candidate' && item.proofGrade.comparisonUrl;

function ProofSheet({ item, comparison }) {
  const { proofGrade, href } = item;
  const pulse = comparison?.proofPulse;
  const repository = [comparison?.repository?.owner, comparison?.repository?.repo].filter(Boolean).join('/');
  const publishedVersion = pulse?.publishedVersion || comparison?.current?.publishedHeadSha;
  const revisions = [
    ['Baseline', pulse?.baselineVersion || comparison?.baseline?.headSha],
    ['Published version', publishedVersion],
    ['Latest observed', pulse?.observedVersion || comparison?.current?.observedHeadSha]
  ].filter(([, value]) => value);
  const publishedWasKept = publishedVersion && pulse?.state === 'held_for_review' && pulse.acceptance?.eligible === false;

  return (
    <article className="public-site__proof-sheet">
      <div className="public-site__proof-top">
        <div>
          <p className="public-site__fine public-site__proof-state"><span aria-hidden="true" />{isProven(item) ? proofGrade.label || 'Proven' : 'Candidate comparison'}</p>
          <h2>{repository || item.title}</h2>
        </div>
        <p className="public-site__proof-limit">{isProven(item) ? 'Accepted public proof' : 'Claim-level proof is incomplete.'}</p>
      </div>
      <div className="public-site__proof-result">
        {pulse?.headline ? <p className="public-site__fine">Editorial decision</p> : null}
        {publishedWasKept ? <h3>Published version kept.</h3> : null}
        <p>{pulse?.headline || (isProven(item) ? item.maintenanceProof?.latestMaterialEvent?.summary : null) || proofGrade.reason}</p>
      </div>
      {revisions.length ? (
        <dl className="public-site__revisions">
          {revisions.map(([label, value]) => <div key={label}><dt>{label}</dt><dd><code>{value.slice(0, 7)}</code></dd></div>)}
        </dl>
      ) : null}
      <div className="public-site__actions public-site__proof-actions">
        {proofGrade.comparisonUrl ? <Link className="public-site__button" to={proofGrade.comparisonUrl}>Open the public comparison <span aria-hidden="true">↗</span></Link> : null}
        {href ? (
          <>
            <Link className="public-site__action" to={href}>Read maintained Wiki</Link>
            <Link className="public-site__action" to={`${href}?adopt=1`}>Add to my library</Link>
          </>
        ) : null}
      </div>
    </article>
  );
}

export default function PublicProofGallery() {
  const [registry, setRegistry] = useState(initial);
  const [comparison, setComparison] = useState(null);

  useEffect(() => {
    document.documentElement.classList.add('noeis-public-share');
    document.body.classList.add('noeis-public-share');
    return () => {
      document.documentElement.classList.remove('noeis-public-share');
      document.body.classList.remove('noeis-public-share');
    };
  }, []);

  useEffect(() => {
    let active = true;
    getPublicProofRegistry().then(payload => {
      if (active) setRegistry(normalizePublicProofRegistry(payload));
    }).catch(() => {
      if (active) setRegistry({ ...initial, registryState: 'error' });
    });
    return () => { active = false; };
  }, []);

  const { items, registryState, privacyStatement } = registry;
  const publicItems = useMemo(() => [...items.filter(isProven), ...items.filter(isCandidate)], [items]);
  const [primary, ...others] = publicItems;
  const compareId = publicComparisonId(primary?.proofGrade?.comparisonUrl);
  const pendingAcceptance = items.filter(item => item.proofGrade?.grade === 'acceptance_in_progress');

  useEffect(() => {
    if (!compareId) return undefined;
    let active = true;
    getPublicWikiComparison(compareId).then(payload => {
      if (active) setComparison(payload?.comparison || null);
    }).catch(() => {});
    return () => { active = false; };
  }, [compareId]);

  const schema = useMemo(() => buildPublicProofGallerySchema(publicItems), [publicItems]);
  useSeoMetadata({
    title: 'Living Research Dossiers | Noeis',
    description: 'Public Noeis proof pages showing maintained source-grounded research dossiers with references, freshness, and private graph data withheld.',
    canonicalPath: '/proof',
    ogType: 'website',
    robots: 'index,follow',
    schema
  });

  return (
    <PublicSite section="/proof" entry="proof" pageType="proof">
      <div className="public-proof-gallery" data-proof-registry-state={registryState}>
        <div className="public-site__wrap public-site__proof-hero">
          <h1>Inspect a real<br /> maintenance decision.</h1>
          <p className="public-site__deck">See what changed in a public repository, which edits reached review, and which version of its Wiki stayed published.</p>
          {primary ? (
            <section aria-label={isProven(primary) ? 'Flagship proof' : 'Candidate comparison'}>
              <ProofSheet item={primary} comparison={comparison} />
            </section>
          ) : (
            <p className="public-site__proof-empty" role="status">
              {registryState === 'loading' ? 'Checking the public evidence…' : registryState === 'error'
                ? 'The public evidence registry is temporarily unavailable.'
                : 'No public comparisons are available right now.'}
            </p>
          )}
        </div>
        <section className="public-site__wrap public-site__section public-site__proof-next">
          <div><h2>Follow a citation yourself.</h2><p>Open a public Wiki to read a claim alongside the passage it cites.</p>
            <Link className="public-site__action" to={HOME.evidenceCta.href}>{HOME.evidenceCta.label} <span aria-hidden="true">↗</span></Link>
          </div>
          <div><h2>What a visitor can see</h2><p>{privacyStatement}</p></div>
        </section>
        {others.length ? (
          <section className="public-site__wrap public-site__section" aria-label="More public evidence">
            <h2>More public evidence</h2>
            {others.map(item => <ProofSheet key={item.slot || item.href || item.proofGrade.comparisonUrl} item={item} />)}
          </section>
        ) : null}
        {pendingAcceptance.length ? (
          <section className="public-site__wrap public-site__section public-site__pending-proof" aria-label="Acceptance in progress">
            <h2>Acceptance in progress</h2>
            {pendingAcceptance.map(item => <p key={item.slot || item.title}>{item.title} · {item.proofGrade.label || 'Acceptance in progress'}</p>)}
          </section>
        ) : null}
        <div className="public-site__wrap"><ForkableWikis /></div>
      </div>
    </PublicSite>
  );
}
