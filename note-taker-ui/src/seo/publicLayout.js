const { buildMarketingHref } = require('../utils/marketingLinks');
const HOME = require('./homeCopy.json');
const examples = require('./publicExamples.json');
const topics = require('./publicGuideTopics.json');

const escapeHtml = (value = '') => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const renderParagraphs = (paragraphs = []) => paragraphs.map(text => `<p>${escapeHtml(text)}</p>`).join('\n');

const renderCards = (block) => {
  return `<div class="public-site__editorial-cards">
${block.items.map((item) => `  <section class="subcard">
    <h3>${escapeHtml(item.title)}</h3>
${renderParagraphs(item.paragraphs)}
  </section>`).join('\n')}
</div>`;
};

const renderStructuredPanel = (label, body) => `<section class="public-site__seo-structured-card">
  <p class="public-site__seo-structured-label">${escapeHtml(label)}</p>
${body}
</section>`;

const renderRelatedGuides = (content, slugs = []) => `<ul>
${slugs.map((slug) => {
  const guide = content.guides.find((entry) => entry.slug === slug);
  if (!guide) return '';
  return `  <li><a href="/${escapeHtml(slug)}">${escapeHtml(guide.title)}</a></li>`;
}).join('\n')}
</ul>`;

const renderCtas = items => {
  const links = items.filter(item => !['/register', '/guides'].includes(item.href));
  return links.length ? `<div class="public-site__actions">${links.map(item => `<a class="public-site__action" data-cta="${escapeHtml(item.track || 'body')}" href="${escapeHtml(item.href)}">${escapeHtml(item.label)}</a>`).join('')}</div>` : '';
};

const renderExternalLinks = (items = []) => `<ul>
${items.map((item) => `  <li><a href="${escapeHtml(item.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.label)}</a></li>`).join('\n')}
</ul>`;

const renderBlocks = (content, blocks = []) => blocks.map((block) => {
  if (block.type === 'paragraph') return `<p>${escapeHtml(block.text)}</p>`;
  if (block.type === 'orderedList') return `<ol>
${block.items.map((item) => `  <li>${escapeHtml(item)}</li>`).join('\n')}
</ol>`;
  if (block.type === 'unorderedList') return `<ul>
${block.items.map((item) => `  <li>${escapeHtml(item)}</li>`).join('\n')}
</ul>`;
  if (block.type === 'subsections') return block.items.map((item) => `${item.title ? `<h3>${escapeHtml(item.title)}</h3>` : ''}
${renderParagraphs(item.paragraphs)}
${item.orderedList ? `<ol>
${item.orderedList.map((listItem) => `  <li>${escapeHtml(listItem)}</li>`).join('\n')}
</ol>` : ''}`).join('\n');
  if (block.type === 'cards' || block.type === 'faqCards') return renderCards(block);
  if (block.type === 'claimEvidence') {
    return `<div class="public-site__seo-structured-grid">
${renderStructuredPanel('Claim', `<p>${escapeHtml(block.claim)}</p>`)}
${renderStructuredPanel('Evidence', `<ul>
${block.evidence.map((item) => `  <li>${escapeHtml(item)}</li>`).join('\n')}
</ul>`)}
${block.whyItMatters ? renderStructuredPanel('Why this matters', `<p>${escapeHtml(block.whyItMatters)}</p>`) : ''}
</div>`;
  }
  if (block.type === 'comparison') {
    return `<div class="seo-comparison-block">
  <p class="public-site__seo-structured-label">Comparison</p>
