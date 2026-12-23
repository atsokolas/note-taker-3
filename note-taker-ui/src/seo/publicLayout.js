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
const publicLinks = [['Forum', '/forum'], ['Evidence', '/proof'], ['Guides', '/guides'], ['Examples', '/examples']];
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

const renderLandingPath = (home = HOME) => {
  const { sources, statements, evidenceCta } = home;
  const start = cta => signup({ entry: 'home', pageType: 'home', cta });
  const passageId = i => `passage-${i + 1}`;
  return `<div class="public-site__wrap garden">
  <div class="garden__hero">
    <div>
      <h1>${escapeHtml(home.headline)}</h1>
      <p class="public-site__deck">${escapeHtml(home.lede)}</p>
      <div class="public-site__actions">${start('hero')}${link(evidenceCta.label, evidenceCta.href, 'public-site__action')}</div>
    </div>
  </div>
  <div class="garden__walk" id="how-it-works">
    <svg aria-hidden="true" viewBox="0 0 1000 1000" preserveAspectRatio="none" fill="none">
      <path d="M698 0C930 76 620 127 538 221S511 327 366 403S-61 511 344 617S733 742 615 811Q550 850 642 851" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/>
    </svg>
    ${sources.map((source, i) => `<section class="garden__passage" id="${passageId(i)}" tabindex="-1">
      <h2>${escapeHtml(statements[i].title)}</h2>
      <blockquote>“<mark>${escapeHtml(source.passage)}</mark>”</blockquote>
      <p>From <cite>${escapeHtml(source.title)}</cite> by ${escapeHtml(source.author)}</p>
    </section>`).join('\n')}
    <section class="garden__writing">
      <h2>${escapeHtml(statements[sources.length].title)}</h2>
      <p class="garden__draft">${sources.map((source, i) => `${escapeHtml(source.thought)}&#8288;<sup><a href="#${passageId(i)}" aria-label="Return to ${escapeHtml(source.title)}">${i + 1}</a></sup>`).join(' ')}</p>
      <ol>${sources.map((source, i) => `<li><cite>${link(source.title, '#' + passageId(i))}</cite> by ${escapeHtml(source.author)}</li>`).join('')}</ol>
      <small>Illustrative draft with fictional sources</small>
    </section>
  </div>
  <section class="garden__close">
    <h2>${escapeHtml(home.closing)}</h2>
    <p class="public-site__deck">${escapeHtml(home.citation)}</p>
    ${start('closing')}
  </section>
</div>`;
};

const renderLandingExamples = (home = HOME, specimen) => `
  <h2>${escapeHtml(specimen?.title || home.evidenceCta.title)}</h2>${specimen ? `
    <p>${escapeHtml(specimen.claim)}</p>
    <blockquote>“${escapeHtml(specimen.source.snippet)}” <cite>${escapeHtml(specimen.source.title)}</cite></blockquote>
    ${link('Read the original source', specimen.source.url, 'public-site__action', outward)}` : ''}
  ${link('Read the public Wiki', home.evidenceCta.href, 'public-site__action', outward)}
  <p>Use <strong>Add to my library</strong> to copy a public Wiki into your Library. You can choose to connect your library so Claude Code, Codex and other agents can read it too.</p>
  <div class="public-site__actions">${examples.map(example => link(example.title, example.href, 'public-site__action', outward)).join('')}${link('Browse the guides', '/guides', 'public-site__action', rightward)}</div>`;

const renderLandingBody = (home = HOME) => `${renderLandingPath(home)}
<details class="public-site__wrap garden__examples">
  <summary>${escapeHtml(home.more)}</summary>
  <div>${renderLandingExamples(home)}</div>
</details>`;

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
  renderLandingPath,
  renderLandingExamples,
  renderExamplesBody,
  renderGuidesBody,
  renderGuideBody
};
