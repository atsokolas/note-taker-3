import React from 'react';
import { useNavigate } from 'react-router-dom';
import { publicSkipLabel, renderPublicMasthead, renderPublicFooter } from '../../seo/publicLayout';
import { trackGuideCta, trackMarketingCta } from '../../utils/marketingAnalytics';

export default function PublicSite({ section, entry, pageType, markup, children }) {
  const navigate = useNavigate();
  const trackLink = event => {
    const link = event.target.closest?.('a[data-cta], a[href="/login"]');
    if (!link) return;
    const target = link.dataset.target || link.getAttribute('href');
    if (link.dataset.cta) {
      const eventData = { page: entry, cta: link.dataset.cta, target };
      if (pageType === 'guide') trackGuideCta(eventData);
      else trackMarketingCta({ ...eventData, pageType });
    }

    if ((target === '/register' || target === '/login') && !link.target && !event.defaultPrevented && event.button === 0 &&
        !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      navigate(link.getAttribute('href'));
    }
  };

  const body = markup === undefined ? { children } : { dangerouslySetInnerHTML: { __html: markup } };
  return (
    <div id="public-site" onClick={trackLink}>
      <a className="public-site__skip" href="#public-main">{publicSkipLabel}</a>
      <header className="public-site__mast" dangerouslySetInnerHTML={{ __html: renderPublicMasthead({ section, entry, pageType }) }} />
      <main id="public-main" tabIndex={-1} {...body} />
      <footer className="public-site__wrap public-site__footer" dangerouslySetInnerHTML={{ __html: renderPublicFooter() }} />
    </div>
  );
}
