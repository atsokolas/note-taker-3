import React from 'react';
import useSeoMetadata from '../hooks/useSeoMetadata';
import PublicSite from '../components/public/PublicSite';
import { CANONICAL_HOST } from '../seo/siteMetadata';
import publishingContent from '../seo/publishingContent.json';
import { renderGuidesBody } from '../seo/publicLayout';

const COPY = publishingContent.hubs.guides;
const markup = renderGuidesBody(publishingContent);
const schema = {
  '@context': 'https://schema.org',
  '@type': 'CollectionPage',
  name: COPY.title,
  url: `${CANONICAL_HOST}/guides`,
  description: COPY.description
};

export default function GuidesHub() {
  useSeoMetadata({ title: COPY.title, description: COPY.description, canonicalPath: '/guides', ogType: 'website', schema });
  return <PublicSite section="/guides" entry="guides" pageType="guide" markup={markup} />;
}
