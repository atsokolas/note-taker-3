import React, { useState } from 'react';
import { getPublicWikiCollection } from '../api/wiki';
import PublicSite from '../components/public/PublicSite';
import useSeoMetadata from '../hooks/useSeoMetadata';
import HOME from '../seo/homeCopy.json';
import { renderLandingPath, renderLandingExamples } from '../seo/publicLayout';

const [collectionSlug, entryId] = HOME.evidenceCta.href.split('/').slice(-2).map(decodeURIComponent);
const path = { __html: renderLandingPath() };

const readSpecimen = collection => {
  const page = collection?.pages?.find(item => item._id === entryId || item.slug === entryId);
  const claims = page?.body?.content?.flatMap(block => block.type === 'paragraph' ? block.content || [] : []) || [];
  for (const claim of claims) {
    const citations = claim.marks?.find(mark => mark.type === 'claim')?.attrs?.citationIndexes || [];
    for (const sourceNumber of citations) {
      const source = page.sourceRefs?.[sourceNumber - 1];
      if (claim.text && source?.title && source?.snippet && /^https?:\/\//i.test(source.url || '')) {
        return { title: page.title, claim: claim.text, source };
      }
    }
  }
  return null;
};

export default function Landing() {
  const [specimen, setSpecimen] = useState(null);
  useSeoMetadata({
    title: HOME.title,
    description: HOME.description,
    canonicalPath: '/',
    ogType: 'website'
  });

  const openExamples = event => {
    if (!event.currentTarget.open || specimen !== null) return;
    setSpecimen(false);
    getPublicWikiCollection(collectionSlug).then(({ collection }) => {
      setSpecimen(readSpecimen(collection) || false);
    }).catch(() => setSpecimen(null));
  };

  return (
    <PublicSite entry="home" pageType="home">
      <div dangerouslySetInnerHTML={path} />
      <details className="public-site__wrap garden__examples" onToggle={openExamples}>
        <summary>{HOME.more}</summary>
        <div dangerouslySetInnerHTML={{ __html: renderLandingExamples(HOME, specimen) }} />
      </details>
    </PublicSite>
  );
}
