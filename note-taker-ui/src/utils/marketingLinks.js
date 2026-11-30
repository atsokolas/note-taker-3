const buildMarketingHref = (href, { entry = '', cta = '', pageType = 'marketing' } = {}) => {
  const normalizedHref = String(href || '').trim();
  if (!normalizedHref.startsWith('/')) return normalizedHref;
  const url = new URL(normalizedHref, 'https://www.noeis.io');
  url.searchParams.set('via', 'marketing');
  if (entry) url.searchParams.set('entry', entry);
  if (cta) url.searchParams.set('cta', cta);
  if (pageType) url.searchParams.set('page_type', pageType);
  return `${url.pathname}${url.search}${url.hash}`;
};

module.exports = { buildMarketingHref };
