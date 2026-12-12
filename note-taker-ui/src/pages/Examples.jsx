import React from 'react';
import useSeoMetadata from '../hooks/useSeoMetadata';
import PublicSite from '../components/public/PublicSite';
import { renderExamplesBody } from '../seo/publicLayout';
import { CANONICAL_HOST } from '../seo/siteMetadata';
import publishingContent from '../seo/publishingContent.json';
import examples from '../seo/publicExamples.json';
const COPY = publishingContent.hubs.examples;

const examplesSchema = {
  '@context': 'https://schema.org',
  '@type': 'CollectionPage',
  name: COPY.headline,
  url: `${CANONICAL_HOST}/examples`,
  description: COPY.description,
  hasPart: examples.map((example) => ({
    '@type': 'CreativeWork',
    name: example.title,
    url: `${CANONICAL_HOST}${example.href}`,
    description: example.description
  }))
};

const Examples = () => {
  useSeoMetadata({
    title: COPY.title,
    description: COPY.description,
    canonicalPath: '/examples',
    ogType: 'website',
    schema: examplesSchema
  });

  return <PublicSite section="/examples" entry="examples" pageType="examples" markup={renderExamplesBody(COPY)} />;
};

export default Examples;
