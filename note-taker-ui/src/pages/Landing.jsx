import React, { useEffect, useState } from 'react';
import { getPublicWikiCollection } from '../api/wiki';
import PublicSite from '../components/public/PublicSite';
import useSeoMetadata from '../hooks/useSeoMetadata';
import HOME from '../seo/homeCopy.json';
import { renderLandingIntro, renderLandingSections, renderLandingSpecimen } from '../seo/publicLayout';

const [collectionSlug, entryId] = HOME.evidenceCta.href.split('/').slice(-2).map(decodeURIComponent);
const intro = { __html: renderLandingIntro() };
const sections = { __html: renderLandingSections() };

const readSpecimen = collection => {
  const page = collection?.pages?.find(item => item._id === entryId || item.slug === entryId);
  const claims = page?.body?.content?.flatMap(block => block.type === 'paragraph' ? block.content || [] : []) || [];
  for (const claim of claims) {
    const citations = claim.marks?.find(mark => mark.type === 'claim')?.attrs?.citationIndexes || [];
    for (const sourceNumber of citations) {
      const source = page.sourceRefs?.[sourceNumber - 1];
      if (claim.text && source?.title && source?.snippet && /^https?:\/\//i.test(source.url || '')) {
        return { title: page.title, collectionName: collection.name, claim: claim.text, source, sourceNumber };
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

  useEffect(() => {
    let active = true;
    getPublicWikiCollection(collectionSlug).then(({ collection }) => {
      if (active) setSpecimen(readSpecimen(collection));
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  return (
    <PublicSite entry="home" pageType="home">
      <div className="public-site__wrap public-site__home-hero">
        <div className="public-site__home-intro" dangerouslySetInnerHTML={intro} />
        <figure className="public-site__specimen" dangerouslySetInnerHTML={{ __html: renderLandingSpecimen(HOME, specimen) }} />
      </div>
      <div dangerouslySetInnerHTML={sections} />
    </PublicSite>
  );
}