${renderCards({ ...block, variant: 'compare' })}
</div>`;
  }
  if (block.type === 'ctas') return renderCtas(block.items);
  if (block.type === 'relatedGuides') return renderRelatedGuides(content, block.items);
  if (block.type === 'externalLinks') return renderExternalLinks(block.items);
  return '';
}).join('\n');

const outward = '<span aria-hidden="true">↗</span>';
const rightward = '<span aria-hidden="true">→</span>';
const publicLinks = [['Evidence', '/proof'], ['Guides', '/guides'], ['Examples', '/examples']];
const footerLinks = [...publicLinks, ['Connect an agent', '/skill.md'], ['What changed', '/changelog'], ['No unread counts', '/manifesto'], ['Privacy', '/privacy'], ['Terms', '/terms'], ['Support', '/support']];
const link = (label, href, className = '', icon = '') => `<a class="${className}" href="${escapeHtml(href)}">${escapeHtml(label)}${icon}</a>`;
const brand = '<a href="/" class="public-site__brand" aria-label="Noeis home"><img class="public-site__mark" src="/public-site/mark.svg" alt="">Noeis</a>';
const publicSkipLabel = 'Skip navigation';
const topicFor = slug => topics.find(topic => topic.guides.includes(slug));

const signup = ({ entry, pageType, cta, label = HOME.primaryCta.label }) => {
  const { href } = HOME.primaryCta;
  const destination = buildMarketingHref(href, { entry, pageType, cta });
  return `<a class="public-site__button" data-cta="${escapeHtml(cta)}" data-target="${escapeHtml(href)}" href="${escapeHtml(destination)}">${escapeHtml(label)}</a>`;
};

const renderPublicMasthead = ({ section, entry, pageType }) => `<div class="public-site__wrap public-site__mast-inner">
  ${brand}
  <nav aria-label="Public navigation">${publicLinks.map(([label, href]) => `<a href="${href}"${section === href ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
  <div class="public-site__mast-actions">${link('Sign in', '/login', 'public-site__signin')}${signup({ entry, pageType, cta: 'masthead' })}</div>
</div>`;

const renderPublicFooter = () => `${brand}<nav aria-label="Footer">${footerLinks.map(([label, href]) => link(label, href)).join('')}</nav>`;
const renderPublicPage = (context, body) => `<div id="public-site">
<a class="public-site__skip" href="#public-main">${publicSkipLabel}</a>
<header class="public-site__mast">${renderPublicMasthead(context)}</header>
<main id="public-main" tabindex="-1">${body}</main>
<footer class="public-site__wrap public-site__footer">${renderPublicFooter()}</footer>
</div>`;

const renderLandingIntro = (home = HOME) => `
  <h1>${escapeHtml(home.headline)}</h1>
  <p class="public-site__deck">${escapeHtml(home.lede)}</p>
  <div class="public-site__actions">${signup({ entry: 'home', pageType: 'home', cta: 'hero' })}${link(home.evidenceCta.label, home.evidenceCta.href, 'public-site__action')}</div>`;

const renderLandingSpecimen = (home = HOME, specimen) => `
  <figcaption class="public-site__fine public-site__specimen-head"><img class="public-site__mark" src="/public-site/mark.svg" alt="">
    <span>${specimen ? 'Public Wiki excerpt' : 'Public Wiki'}</span>${specimen ? `<span>${escapeHtml(specimen.collectionName)}</span>` : ''}
  </figcaption>
  <h2>${escapeHtml(specimen?.title || home.evidenceCta.title)}</h2>
  ${specimen ? `<p class="public-site__sample-claim">${escapeHtml(specimen.claim)}</p>
    <details open class="public-site__citation">
      <summary><span class="public-site__citation-number" aria-hidden="true">${escapeHtml(specimen.sourceNumber)}</span><span>${escapeHtml(specimen.source.title)}</span></summary>
      <blockquote>“${escapeHtml(specimen.source.snippet)}”</blockquote>
      ${link('Read the original source', specimen.source.url, 'public-site__action', outward)}
    </details>` : link('Read the public Wiki', home.evidenceCta.href, 'public-site__action public-site__specimen-link', outward)}`;

const renderLandingBody = (home = HOME) => `
<div class="public-site__wrap public-site__home-hero">
  <div class="public-site__home-intro">${renderLandingIntro(home)}</div>
  <figure class="public-site__specimen">${renderLandingSpecimen(home)}</figure>
</div>
${renderLandingSections(home)}`;

const renderLandingSections = (home = HOME) => `
<section id="how-it-works" class="public-site__wrap public-site__section steps">
  <h2>From reading to writing</h2>
  <div class="public-site__steps-grid">${home.statements.map(({ title, copy }) => `<div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(copy)}</p></div>`).join('')}</div>
  ${link('Browse the guides', '/guides', 'public-site__action', rightward)}
</section>
<section class="public-site__wrap public-site__section public-site__examples">
  <div class="public-site__section-head"><h2>Wikis you can open</h2>${link('All public examples', '/examples', 'public-site__action', outward)}</div>
  <p>Read a public Wiki, follow its sources, or use <strong>Add to my library</strong> to copy it into your Library.</p>
  <div class="public-site__examples-grid">${examples.map(example => link(example.title, example.href, 'public-site__example-link', outward)).join('')}</div>
</section>`;

const renderStarterPackCards = () => examples.map((pack) => `
      <li><a class="public-site__guide-row" data-cta="example_card" href="${escapeHtml(pack.href)}"><div>
        <h3>${escapeHtml(pack.title)}</h3>
        <p>${escapeHtml(pack.description)}</p></div><span aria-hidden="true">↗</span>
      </a></li>`).join('').trimStart();

const renderExamplesBody = copy => `
      <div class="public-site__wrap public-site__guides-hero">
        <h1>${escapeHtml(copy.headline)}</h1>
        <p class="public-site__deck">${escapeHtml(copy.lede)}</p>
      </div>
      <div class="public-site__wrap public-site__guide-index">
        <section class="public-site__task">
          <h2>Open a collection</h2>
          <ul>${renderStarterPackCards()}</ul>
        </section>
        <section class="public-site__task">
          <h2>Start your own</h2>
          <div class="public-site__actions">
            <a class="public-site__button" data-cta="examples" data-target="/register" href="/register?via=marketing&amp;entry=examples&amp;cta=examples&amp;page_type=examples">Build your own research wiki</a>
            <a class="public-site__action" href="/from-saved-article-to-draft-in-noeis">See the draft workflow</a>
          </div>
        </section>
      </div>`;

const renderGuidesBody = ({ guides, agentGuide, hubs }) => {
  const catalog = new Map(guides.map(guide => [guide.slug, { ...guide, href: `/${guide.slug}` }]));
  if (agentGuide) catalog.set('agent-setup', agentGuide);
  const guideRow = key => {
    const { href, title, description } = catalog.get(key);
    return `<li><a class="public-site__guide-row" data-cta="card" href="${escapeHtml(href)}"><div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(description)}</p></div>${key === 'agent-setup' ? outward : rightward}</a></li>`;
  };
  return `<div class="public-site__wrap public-site__guides-hero">
    <h1>${escapeHtml(hubs.guides.headline)}</h1><p class="public-site__deck">${escapeHtml(hubs.guides.lede)}</p>
    <nav class="public-site__task-links" aria-label="Jump to a guide topic">${topics.map(topic => link(topic.title, `#${topic.id}`)).join('')}</nav>
  </div>
  <div class="public-site__wrap public-site__guide-index">${topics.map(({ id, title, description, guides: keys }) => `
    <section id="${id}" class="public-site__task" aria-labelledby="${id}-title" tabindex="-1">
      <div class="public-site__task-heading"><h2 id="${id}-title">${title}</h2><p>${description}</p></div>
      <ul>${keys.filter(key => catalog.has(key)).map(guideRow).join('')}</ul>
    </section>`).join('')}</div>`;
};

const sectionId = section => section.id || section.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const renderGuideBody = (content, guide) => {
  const { site } = content;
  const topic = topicFor(guide.slug);
  const [lede, ...intro] = guide.heroIntro;
  const contents = guide.toc?.length ? guide.toc : guide.sections.map(section => ({ label: section.title, id: sectionId(section) }));
  const methodology = guide.methodology?.length ? guide.methodology : site.editorialMethodology || [];
  const publishedDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(site.lastUpdated));
  const answer = guide.directAnswer;
  const guideSignup = guide.sections.flatMap(section => section.blocks)
    .filter(block => block.type === 'ctas')
    .flatMap(block => block.items)
    .find(item => item.href === HOME.primaryCta.href);
  const footerSignup = signup({ entry: guide.slug, pageType: 'guide', cta: guideSignup?.track || 'footer', label: guideSignup?.label || 'Try Noeis' });
  return `<div class="public-site__wrap public-site__article-grid">
    <header class="public-site__article-header">
      <nav class="public-site__breadcrumb" aria-label="Breadcrumb">${link('Guides', '/guides')}${topic ? `<span aria-hidden="true">/</span>${link(topic.title, '/guides#' + topic.id)}` : ''}</nav>
      <h1>${escapeHtml(guide.heroTitle)}</h1><p class="public-site__deck">${escapeHtml(lede)}</p>
      <div class="public-site__byline"><div><b>Written by ${escapeHtml(site.authorName)}</b><span>${escapeHtml(site.authorTitle)}</span></div><div><span>Updated</span><time datetime="${escapeHtml(site.lastUpdated)}">${publishedDate}</time></div></div>
    </header>
    <aside class="public-site__contents"><p class="public-site__fine">On this page</p><nav aria-label="On this page">${contents.map(item => link(item.label, '#' + item.id)).join('')}</nav></aside>
    <article class="public-site__article-body">
      ${renderParagraphs(intro)}
      ${renderCtas(guide.ctas || [])}
      ${answer ? `<section class="public-site__direct-answer answer-panel" aria-label="Direct answer"><h2>${escapeHtml(answer.title)}</h2><p>${escapeHtml(answer.text)}</p>${answer.points?.length ? `<ul>${answer.points.map(point => `<li>${escapeHtml(point)}</li>`).join('')}</ul>` : ''}</section>` : ''}
      ${guide.sections.map(section => `<section id="${escapeHtml(sectionId(section))}" tabindex="-1"><h2>${escapeHtml(section.title)}</h2>${renderBlocks(content, section.blocks)}</section>`).join('')}
      ${methodology.length ? `<details class="public-site__method trust-panel" aria-label="Editorial trust signals"><summary>How this guide was produced</summary>${renderParagraphs(methodology)}</details>` : ''}
      <div class="public-site__actions public-site__article-end">${footerSignup}${link('Back to guides', '/guides', 'public-site__action', rightward)}</div>
    </article>
  </div>`.replace(/[ \t]+$/gm, '');
};

module.exports = {
  escapeHtml,
  publicSkipLabel,
  renderPublicMasthead,
  renderPublicFooter,
  renderPublicPage,
  renderLandingBody,
  renderLandingIntro,
  renderLandingSpecimen,
  renderLandingSections,
  renderExamplesBody,
  renderGuidesBody,
  renderGuideBody
};
