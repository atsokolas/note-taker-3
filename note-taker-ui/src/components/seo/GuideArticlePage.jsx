import React from 'react';
import useSeoMetadata from '../../hooks/useSeoMetadata';
import PublicSite from '../public/PublicSite';
import { buildArticleSchema, buildSoftwareApplicationSchema } from '../../seo/siteMetadata';
import publishingContent from '../../seo/publishingContent.json';
import { renderGuideBody } from '../../seo/publicLayout';

const { site } = publishingContent;
const guideLookup = new Map(publishingContent.guides.map(guide => [guide.slug, guide]));

const guideSchema = guide => [
  buildArticleSchema({
    headline: guide.heroTitle,
    description: guide.heroDescription,
    path: `/${guide.slug}`,
    authorName: site.authorName,
    datePublished: site.lastUpdated,
    dateModified: site.lastUpdated
  }),
  buildSoftwareApplicationSchema({ description: site.description, path: `/${guide.slug}` }),
  ...(guide.faq?.length ? [{
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: guide.faq.map(({ question, answer }) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer }
    }))
  }] : [])
];

export default function GuideArticlePage({ slug }) {
  const guide = guideLookup.get(slug);
  useSeoMetadata({
    title: guide.pageTitle,
    description: guide.heroDescription,
    canonicalPath: `/${slug}`,
    ogType: 'article',
    schema: guideSchema(guide)
  });

  return <PublicSite section="/guides" entry={slug} pageType="guide" markup={renderGuideBody(publishingContent, guide)} />;
}
